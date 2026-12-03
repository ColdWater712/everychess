"""Online play: matchmaking by time control and rating range, moves, server-side clocks, results.

Updates reach the players by long-polling (a request held open until something changes, up
to WAIT_SECONDS), which works through the Next.js /api proxy. Waiting requests do not hold a
database connection: they release their session and poll with short ones.
"""

import asyncio
import random
import uuid
from datetime import timedelta
from typing import Annotated, Literal

import chess
from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select, update

from ..db import SessionLocal
from ..deps import CurrentUser, Db
from ..models import OnlineGame, PlayRating, Seek, User
from ..play import (
    FIRST_MOVE_GRACE,
    RANGES,
    SEEK_STALE,
    TIME_CONTROLS,
    board_of,
    category,
    clocks_running,
    compatible,
    now,
    outcome_of,
    ply_count,
    rating_changes,
    remaining_ms,
    timeout_result,
)

router = APIRouter(prefix="/api/play", tags=["play"])

WAIT_SECONDS = 20.0
TICK = 0.4


# ---------- schemas ----------


class Options(BaseModel):
    time_controls: list[tuple[int, int]]
    ranges: list[int | None]
    ratings: dict[str, int]
    active_game: str | None


class SeekIn(BaseModel):
    base_minutes: int = Field(ge=1, le=60)
    increment: int = Field(ge=0, le=60)
    rating_range: int | None = Field(default=200, ge=50, le=1000)


class SeekOut(BaseModel):
    status: Literal["waiting", "matched", "cancelled"]
    seek_id: str | None = None
    game_id: str | None = None
    waited_seconds: int = 0


class PlayerOut(BaseModel):
    id: str
    name: str
    rating: int
    delta: int | None
    avatar_url: str | None = None


class GameOut(BaseModel):
    id: str
    white: PlayerOut
    black: PlayerOut
    you: Literal["white", "black"] | None
    base_seconds: int
    increment: int
    category: str
    rated: bool
    moves: list[str]
    fen: str
    clocks: dict[str, int]
    running: bool
    turn: Literal["white", "black"]
    status: str
    result: str | None
    reason: str | None
    draw_offer: str | None
    version: int
    server_now: int  # epoch ms, so the browser can run the clocks from the same moment


class MoveIn(BaseModel):
    uci: str = Field(pattern=r"^[a-h][1-8][a-h][1-8][qrbn]?$")
    version: int


class DrawIn(BaseModel):
    action: Literal["offer", "accept", "decline"]


# ---------- helpers ----------


async def my_rating(db, user_id: uuid.UUID, cat: str) -> int:
    r = await db.get(PlayRating, (user_id, cat))
    return r.rating if r else 1500


async def game_out(db, g: OnlineGame, user_id: uuid.UUID | None) -> GameOut:
    rows = (await db.execute(select(User.id, User.display_name, User.avatar_at).where(User.id.in_([g.white_id, g.black_id])))).all()
    names = {r.id: r.display_name for r in rows}
    photos = {r.id: f"/api/users/{r.id}/avatar?v={int(r.avatar_at.timestamp())}" for r in rows if r.avatar_at}
    at = now()
    board = board_of(g.moves)
    you = "white" if user_id == g.white_id else "black" if user_id == g.black_id else None
    return GameOut(
        id=str(g.id),
        white=PlayerOut(id=str(g.white_id), name=names.get(g.white_id, "?"), rating=g.white_rating, delta=g.white_delta, avatar_url=photos.get(g.white_id)),
        black=PlayerOut(id=str(g.black_id), name=names.get(g.black_id, "?"), rating=g.black_rating, delta=g.black_delta, avatar_url=photos.get(g.black_id)),
        you=you,
        base_seconds=g.base_seconds,
        increment=g.increment,
        category=g.category,
        rated=g.rated,
        moves=g.moves.split() if g.moves else [],
        fen=board.fen(),
        clocks=remaining_ms(g, at),
        running=g.status == "active" and clocks_running(g.moves),
        turn="white" if board.turn == chess.WHITE else "black",
        status=g.status,
        result=g.result,
        reason=g.reason,
        draw_offer=g.draw_offer,
        version=g.version,
        server_now=int(at.timestamp() * 1000),
    )


async def finish(db, g: OnlineGame, result: str, reason: str) -> None:
    g.status, g.result, g.reason, g.finished_at, g.draw_offer = "finished", result, reason, now(), None
    if g.rated:
        dw, db_ = rating_changes(g.white_rating, g.black_rating, result)
        g.white_delta, g.black_delta = dw, db_
        for uid, delta, start in ((g.white_id, dw, g.white_rating), (g.black_id, db_, g.black_rating)):
            row = await db.get(PlayRating, (uid, g.category), with_for_update=True)
            if row is None:
                db.add(PlayRating(user_id=uid, category=g.category, rating=start + delta, games=1))
            else:
                row.rating += delta
                row.games += 1
    g.version += 1


async def settle_clock(db, g: OnlineGame) -> bool:
    """Ends the game when a flag has fallen or nobody started it; True when it changed."""
    if g.status != "active":
        return False
    at = now()
    if not clocks_running(g.moves):
        if at - g.turn_started_at > FIRST_MOVE_GRACE:
            g.status, g.reason, g.finished_at = "aborted", "no-start", at
            g.version += 1
            return True
        return False
    clocks = remaining_ms(g, at)
    side = "white" if board_of(g.moves).turn == chess.WHITE else "black"
    if clocks[side] <= 0:
        setattr(g, f"{side}_ms", 0)
        await finish(db, g, *timeout_result(g, side))
        return True
    return False


async def locked_game(db, game_id: uuid.UUID, user: User) -> tuple[OnlineGame, str]:
    g = await db.scalar(select(OnlineGame).where(OnlineGame.id == game_id).with_for_update())
    if not g:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "game-not-found")
    if user.id not in (g.white_id, g.black_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "not-a-player")
    return g, "white" if user.id == g.white_id else "black"


async def active_game_of(db, user_id: uuid.UUID) -> OnlineGame | None:
    return await db.scalar(
        select(OnlineGame)
        .where(OnlineGame.status == "active", (OnlineGame.white_id == user_id) | (OnlineGame.black_id == user_id))
        .order_by(OnlineGame.created_at.desc())
        .limit(1)
    )


async def try_match(db, seek: Seek) -> uuid.UUID | None:
    """Pairs this seek with the oldest compatible one; rows are locked so a seek is paired once."""
    fresh = now() - SEEK_STALE
    candidates = (
        await db.scalars(
            select(Seek)
            .where(
                Seek.game_id.is_(None),
                Seek.id != seek.id,
                Seek.user_id != seek.user_id,
                Seek.base_seconds == seek.base_seconds,
                Seek.increment == seek.increment,
                Seek.seen_at > fresh,
            )
            .order_by(Seek.created_at)
            .limit(50)
            .with_for_update(skip_locked=True)
        )
    ).all()
    other = next((c for c in candidates if compatible(seek.rating, seek.rating_range, c.rating, c.rating_range)), None)
    if not other:
        return None
    players = [(seek.user_id, seek.rating), (other.user_id, other.rating)]
    random.shuffle(players)
    (w, wr), (b, br) = players
    ms = seek.base_seconds * 1000
    g = OnlineGame(
        white_id=w,
        black_id=b,
        white_rating=wr,
        black_rating=br,
        base_seconds=seek.base_seconds,
        increment=seek.increment,
        category=seek.category,
        fen=chess.STARTING_FEN,
        white_ms=ms,
        black_ms=ms,
        turn_started_at=now(),
    )
    db.add(g)
    await db.flush()
    seek.game_id = g.id
    other.game_id = g.id
    return g.id


# ---------- lobby ----------


@router.get("/options", response_model=Options)
async def options(user: CurrentUser, db: Db):
    rows = (await db.scalars(select(PlayRating).where(PlayRating.user_id == user.id))).all()
    ratings = {"bullet": 1500, "blitz": 1500, "rapid": 1500, "classical": 1500} | {r.category: r.rating for r in rows}
    active = await active_game_of(db, user.id)
    return Options(time_controls=TIME_CONTROLS, ranges=RANGES, ratings=ratings, active_game=str(active.id) if active else None)


@router.post("/seek", response_model=SeekOut)
async def seek(body: SeekIn, user: CurrentUser, db: Db):
    if (body.base_minutes, body.increment) not in TIME_CONTROLS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "unknown-time-control")
    if body.rating_range not in RANGES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "unknown-range")
    active = await active_game_of(db, user.id)
    if active:
        return SeekOut(status="matched", game_id=str(active.id))
    # One open seek per player
    await db.execute(update(Seek).where(Seek.user_id == user.id, Seek.game_id.is_(None)).values(seen_at=now() - timedelta(days=1)))
    base = body.base_minutes * 60
    cat = category(base, body.increment)
    s = Seek(user_id=user.id, base_seconds=base, increment=body.increment, category=cat, rating=await my_rating(db, user.id, cat), rating_range=body.rating_range)
    db.add(s)
    await db.flush()
    game_id = await try_match(db, s)
    await db.commit()
    if game_id:
        return SeekOut(status="matched", game_id=str(game_id))
    return SeekOut(status="waiting", seek_id=str(s.id))


@router.get("/seek/{seek_id}", response_model=SeekOut)
async def wait_seek(seek_id: uuid.UUID, user: CurrentUser, db: Db):
    """Long-poll: answers when the seek is paired, or after WAIT_SECONDS with status waiting."""
    uid = user.id
    await db.rollback()  # give the connection back while waiting
    deadline = asyncio.get_running_loop().time() + WAIT_SECONDS
    while True:
        async with SessionLocal() as s:
            row = await s.scalar(select(Seek).where(Seek.id == seek_id, Seek.user_id == uid).with_for_update())
            if not row or row.seen_at < now() - timedelta(hours=1):
                return SeekOut(status="cancelled")
            if not row.game_id:
                row.seen_at = now()
                await try_match(s, row)
            waited = int((now() - row.created_at).total_seconds())
            game_id = row.game_id
            await s.commit()
        if game_id:
            return SeekOut(status="matched", game_id=str(game_id), waited_seconds=waited)
        if asyncio.get_running_loop().time() >= deadline:
            return SeekOut(status="waiting", seek_id=str(seek_id), waited_seconds=waited)
        await asyncio.sleep(1.0)


@router.delete("/seek/{seek_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_seek(seek_id: uuid.UUID, user: CurrentUser, db: Db):
    await db.execute(
        update(Seek).where(Seek.id == seek_id, Seek.user_id == user.id, Seek.game_id.is_(None)).values(seen_at=now() - timedelta(days=1))
    )
    await db.commit()


# ---------- the game ----------


@router.get("/games/{game_id}", response_model=GameOut)
async def get_game(game_id: uuid.UUID, user: CurrentUser, db: Db, after: Annotated[int | None, Query(ge=-1)] = None):
    """With `after`, waits until the game's version is newer (or WAIT_SECONDS pass)."""
    uid = user.id
    await db.rollback()
    deadline = asyncio.get_running_loop().time() + WAIT_SECONDS
    while True:
        async with SessionLocal() as s:
            g = await s.scalar(select(OnlineGame).where(OnlineGame.id == game_id).with_for_update())
            if not g:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "game-not-found")
            changed = await settle_clock(s, g)
            done = after is None or g.version > after or g.status != "active" or asyncio.get_running_loop().time() >= deadline
            out = await game_out(s, g, uid) if done else None
            await (s.commit() if changed else s.rollback())
            if out:
                return out
        await asyncio.sleep(TICK)


@router.post("/games/{game_id}/move", response_model=GameOut)
async def move(game_id: uuid.UUID, body: MoveIn, user: CurrentUser, db: Db):
    g, side = await locked_game(db, game_id, user)
    if await settle_clock(db, g):
        await db.commit()
        raise HTTPException(status.HTTP_409_CONFLICT, "game-over")
    if g.status != "active":
        raise HTTPException(status.HTTP_409_CONFLICT, "game-over")
    if body.version != g.version:
        raise HTTPException(status.HTTP_409_CONFLICT, "stale")
    board = board_of(g.moves)
    if (board.turn == chess.WHITE) != (side == "white"):
        raise HTTPException(status.HTTP_409_CONFLICT, "not-your-turn")
    mv = chess.Move.from_uci(body.uci)
    if mv not in board.legal_moves:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "illegal-move")
    at = now()
    if clocks_running(g.moves):
        spent = int((at - g.turn_started_at).total_seconds() * 1000)
        left = getattr(g, f"{side}_ms") - spent + g.increment * 1000
        setattr(g, f"{side}_ms", left)
    board.push(mv)
    g.moves = f"{g.moves} {body.uci}".strip()
    g.fen = board.fen()
    g.turn_started_at = at
    if g.draw_offer and g.draw_offer != side:
        g.draw_offer = None  # moving declines the opponent's offer
    g.version += 1
    ended = outcome_of(board)
    if ended:
        await finish(db, g, *ended)
    await db.commit()
    return await game_out(db, g, user.id)


@router.post("/games/{game_id}/resign", response_model=GameOut)
async def resign(game_id: uuid.UUID, user: CurrentUser, db: Db):
    g, side = await locked_game(db, game_id, user)
    if not await settle_clock(db, g) and g.status == "active":
        if ply_count(g.moves) < 2:
            g.status, g.reason, g.finished_at = "aborted", "aborted", now()
            g.version += 1
        else:
            await finish(db, g, "0-1" if side == "white" else "1-0", "resign")
    await db.commit()
    return await game_out(db, g, user.id)


@router.post("/games/{game_id}/abort", response_model=GameOut)
async def abort(game_id: uuid.UUID, user: CurrentUser, db: Db):
    g, _ = await locked_game(db, game_id, user)
    if g.status == "active" and ply_count(g.moves) >= 2:
        raise HTTPException(status.HTTP_409_CONFLICT, "too-late-to-abort")
    if g.status == "active":
        g.status, g.reason, g.finished_at = "aborted", "aborted", now()
        g.version += 1
    await db.commit()
    return await game_out(db, g, user.id)


@router.post("/games/{game_id}/draw", response_model=GameOut)
async def draw(game_id: uuid.UUID, body: DrawIn, user: CurrentUser, db: Db):
    g, side = await locked_game(db, game_id, user)
    if await settle_clock(db, g) or g.status != "active":
        await db.commit()
        return await game_out(db, g, user.id)
    other = "black" if side == "white" else "white"
    if body.action == "offer" and ply_count(g.moves) >= 2 and g.draw_offer != side:
        if g.draw_offer == other:
            await finish(db, g, "1/2-1/2", "agreement")
        else:
            g.draw_offer = side
            g.version += 1
    elif body.action == "accept" and g.draw_offer == other:
        await finish(db, g, "1/2-1/2", "agreement")
    elif body.action == "decline" and g.draw_offer == other:
        g.draw_offer = None
        g.version += 1
    await db.commit()
    return await game_out(db, g, user.id)
