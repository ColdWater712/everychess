"""Explanations of opening variations, built the same way as move explanations.

Code supplies the facts (moves, parent line, sub-variations, Stockfish verdict and line,
pawn structure, castling); the model may only rephrase them, and every move or square it
writes must come from the facts. One retry, then a template.
"""

import asyncio
import hashlib
import json
import logging
import re
import time
from typing import Any

import chess
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .coaches import persona, tip
from .explainer import LLM, SAN_RE, Explanation
from .openings import all_openings, by_slug, opening_facts

log = logging.getLogger("everychess.opening_explainer")

PROMPT_VERSION = "o2"
COACH = "opening"  # the Openings section always uses the opening master

SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string", "description": "One sentence: what this variation is and what its defining move does."},
        "explanation": {"type": "string", "description": "Two to four sentences: the ideas behind the defining moves for both sides."},
        "lesson": {"type": "string", "description": "One or two sentences: what to remember or aim for when playing it."},
    },
    "required": ["summary", "explanation", "lesson"],
    "additionalProperties": False,
}

SYSTEM = """You are a chess coach for EveryChess. You explain one named opening variation.

You receive FACTS produced by a program. They are the only source of concrete chess information.
- Write moves only from FACTS (moves, defining_moves, parent.moves, sub_variations.next_moves, engine.best_line), in standard algebraic notation exactly as given. Do not write any other move.
- Name squares only if they appear in those moves.
- defining_moves are the moves that turn the parent line into this variation; explain what they aim for.
- You may use general opening principles (development, the centre, king safety, piece activity, pawn structure) to explain why a move is played. Never invent concrete lines, traps, statistics, player names or history.
- If material_white_minus_black is not 0, say which side gave material; if gambit_in_name is true, call it a gambit.
- engine.verdict is Stockfish's view of the final position from White's side; you may repeat it in words. Do not quote centipawns.

Levels:
- beginner: plain words, explain terms briefly.
- advanced: name the strategic ideas, give the key line.
- master: concise, concrete, no basics.

Write in the requested language (id = Indonesian, en = English). Keep the whole answer under 110 words."""


def cache_key(slug: str, lang: str, level: str) -> str:
    return hashlib.sha256(f"opening|{slug}|{lang}|{level}|{PROMPT_VERSION}".encode()).hexdigest()


def _lines(facts: dict[str, Any]) -> list[list[str]]:
    """Every move sequence in the facts, each with the position it starts from (as SAN from the start)."""
    lines = [facts["moves"]]
    if facts.get("parent"):
        lines.append(facts["parent"]["moves"])
    for sv in facts["sub_variations"]:
        lines.append(facts["moves"] + sv["next_moves"])
    if facts.get("engine"):
        lines.append(facts["moves"] + facts["engine"]["best_line"])
    return lines


def allowed(facts: dict[str, Any]) -> tuple[set[str], set[str]]:
    moves: set[str] = set()
    squares: set[str] = set()
    for line in _lines(facts):
        b = chess.Board()
        for san in line:
            try:
                m = b.parse_san(san)
            except ValueError:
                break
            moves.add(san.rstrip("+#"))
            squares.update((chess.square_name(m.from_square), chess.square_name(m.to_square)))
            b.push(m)
    # "Nd4" may also name the knight standing on d4 in the final position
    final = chess.Board()
    for san in facts["moves"]:
        final.push_san(san)
    for sq, piece in final.piece_map().items():
        if piece.piece_type != chess.PAWN:
            moves.add(piece.symbol().upper() + chess.square_name(sq))
            squares.add(chess.square_name(sq))
    return moves, squares


def violations(facts: dict[str, Any], out: dict[str, Any]) -> list[str]:
    moves, squares = allowed(facts)
    problems = []
    text = " ".join(str(out.get(k) or "") for k in ("summary", "explanation", "lesson"))
    for token in SAN_RE.findall(text):
        bare = token.rstrip("+#")
        if len(bare) == 2:
            if bare not in squares:
                problems.append(f"square {bare} does not appear in the facts")
        elif bare not in moves:
            problems.append(f"move {bare} is not in the facts")
    if re.search(r"\b\d{3,4}\b", text):
        problems.append("the text contains a number that is not in the facts (a year, rating or statistic)")
    return sorted(set(problems))


def user_prompt(facts: dict[str, Any], lang: str, level: str) -> str:
    return f"Language: {lang}\nLevel: {level}\n\nFACTS:\n{json.dumps(facts, ensure_ascii=False, sort_keys=True)}"


async def explain_opening(llm: LLM | None, facts: dict[str, Any], lang: str, level: str) -> Explanation:
    if llm is not None:
        prompt = user_prompt(facts, lang, level)
        for attempt in range(2):
            try:
                out = await llm.complete(persona(SYSTEM, COACH), prompt, SCHEMA)
            except Exception:
                log.exception("opening explainer call failed")
                break
            if not out:
                break
            problems = violations(facts, out)
            if not problems:
                return Explanation(out["summary"].strip(), out["explanation"].strip(), None, out["lesson"].strip(), "ai", llm.model)
            log.info("opening explanation rejected (attempt %d): %s", attempt + 1, problems)
            prompt += "\n\nYour previous answer was rejected because: " + "; ".join(problems) + ". Answer again using only the facts."
    e = template(facts, lang)
    t = tip(COACH, lang)
    if t:
        e.lesson = f"{e.lesson} {t}"
    return e


# ---------- template ----------

T = {
    "id": {
        "summary_root": "{name} ({eco}) dimulai dengan {moves}.",
        "summary": "{name} ({eco}) muncul dari {parent} lewat {defining}.",
        "gambit": "Ini gambit: {side} mengorbankan materi demi perkembangan dan inisiatif.",
        "material": "Setelah urutan ini, {side} unggul materi.",
        "engine": "Stockfish (kedalaman {depth}) menilai posisinya: {verdict}. Lanjutan terbaiknya {line}.",
        "subs": "Cabang lanjutannya antara lain {subs}.",
        "lesson_root": "Pelajari dulu cabang utamanya, lalu tujuan tiap langkah pembukanya: perkembangan, pusat, dan keamanan raja.",
        "lesson": "Ingat langkah pembedanya ({defining}) dan bandingkan rencananya dengan {parent}.",
        "white": "Putih",
        "black": "Hitam",
        "verdict": {
            "equal": "seimbang",
            "white is slightly better": "Putih sedikit lebih baik",
            "white is clearly better": "Putih jelas lebih baik",
            "white is winning": "Putih menang",
            "black is slightly better": "Hitam sedikit lebih baik",
            "black is clearly better": "Hitam jelas lebih baik",
            "black is winning": "Hitam menang",
            "white mates": "Putih punya mat",
            "black mates": "Hitam punya mat",
        },
    },
    "en": {
        "summary_root": "{name} ({eco}) starts with {moves}.",
        "summary": "{name} ({eco}) arises from {parent} with {defining}.",
        "gambit": "It is a gambit: {side} gives material for development and the initiative.",
        "material": "After these moves {side} is ahead in material.",
        "engine": "Stockfish (depth {depth}) assesses the position: {verdict}. Its best line is {line}.",
        "subs": "Its sub-variations include {subs}.",
        "lesson_root": "Learn the main branches first, then the purpose of each opening move: development, the centre and king safety.",
        "lesson": "Remember the defining move ({defining}) and compare its plans with {parent}.",
        "white": "White",
        "black": "Black",
        "verdict": {},
    },
}


def numbered(san: list[str], first_ply: int = 1) -> str:
    out = []
    for i, s in enumerate(san):
        ply = first_ply + i
        if ply % 2 == 1:
            out.append(f"{(ply + 1) // 2}. {s}")
        elif i == 0:
            out.append(f"{ply // 2}... {s}")
        else:
            out.append(s)
    return " ".join(out)


def template(facts: dict[str, Any], lang: str) -> Explanation:
    t = T.get(lang, T["en"])
    parent = facts.get("parent")
    defining = numbered(facts["defining_moves"], facts["first_defining_ply"])
    if parent:
        summary = t["summary"].format(name=facts["name"], eco=facts["eco"], parent=parent["name"], defining=defining)
    else:
        summary = t["summary_root"].format(name=facts["name"], eco=facts["eco"], moves=numbered(facts["moves"]))
    parts = []
    bal = facts["material_white_minus_black"]
    if bal:
        if facts["gambit_in_name"]:
            parts.append(t["gambit"].format(side=t["black"] if bal > 0 else t["white"]))
        else:
            parts.append(t["material"].format(side=t["white"] if bal > 0 else t["black"]))
    ev = facts.get("engine")
    if ev:
        verdict = t["verdict"].get(ev["verdict"], ev["verdict"])
        ply = len(facts["moves"]) + 1
        parts.append(t["engine"].format(depth=ev["depth"], verdict=verdict, line=numbered(ev["best_line"][:6], ply)))
    names = list(dict.fromkeys(sv["name"] for sv in facts["sub_variations"] if sv["name"] != facts["name"]))[:3]
    if names:
        parts.append(t["subs"].format(subs=", ".join(names)))
    lesson = t["lesson"].format(defining=defining, parent=parent["name"]) if parent else t["lesson_root"]
    return Explanation(summary, " ".join(parts), None, lesson, "template")


# ---------- batch: fill the cache for every variation ----------


async def batch(langs: list[str], levels: list[str], limit: int, rpm: float) -> None:
    from .db import SessionLocal
    from .llm import get_llm
    from .models import Explanation as Row

    llm = get_llm()
    if llm is None:
        print("No EC_GEMINI_API_KEY or EC_ANTHROPIC_API_KEY: nothing to generate (templates need no cache).")
        return
    gap = 60.0 / rpm
    calls = made = failed = 0
    async with SessionLocal() as db:
        have = set((await db.scalars(select(Row.cache_key).where(Row.prompt_version == PROMPT_VERSION, Row.source == "ai"))).all())
        todo = [(o, lang, level) for o in all_openings() for lang in langs for level in levels if cache_key(o["slug"], lang, level) not in have]
        print(f"{len(todo)} explanations to generate with {llm.model}")
        for o, lang, level in todo:
            if limit and calls >= limit:
                break
            t0 = time.monotonic()
            facts = opening_facts(o["slug"])
            e = await explain_opening(llm, facts, lang, level)
            calls += 1
            if e.source == "ai":
                await db.execute(insert(Row).values(**row(o["slug"], lang, level, e, None)).on_conflict_do_nothing(index_elements=["cache_key"]))
                await db.commit()
                made += 1
            else:
                failed += 1
                if failed >= 5 and made == 0:
                    print("The model keeps failing (quota or key?). Stopping.")
                    break
            if calls % 25 == 0:
                print(f"{calls} calls, {made} saved, {failed} fell back to the template")
            await asyncio.sleep(max(0.0, gap - (time.monotonic() - t0)))
    print(f"Done: {calls} calls, {made} saved, {failed} fell back to the template")


def row(slug: str, lang: str, level: str, e: Explanation, user_id) -> dict[str, Any]:
    o = by_slug()[slug]
    return {
        "cache_key": cache_key(slug, lang, level),
        "fen": o["epd"],
        "move_uci": o["uci"][-1],
        "lang": lang,
        "level": level,
        "summary": e.summary,
        "explanation": e.explanation,
        "better_move": None,
        "lesson": e.lesson,
        "source": e.source,
        "model": e.model,
        "prompt_version": PROMPT_VERSION,
        "created_by": user_id,
    }
