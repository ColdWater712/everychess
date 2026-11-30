"""Puzzles from the Lichess puzzle database (CC0, https://database.lichess.org/#puzzles).

    python -m app.puzzles import                      # stream the file from Lichess, keep a sample
    python -m app.puzzles import --file puzzles.csv.zst --per-band 7000

The file is decompressed while it downloads and never written to disk. Only well-tested
puzzles are kept (popular, many plays, a settled rating), sampled evenly per 100 rating
points so every level has enough, and stored with a random number for cheap random picks.
"""

import argparse
import asyncio
import csv
import io
import random
import sys
import time
import urllib.request
from collections.abc import Iterator
from typing import Any

URL = "https://database.lichess.org/lichess_db_puzzle.csv.zst"

MIN_POPULARITY = 80
MIN_PLAYS = 300
MAX_DEVIATION = 90


def rows(stream: io.BufferedIOBase) -> Iterator[dict[str, str]]:
    import zstandard

    reader = zstandard.ZstdDecompressor().stream_reader(stream)
    text = io.TextIOWrapper(reader, encoding="utf8", newline="")
    yield from csv.DictReader(text)


def keep(r: dict[str, str]) -> bool:
    try:
        return int(r["Popularity"]) >= MIN_POPULARITY and int(r["NbPlays"]) >= MIN_PLAYS and int(r["RatingDeviation"]) <= MAX_DEVIATION
    except (KeyError, ValueError):
        return False


def sample(source: Iterator[dict[str, str]], per_band: int, seed: int = 7) -> tuple[list[dict[str, str]], int]:
    """Reservoir sample of `per_band` puzzles for each 100-point rating band."""
    rng = random.Random(seed)
    bands: dict[int, list[dict[str, str]]] = {}
    seen: dict[int, int] = {}
    total = 0
    t0 = time.monotonic()
    for r in source:
        total += 1
        if total % 500_000 == 0:
            print(f"  read {total:,} puzzles ({time.monotonic() - t0:.0f}s)", flush=True)
        if not keep(r):
            continue
        band = int(r["Rating"]) // 100
        n = seen.get(band, 0) + 1
        seen[band] = n
        bucket = bands.setdefault(band, [])
        if len(bucket) < per_band:
            bucket.append(r)
        else:
            j = rng.randrange(n)
            if j < per_band:
                bucket[j] = r
    return [r for b in sorted(bands) for r in bands[b]], total


def to_row(r: dict[str, str], rng: random.Random) -> dict[str, Any]:
    return {
        "id": r["PuzzleId"],
        "fen": r["FEN"],
        "moves": r["Moves"],
        "rating": int(r["Rating"]),
        "rating_deviation": int(r["RatingDeviation"]),
        "popularity": int(r["Popularity"]),
        "plays": int(r["NbPlays"]),
        "themes": r["Themes"].split(),
        "opening": (r.get("OpeningTags") or "").split(" ")[0][:120] or None,
        "game_url": (r.get("GameUrl") or "")[:80] or None,
        "rnd": rng.random(),
    }


async def store(picked: list[dict[str, str]]) -> None:
    from sqlalchemy import delete
    from sqlalchemy.dialects.postgresql import insert

    from .db import SessionLocal, engine
    from .models import Puzzle

    rng = random.Random(11)
    async with SessionLocal() as db:
        await db.execute(delete(Puzzle))
        for i in range(0, len(picked), 2000):
            chunk = [to_row(r, rng) for r in picked[i : i + 2000]]
            await db.execute(insert(Puzzle).values(chunk).on_conflict_do_nothing(index_elements=["id"]))
        await db.commit()
    await engine.dispose()


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    imp = sub.add_parser("import")
    imp.add_argument("--file", help="a local lichess_db_puzzle.csv.zst instead of downloading")
    imp.add_argument("--per-band", type=int, default=7000, help="puzzles kept per 100 rating points")
    args = ap.parse_args()
    if args.file:
        src = open(args.file, "rb")
    else:
        print(f"Streaming {URL}", flush=True)
        req = urllib.request.Request(URL, headers={"User-Agent": "EveryChess puzzle import"})
        src = urllib.request.urlopen(req, timeout=60)
    with src:
        picked, total = sample(rows(src), args.per_band)
    print(f"Kept {len(picked):,} of {total:,} puzzles; writing to the database", flush=True)
    asyncio.run(store(picked))
    print("Done", flush=True)


if __name__ == "__main__":
    sys.exit(main())
