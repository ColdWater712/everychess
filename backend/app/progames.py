"""Professional over-the-board games from PGN files, and the opening explorer built from them.

    python -m app.progames import twic1672g.zip twic1671g.zip     # .pgn or .zip files
    python -m app.progames import games/ --min-elo 2400           # every .pgn/.zip in a folder
    python -m app.progames broadcast 2026-09 2026-10 2026-11       # Lichess broadcasts (OTB), streamed
    python -m app.progames prune --min-games 3                    # drop rare explorer positions

A game is kept only when it is over the board (no online sites or events), finished, from
the standard starting position, and both players are rated at least --min-elo or both
hold a title (GM, IM, WGM, WIM). The explorer counts results for every move up to
--max-ply. Importing the same game twice is harmless: games are keyed by a hash.

Lichess broadcasts (database.lichess.org/#broadcasts) are official over-the-board events
relayed on Lichess, released under CC BY-SA 4.0: the site credits them on the games page.
With EC_BROADCAST_MONTHS > 0 the API imports the last N complete months in the background
once, so a fresh database gets real recent games and novelties.

Licences are the importer's responsibility. TWIC (theweekinchess.com), for example, is free
for personal use only; publishing it on a public site needs its editor's permission.
"""

import argparse
import asyncio
import hashlib
import io
import re
import time
import logging
import zipfile
from collections import Counter
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import chess
import chess.pgn
import chess.polyglot

ONLINE = re.compile(
    r"lichess|chess\.com|chess24|playchess|internet|\bonline\b|titled (tuesday|arena)|\bicc\b|\bfics\b|chesskid|bullet",
    re.IGNORECASE,
)
# TWIC marks online sites with an upper-case INT ("chess.com INT"); "Int." alone is an over-the-board open
ONLINE_SITE = re.compile(r"\bINT\b")
# Fast games are not where opening novelties are made
FAST = re.compile(r"\b(blitz|bullet|armageddon)\b", re.IGNORECASE)
TITLES = {"GM", "IM", "WGM", "WIM"}
BROADCAST_URL = "https://database.lichess.org/broadcast/lichess_db_broadcast_{month}.pgn.zst"
MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
RESULTS = {"1-0", "0-1", "1/2-1/2"}
log = logging.getLogger("everychess.progames")


def signed(h: int) -> int:
    return h - (1 << 64) if h >= 1 << 63 else h


def position_key(board: chess.Board) -> int:
    return signed(chess.polyglot.zobrist_hash(board))


def _int(v: str | None) -> int | None:
    try:
        return int(v) if v and v.strip().isdigit() else None
    except ValueError:
        return None


def is_professional(h: chess.pgn.Headers, min_elo: int) -> bool:
    if h.get("Result") not in RESULTS:
        return False
    if h.get("FEN") or h.get("SetUp") == "1" or h.get("Variant", "Standard").lower() not in ("standard", "chess"):
        return False
    if ONLINE.search(f"{h.get('Event', '')} | {h.get('Site', '')}") or ONLINE_SITE.search(h.get("Site", "")):
        return False
    if FAST.search(h.get("Event", "")) or FAST.search(h.get("TimeControl", "")):
        return False
    we, be = _int(h.get("WhiteElo")), _int(h.get("BlackElo"))
    if we and be and min(we, be) >= min_elo:
        return True
    return h.get("WhiteTitle") in TITLES and h.get("BlackTitle") in TITLES


def open_broadcast(month: str) -> io.TextIOBase:
    """Streams one month of Lichess broadcasts, decompressing on the fly (nothing is written to disk)."""
    import urllib.request

    import zstandard

    req = urllib.request.Request(BROADCAST_URL.format(month=month), headers={"User-Agent": "EveryChess importer"})
    resp = urllib.request.urlopen(req, timeout=60)
    reader = zstandard.ZstdDecompressor().stream_reader(resp, closefd=True)
    return io.TextIOWrapper(reader, encoding="utf8", errors="replace")


def read_pgns(paths: list[str]) -> Iterator[tuple[str, io.TextIOBase]]:
    for p in paths:
        if p.startswith("broadcast:"):
            yield f"broadcast-{p.split(':', 1)[1]}", open_broadcast(p.split(":", 1)[1])
            continue
        path = Path(p)
        files = sorted(path.rglob("*")) if path.is_dir() else [path]
        for f in files:
            if f.suffix.lower() == ".pgn":
                yield f.stem, f.open(encoding="utf8", errors="replace")
            elif f.suffix.lower() == ".zip":
                with zipfile.ZipFile(f) as z:
                    for name in z.namelist():
                        if name.lower().endswith(".pgn"):
                            yield Path(name).stem, io.TextIOWrapper(z.open(name), encoding="utf8", errors="replace")


def game_row(game: chess.pgn.Game, source: str, identify) -> tuple[dict[str, Any], list[tuple[int, str]]] | None:
    """The database row, and the (position, move) pairs for the explorer."""
    h = game.headers
    board = game.board()
    san: list[str] = []
    pairs: list[tuple[int, str]] = []
    try:
        for move in game.mainline_moves():
            pairs.append((position_key(board), move.uci()))
            san.append(board.san(move))
            board.push(move)
    except (ValueError, AssertionError):
        return None
    if len(san) < 2:
        return None
    moves = " ".join(san)
    digest = hashlib.sha1(f"{h.get('White')}|{h.get('Black')}|{h.get('Date')}|{moves}".encode()).hexdigest()
    date = (h.get("Date") or "????.??.??")[:10]
    opening = identify(san)
    return (
        {
            "hash": digest,
            "white": (h.get("White") or "?")[:80],
            "black": (h.get("Black") or "?")[:80],
            "white_elo": _int(h.get("WhiteElo")),
            "black_elo": _int(h.get("BlackElo")),
            "white_title": (h.get("WhiteTitle") or None) and h["WhiteTitle"][:4],
            "black_title": (h.get("BlackTitle") or None) and h["BlackTitle"][:4],
            "event": (h.get("Event") or "?")[:120],
            "site": (h.get("Site") or "?")[:120],
            "date": date,
            "year": _int(date[:4]),
            "round": (h.get("Round") or "?")[:20],
            "result": h["Result"],
            "eco": (opening["eco"] if opening else (h.get("ECO") or None)),
            "opening_slug": opening["slug"] if opening else None,
            "ply_count": len(san),
            "moves": moves,
            "source": source[:60],
        },
        pairs,
    )


def make_identifier():
    from .openings import all_openings

    by_line = {" ".join(o["san"]): o for o in all_openings()}
    longest = max(len(o["san"]) for o in all_openings())

    def identify(san: list[str]):
        for n in range(min(len(san), longest), 0, -1):
            o = by_line.get(" ".join(san[:n]))
            if o:
                return o
        return None

    return identify


MIN_NOVELTY_PLY = 8


MIN_KNOWN_GAMES = 5


def find_novelties(rows: list[dict[str, Any]], pairs: dict[str, list[tuple[int, str]]], known: set[tuple[int, str]], seen: Counter, max_ply: int) -> None:
    """Marks, oldest game first, the first new move in a position already reached by at least MIN_KNOWN_GAMES games."""
    for r in sorted(rows, key=lambda r: r["date"]):
        r["novelty_ply"] = None
        for ply, (key, move) in enumerate(pairs[r["hash"]][:max_ply], start=1):
            if (key, move) in known:
                continue
            if ply >= MIN_NOVELTY_PLY and seen[key] >= MIN_KNOWN_GAMES:
                r["novelty_ply"] = ply
            break
        for key, move in pairs[r["hash"]][:max_ply]:
            known.add((key, move))
            seen[key] += 1


async def flush(db, rows: list[dict[str, Any]], pairs: dict[str, list[tuple[int, str]]], max_ply: int) -> int:
    from sqlalchemy import select, update
    from sqlalchemy.dialects.postgresql import insert

    from .models import ExplorerMove, ProGame

    if not rows:
        return 0
    inserted = set((await db.scalars(insert(ProGame).values(rows).on_conflict_do_nothing(index_elements=["hash"]).returning(ProGame.hash))).all())
    new_rows = [r for r in rows if r["hash"] in inserted]
    keys = list({k for r in new_rows for k, _ in pairs[r["hash"]][:max_ply]})
    known: set[tuple[int, str]] = set()
    seen: Counter = Counter()
    for i in range(0, len(keys), 5000):
        res = await db.execute(
            select(ExplorerMove.key, ExplorerMove.move, ExplorerMove.white + ExplorerMove.draws + ExplorerMove.black).where(ExplorerMove.key.in_(keys[i : i + 5000]))
        )
        for k, m, n in res.all():
            known.add((k, m))
            seen[k] += n
    find_novelties(new_rows, pairs, known, seen, max_ply)
    for r in new_rows:
        if r["novelty_ply"]:
            await db.execute(update(ProGame).where(ProGame.hash == r["hash"]).values(novelty_ply=r["novelty_ply"]))
    counts: dict[tuple[int, str], list[int]] = {}
    for r in new_rows:
        col = {"1-0": 0, "1/2-1/2": 1, "0-1": 2}[r["result"]]
        for key, move in pairs[r["hash"]][:max_ply]:
            c = counts.setdefault((key, move), [0, 0, 0])
            c[col] += 1
    values = [{"key": k, "move": m, "white": c[0], "draws": c[1], "black": c[2]} for (k, m), c in counts.items()]
    for i in range(0, len(values), 5000):
        stmt = insert(ExplorerMove).values(values[i : i + 5000])
        stmt = stmt.on_conflict_do_update(
            index_elements=["key", "move"],
            set_={
                "white": ExplorerMove.white + stmt.excluded.white,
                "draws": ExplorerMove.draws + stmt.excluded.draws,
                "black": ExplorerMove.black + stmt.excluded.black,
            },
        )
        await db.execute(stmt)
    await db.commit()
    return len(inserted)


class _ProGameBuilder(chess.pgn.GameBuilder):
    """Skips the moves of games that are not professional: most of a broadcast file is filtered on headers alone."""

    def __init__(self, min_elo: int) -> None:
        super().__init__()
        self.min_elo = min_elo
        self.skipped = False

    def end_headers(self):
        if not is_professional(self.game.headers, self.min_elo):
            self.skipped = True
            return chess.pgn.SKIP
        return None


def _read_batch(fh, source: str, min_elo: int, identify, batch: int, seen: set[str]):
    """Reads games until `batch` are kept or the file ends. Runs in a worker thread, so the API's
    event loop keeps answering requests while a large file is parsed."""
    rows: list[dict[str, Any]] = []
    pairs: dict[str, list[tuple[int, str]]] = {}
    read = 0
    while len(rows) < batch:
        builder = _ProGameBuilder(min_elo)
        game = chess.pgn.read_game(fh, Visitor=lambda: builder)
        if game is None:
            return rows, pairs, read, True
        read += 1
        if builder.skipped:
            continue
        built = game_row(game, source, identify)
        if not built:
            continue
        row, pr = built
        if row["hash"] in seen:
            continue
        seen.add(row["hash"])
        rows.append(row)
        pairs[row["hash"]] = pr
    return rows, pairs, read, False


async def import_games(paths: list[str], min_elo: int, max_ply: int, batch: int = 1000, dispose: bool = True) -> int:
    from .db import SessionLocal, engine

    identify = make_identifier()
    read = kept = added = 0
    t0 = time.monotonic()
    sources = read_pgns(paths)
    async with SessionLocal() as db:
        while True:
            # Opening a source may download (broadcasts): keep that off the event loop too
            item = await asyncio.to_thread(next, sources, None)
            if item is None:
                break
            source, fh = item
            seen: set[str] = set()
            with fh:
                done = False
                while not done:
                    rows, pairs, n, done = await asyncio.to_thread(_read_batch, fh, source, min_elo, identify, batch, seen)
                    read += n
                    kept += len(rows)
                    added += await flush(db, rows, pairs, max_ply)
                    print(f"  {source}: read {read:,}, kept {kept:,}, new {added:,} ({time.monotonic() - t0:.0f}s)", flush=True)
    if dispose:
        await engine.dispose()
    print(f"Done: {added:,} new professional games from {read:,} read", flush=True)
    return added


async def seed_pro_games_if_empty() -> int:
    """Populate pro_games and explorer_moves from bundled seed-games.pgn when the table is empty."""
    from sqlalchemy import func, select

    from .db import SessionLocal
    from .models import ProGame

    seed_path = Path(__file__).resolve().parents[1] / "data" / "seed-games.pgn"
    if not seed_path.exists():
        return 0
    async with SessionLocal() as db:
        existing = await db.scalar(select(func.count()).select_from(ProGame))
        if (existing or 0) > 0:
            return 0
        identify = make_identifier()
        rows: list[dict[str, Any]] = []
        pairs: dict[str, list[tuple[int, str]]] = {}
        with seed_path.open(encoding="utf8", errors="replace") as fh:
            while True:
                game = chess.pgn.read_game(fh)
                if game is None:
                    break
                if not is_professional(game.headers, 2300):
                    continue
                built = game_row(game, "seed", identify)
                if not built:
                    continue
                row, pos_pairs = built
                if row["hash"] in pairs:
                    continue
                rows.append(row)
                pairs[row["hash"]] = pos_pairs
        return await flush(db, rows, pairs, max_ply=30)


def recent_months(n: int, today: date | None = None) -> list[str]:
    """The last `n` complete months, oldest first (so novelties are judged in order)."""
    d = (today or datetime.now(UTC).date()).replace(day=1)
    out = []
    for _ in range(n):
        d = (d - timedelta(days=1)).replace(day=1)
        out.append(d.strftime("%Y-%m"))
    return out[::-1]


async def seed_broadcasts(months: int) -> None:
    """Imports the last `months` months of Lichess broadcasts once each, recorded in data_imports."""
    from sqlalchemy import select

    from .db import SessionLocal
    from .models import DataImport

    for month in recent_months(months):
        name = f"broadcast-{month}"
        async with SessionLocal() as db:
            if await db.get(DataImport, name):
                continue
        added = None
        for attempt in range(3):
            try:
                added = await import_games([f"broadcast:{month}"], 2300, 30, dispose=False)
                break
            except Exception:
                log.warning("broadcast import %s failed (attempt %d)", month, attempt + 1, exc_info=True)
                await asyncio.sleep(60 * (attempt + 1))
        if added is None:
            return
        async with SessionLocal() as db:
            if not await db.scalar(select(DataImport.name).where(DataImport.name == name)):
                db.add(DataImport(name=name, games=added))
                await db.commit()
        log.info("broadcast %s: %s new games", month, added)


async def prune(min_games: int) -> None:
    from sqlalchemy import delete

    from .db import SessionLocal, engine
    from .models import ExplorerMove

    async with SessionLocal() as db:
        r = await db.execute(delete(ExplorerMove).where(ExplorerMove.white + ExplorerMove.draws + ExplorerMove.black < min_games))
        await db.commit()
        print(f"Removed {r.rowcount:,} explorer rows played fewer than {min_games} times")
    await engine.dispose()


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    i = sub.add_parser("import")
    i.add_argument("paths", nargs="+")
    i.add_argument("--min-elo", type=int, default=2300)
    i.add_argument("--max-ply", type=int, default=30)
    b = sub.add_parser("broadcast", help="import months of Lichess broadcasts, e.g. 2026-11")
    b.add_argument("months", nargs="+")
    b.add_argument("--min-elo", type=int, default=2300)
    b.add_argument("--max-ply", type=int, default=30)
    p = sub.add_parser("prune")
    p.add_argument("--min-games", type=int, default=2)
    a = ap.parse_args()
    if a.cmd == "import":
        asyncio.run(import_games(a.paths, a.min_elo, a.max_ply))
    elif a.cmd == "broadcast":
        bad = [m for m in a.months if not MONTH.match(m)]
        if bad:
            ap.error(f"months look like 2026-11, not {', '.join(bad)}")
        asyncio.run(import_games([f"broadcast:{m}" for m in sorted(a.months)], a.min_elo, a.max_ply))
    else:
        asyncio.run(prune(a.min_games))


if __name__ == "__main__":
    main()
