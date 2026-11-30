"""The opening repertoire: every named variation from lichess-org/chess-openings (CC0).

    python -m app.openings build      # TSVs -> data/openings.json (positions, parents, slugs)
    python -m app.openings analyse    # Stockfish on every final position -> data/openings-eval.json
    python -m app.openings explain    # fill the explanation cache for every variation (resumable)

Both JSON files are committed; the API and the frontend read them, so serving needs neither
Stockfish nor the TSVs.
"""

import argparse
import asyncio
import csv
import json
import logging
import re
import time
import unicodedata
from functools import lru_cache
from pathlib import Path
from typing import Any

import chess
import chess.engine

DATA = Path(__file__).resolve().parent.parent / "data"
TSV_DIR = DATA / "openings"
OPENINGS_JSON = DATA / "openings.json"
EVAL_JSON = DATA / "openings-eval.json"

log = logging.getLogger("everychess.openings")


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def _san_list(pgn: str) -> list[str]:
    return [t for t in pgn.split() if not re.fullmatch(r"\d+\.(\.\.)?", t)]


def build() -> list[dict[str, Any]]:
    rows = []
    for f in sorted(TSV_DIR.glob("*.tsv")):
        with f.open(encoding="utf8", newline="") as fh:
            rows.extend(csv.DictReader(fh, delimiter="\t"))
    out: list[dict[str, Any]] = []
    seen: dict[str, int] = {}
    for r in rows:
        board = chess.Board()
        uci = []
        san = _san_list(r["pgn"])
        for s in san:
            m = board.parse_san(s)
            uci.append(m.uci())
            board.push(m)
        family, _, variation = r["name"].partition(":")
        base = slugify(f"{r['eco']} {r['name']}")
        seen[base] = seen.get(base, 0) + 1
        slug = base if seen[base] == 1 else f"{base}-{seen[base]}"
        out.append(
            {
                "slug": slug,
                "eco": r["eco"],
                "name": r["name"],
                "family": family.strip(),
                "variation": variation.strip(),
                "san": san,
                "uci": uci,
                "epd": board.epd(),
            }
        )
    # Parent: the longest other variation whose moves are a strict prefix of this one
    by_line = {" ".join(o["uci"]): o["slug"] for o in out}
    for o in out:
        o["parent"] = None
        for n in range(len(o["uci"]) - 1, 0, -1):
            p = by_line.get(" ".join(o["uci"][:n]))
            if p:
                o["parent"] = p
                break
    return out


# ---------- data access for the API ----------


@lru_cache
def all_openings() -> list[dict[str, Any]]:
    return json.loads(OPENINGS_JSON.read_text(encoding="utf8"))


@lru_cache
def by_slug() -> dict[str, dict[str, Any]]:
    return {o["slug"]: o for o in all_openings()}


@lru_cache
def children() -> dict[str, list[str]]:
    kids: dict[str, list[str]] = {}
    for o in all_openings():
        if o["parent"]:
            kids.setdefault(o["parent"], []).append(o["slug"])
    return kids


@lru_cache
def evals() -> dict[str, dict[str, Any]]:
    if not EVAL_JSON.exists():
        return {}
    return json.loads(EVAL_JSON.read_text(encoding="utf8"))


def opening_facts(slug: str) -> dict[str, Any]:
    """Facts about one variation, all derived from the move list and Stockfish."""
    from .facts import balance, pawn_weaknesses

    o = by_slug()[slug]
    board = chess.Board()
    for u in o["uci"]:
        board.push_uci(u)
    parent = by_slug().get(o["parent"]) if o["parent"] else None
    start = len(parent["san"]) if parent else 0
    facts: dict[str, Any] = {
        "name": o["name"],
        "eco": o["eco"],
        "family": o["family"],
        "moves": o["san"],
        "defining_moves": o["san"][start:],
        "first_defining_ply": start + 1,
        "side_to_move": "white" if board.turn == chess.WHITE else "black",
        "parent": {"name": parent["name"], "moves": parent["san"]} if parent else None,
        "sub_variations": _subs(o),
        "material_white_minus_black": balance(board, chess.WHITE),
        "pawn_weaknesses": {"white": pawn_weaknesses(board, chess.WHITE), "black": pawn_weaknesses(board, chess.BLACK)},
        "castled_or_rights": {
            "white": _king_state(board, chess.WHITE),
            "black": _king_state(board, chess.BLACK),
        },
        "gambit_in_name": "gambit" in o["name"].lower(),
    }
    ev = evals().get(slug)
    if ev:
        facts["engine"] = {"verdict": verdict(ev), "best_line": ev["best_line"][:6], "depth": ev["depth"]}
    return facts


def _subs(o: dict[str, Any]) -> list[dict[str, Any]]:
    seen, out = set(), []
    for k in children().get(o["slug"], []):
        c = by_slug()[k]
        nxt = c["san"][len(o["san"]) :][:3]
        key = (c["name"], tuple(nxt))
        if key not in seen:
            seen.add(key)
            out.append({"name": c["name"], "next_moves": nxt})
    return out[:6]


def _king_state(board: chess.Board, color: chess.Color) -> str:
    king = board.king(color)
    home = chess.E1 if color == chess.WHITE else chess.E8
    if king in ((chess.G1, chess.C1) if color == chess.WHITE else (chess.G8, chess.C8)):
        return "castled"
    if king != home:
        return "king moved, cannot castle"
    rights = [s for s, ok in (("kingside", board.has_kingside_castling_rights(color)), ("queenside", board.has_queenside_castling_rights(color))) if ok]
    return "can castle " + " and ".join(rights) if rights else "lost castling rights"


def verdict(ev: dict[str, Any]) -> str:
    """Engine score in words, from White's side."""
    if ev["score_type"] == "mate":
        return "white mates" if ev["score_value"] > 0 else "black mates"
    cp = ev["score_value"]
    for limit, word in ((-300, "black is winning"), (-120, "black is clearly better"), (-50, "black is slightly better"), (50, "equal"), (120, "white is slightly better"), (300, "white is clearly better")):
        if cp < limit:
            return word
    return "white is winning"


# ---------- offline jobs ----------


async def analyse(depth: int, path: str) -> None:
    out = evals().copy() if EVAL_JSON.exists() else {}
    todo = [o for o in all_openings() if o["slug"] not in out or out[o["slug"]]["depth"] < depth]
    print(f"{len(todo)} positions to analyse at depth {depth}")
    _, engine = await chess.engine.popen_uci(path)
    import os

    await engine.configure({"Hash": 256, "Threads": max(1, (os.cpu_count() or 2) - 1)})
    t0 = time.monotonic()
    for i, o in enumerate(todo, 1):
        board = chess.Board()
        for u in o["uci"]:
            board.push_uci(u)
        info = await engine.analyse(board, chess.engine.Limit(depth=depth))
        pov = info["score"].white()
        pv = info.get("pv", [])[:8]
        b = board.copy()
        best_line = []
        for m in pv:
            best_line.append(b.san(m))
            b.push(m)
        out[o["slug"]] = {
            "score_type": "mate" if pov.is_mate() else "cp",
            "score_value": (pov.mate() if pov.is_mate() else pov.score()) or 0,
            "best_line": best_line,
            "depth": depth,
        }
        if i % 100 == 0 or i == len(todo):
            EVAL_JSON.write_text(json.dumps(out, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf8")
            print(f"{i}/{len(todo)}  {time.monotonic() - t0:.0f}s")
    await engine.quit()


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("build")
    a = sub.add_parser("analyse")
    a.add_argument("--depth", type=int, default=20)
    e = sub.add_parser("explain")
    e.add_argument("--lang", choices=["id", "en"], action="append")
    e.add_argument("--level", choices=["beginner", "advanced", "master"], action="append")
    e.add_argument("--limit", type=int, default=0, help="stop after this many model calls (free-tier daily budget)")
    e.add_argument("--rpm", type=float, default=8, help="model calls per minute")
    e.add_argument("--guide", action="store_true", help="write opening guides instead of explanations")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO)
    if args.cmd == "build":
        data = build()
        OPENINGS_JSON.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
        print(f"{len(data)} variations -> {OPENINGS_JSON}")
    elif args.cmd == "analyse":
        from .config import get_settings

        asyncio.run(analyse(args.depth, get_settings().stockfish_path))
    else:
        if args.guide:
            from .opening_guide import batch
        else:
            from .opening_explainer import batch

        asyncio.run(batch(args.lang or ["id", "en"], args.level or ["advanced"], args.limit, args.rpm))


if __name__ == "__main__":
    main()
