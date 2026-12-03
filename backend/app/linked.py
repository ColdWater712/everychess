"""Imports recent games from a player's linked Lichess and Chess.com accounts and queues their analysis.

Runs on the server after the usernames are saved, and again now and then when the player opens their
profile, so new games arrive without a button. Each imported game gets a lighter automatic analysis
that does not use the player's daily quota; the profile's move accuracy is built from those.
"""

import asyncio
import json
import logging
import re
import time
import urllib.parse
import urllib.request
import uuid
from collections.abc import Awaitable, Callable

from sqlalchemy import select

from .config import get_settings
from .db import SessionLocal
from .models import Analysis, User, UserGame
from .pgn import PgnError, parse_game, summary
from .worker import notify_worker

log = logging.getLogger("everychess.linked")

UA = {"User-Agent": "EveryChess linked-account import"}
# Lichess writes the game's address in Site, Chess.com in Link; either identifies a game we already have.
URL_TAG = re.compile(r'^\[(?:Site|Link) "(https://(?:lichess\.org|www\.chess\.com)/[^"]+)"\]', re.MULTILINE)
RESYNC_SECONDS = 30 * 60

Fetch = Callable[[str, str, int], Awaitable[list[str]]]


def _get(url: str, accept: str = "application/json") -> bytes:
    req = urllib.request.Request(url, headers={**UA, "Accept": accept})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read()


def _lichess(username: str, n: int) -> list[str]:
    u = urllib.parse.quote(username)
    body = _get(f"https://lichess.org/api/games/user/{u}?max={n}&pgnInJson=true&perfType=bullet,blitz,rapid,classical,correspondence", "application/x-ndjson")
    out = []
    for line in body.decode().splitlines():
        if line.strip():
            g = json.loads(line)
            if g.get("variant") == "standard" and g.get("pgn") and g.get("status") not in ("created", "started"):
                out.append(g["pgn"])
    return out


def _chesscom(username: str, n: int) -> list[str]:
    u = urllib.parse.quote(username.lower())
    archives = json.loads(_get(f"https://api.chess.com/pub/player/{u}/games/archives")).get("archives", [])
    out: list[str] = []
    for url in reversed(archives):
        for g in reversed(json.loads(_get(url)).get("games", [])):
            if g.get("rules") == "chess" and g.get("pgn"):
                out.append(g["pgn"])
                if len(out) >= n:
                    return out
    return out


async def fetch_pgns(site: str, username: str, n: int) -> list[str]:
    return await asyncio.to_thread(_lichess if site == "lichess" else _chesscom, username, n)


def game_url(pgn: str) -> str | None:
    m = URL_TAG.search(pgn)
    return m.group(1) if m else None


async def sync_user(db, user: User, fetch: Fetch = fetch_pgns) -> int:
    """Imports new games from the linked accounts and queues analysis for linked games that have none."""
    s = get_settings()
    sites = [(site, name) for site, name in (("lichess", user.lichess_username), ("chesscom", user.chesscom_username)) if name]
    have = (await db.scalars(select(UserGame).where(UserGame.user_id == user.id))).all()
    known = {u for g in have if (u := game_url(g.pgn))}
    room = s.max_games_per_user - len(have)
    added = 0
    for site, name in sites:
        try:
            pgns = await fetch(site, name, s.linked_games)
        except Exception as e:  # a missing account or a network error should not stop the other site
            log.info("linked import from %s for %s failed: %s", site, name, e)
            continue
        for pgn in pgns:
            url = game_url(pgn)
            if room <= 0 or (url and url in known) or len(pgn) > s.max_pgn_chars:
                continue
            try:
                info = summary(parse_game(pgn))
            except PgnError:
                continue
            if not info["ply_count"]:
                continue
            db.add(UserGame(user_id=user.id, pgn=pgn.strip(), source=site, **info))
            known.add(url)
            room -= 1
            added += 1
    await db.flush()

    games = (await db.scalars(select(UserGame).where(UserGame.user_id == user.id, UserGame.source.in_(("lichess", "chesscom")), UserGame.ply_count > 0))).all()
    analysed = set(await db.scalars(select(Analysis.game_id).where(Analysis.user_id == user.id, Analysis.status != "failed")))
    queued = 0
    for g in games:
        if g.id not in analysed:
            db.add(Analysis(game_id=g.id, user_id=user.id, depth=s.linked_depth, total=g.ply_count, status="queued", auto=True))
            queued += 1
    await db.commit()
    if queued:
        notify_worker()
    return added


_last: dict[uuid.UUID, float] = {}
_running: set[uuid.UUID] = set()
_tasks: set[asyncio.Task] = set()


def schedule_sync(user: User, force: bool = False) -> bool:
    """Starts a background import for this player unless one ran recently or is running."""
    if not (user.lichess_username or user.chesscom_username) or user.id in _running:
        return False
    if not force and time.monotonic() - _last.get(user.id, -RESYNC_SECONDS) < RESYNC_SECONDS:
        return False
    _running.add(user.id)
    _last[user.id] = time.monotonic()
    task = asyncio.create_task(_run(user.id))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return True


async def _run(user_id: uuid.UUID) -> None:
    try:
        async with SessionLocal() as db:
            user = await db.get(User, user_id)
            if user:
                n = await sync_user(db, user, fetch_pgns)
                log.info("linked import for %s: %d new games", user_id, n)
    except Exception:
        log.exception("linked import for %s failed", user_id)
    finally:
        _running.discard(user_id)


def is_syncing(user_id: uuid.UUID) -> bool:
    return user_id in _running
