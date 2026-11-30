"""Turns move facts into a short explanation with an LLM, then checks it against the facts.

The model never sees the board as free text to reason about; it gets the facts that
code extracted from Stockfish's lines and may only rephrase them. Its output is checked:
every move and square it names must come from the facts, and every motif it names must
be in the facts. One retry, then a template built from the facts alone.
"""

import json
import logging
import re
from dataclasses import dataclass
from typing import Any, Protocol

import chess

from .coaches import persona, tip
from .facts import allowed_tokens

log = logging.getLogger("everychess.explainer")

PROMPT_VERSION = "2"

SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string", "description": "One sentence: what the move did and the verdict."},
        "explanation": {"type": "string", "description": "Two to four sentences: why it is good or bad."},
        "better_move": {"type": ["string", "null"], "description": "The engine's better move in SAN, or null."},
        "lesson": {"type": "string", "description": "One short, general lesson the player can reuse."},
        "motifs_used": {"type": "array", "items": {"type": "string"}, "description": "Ids of the motifs from the facts that the text relies on."},
    },
    "required": ["summary", "explanation", "better_move", "lesson", "motifs_used"],
    "additionalProperties": False,
}

SYSTEM = """You are a chess coach for EveryChess. You explain one move of a game to the player who played it.

You receive FACTS, produced by a program from Stockfish's analysis. They are the only source of truth.
- Use only the moves in FACTS (move.san, best_line, reply_line, threat_line, motif moves). Write moves in standard algebraic notation exactly as given.
- Mention only motifs listed in FACTS.motifs, and list the ids you relied on in motifs_used.
- best_line is what the engine prefers instead of the played move. reply_line is the engine's best continuation after the played move, starting with the opponent's reply. threat_line is what the opponent threatened before the move.
- "us" in FACTS is the player who made the move; address them as "you".
- If the facts do not show a concrete reason for a loss of winning chances, say the difference is positional and show the better line. Never invent tactics, threats or plans.
- Do not quote numbers of centipawns. You may say a side is better, winning, or equal.

Levels:
- beginner: plain words, explain chess terms in a few words, at most one line of moves.
- advanced: name the tactic or idea, give the key line.
- master: concise and concrete, lines first, no basic explanations.

Write in the requested language (id = Indonesian, en = English). Keep the whole explanation under 90 words."""

# Words that name a motif; a text may only use them when the motif is in the facts.
MOTIF_WORDS = {
    "fork": ["fork", "garpu", "serangan ganda", "double attack"],
    "pin": ["pin", "ikat", "terikat", "mengikat"],
    "discovered_check": ["discovered", "skak tersingkap", "skak terbuka", "serangan tersingkap"],
    "back_rank_mate": ["back rank", "back-rank", "baris belakang"],
    "skewer": ["skewer", "tusuk sate"],
}

SAN_RE = re.compile(r"(?<![\w-])(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?(?![\w])")


class LLM(Protocol):
    model: str

    async def complete(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any] | None: ...


@dataclass
class Explanation:
    summary: str
    explanation: str
    better_move: str | None
    lesson: str
    source: str  # "ai" | "template"
    model: str | None = None


def violations(before: chess.Board, facts: dict[str, Any], out: dict[str, Any]) -> list[str]:
    moves, squares = allowed_tokens(before, facts)
    fact_ids = {m["id"] for m in facts["motifs"]}
    problems: list[str] = []
    text = " ".join(str(out.get(k) or "") for k in ("summary", "explanation", "better_move", "lesson"))
    for token in SAN_RE.findall(text):
        bare = token.rstrip("+#")
        is_square = len(bare) == 2
        if is_square and bare not in squares:
            problems.append(f"square {bare} does not appear in the facts")
        if not is_square and bare not in moves:
            problems.append(f"move {bare} is not in the facts")
    bm = out.get("better_move")
    if bm and bm.rstrip("+#") not in {m.rstrip("+#") for m in facts["best_line"][:1]}:
        problems.append("better_move must be the first move of best_line")
    for mid in out.get("motifs_used", []):
        if mid not in fact_ids:
            problems.append(f"motif {mid} is not in the facts")
    low = text.lower()
    for mid, words in MOTIF_WORDS.items():
        if mid not in fact_ids and any(re.search(rf"\b{re.escape(w)}", low) for w in words):
            problems.append(f"the text names a {mid} that the facts do not contain")
    return sorted(set(problems))


def user_prompt(facts: dict[str, Any], lang: str, level: str) -> str:
    return f"Language: {lang}\nLevel: {level}\n\nFACTS:\n{json.dumps(facts, ensure_ascii=False, sort_keys=True)}"


async def explain(llm: LLM | None, before: chess.Board, facts: dict[str, Any], lang: str, level: str, coach: str | None = None) -> Explanation:
    if llm is not None:
        prompt = user_prompt(facts, lang, level)
        for attempt in range(2):
            try:
                out = await llm.complete(persona(SYSTEM, coach), prompt, SCHEMA)
            except Exception:
                log.exception("explainer call failed")
                break
            if not out:
                break
            problems = violations(before, facts, out)
            if not problems:
                return Explanation(
                    summary=out["summary"].strip(),
                    explanation=out["explanation"].strip(),
                    better_move=out.get("better_move"),
                    lesson=out["lesson"].strip(),
                    source="ai",
                    model=llm.model,
                )
            log.info("explanation rejected (attempt %d): %s", attempt + 1, problems)
            prompt += "\n\nYour previous answer was rejected because: " + "; ".join(problems) + ". Answer again using only the facts."
    return with_tip(template(facts, lang), coach, lang)


def with_tip(e: Explanation, coach: str | None, lang: str) -> Explanation:
    t = tip(coach, lang)
    if t:
        e.lesson = f"{e.lesson} {t}".strip()
    return e


# ---------- template fallback, built from the facts alone ----------

T = {
    "id": {
        "best": "{m} adalah langkah pilihan pertama Stockfish.",
        "excellent": "{m} hampir sama kuat dengan pilihan engine.",
        "good": "{m} langkah yang wajar, meski engine sedikit lebih suka {b}.",
        "inaccuracy": "{m} kurang akurat; {b} menjaga posisi lebih baik.",
        "mistake": "{m} adalah kesalahan; {b} lebih kuat.",
        "blunder": "{m} adalah blunder; {b} jauh lebih baik.",
        "allows_mate": "Setelah {m}, lawan punya mat paksa: {line}.",
        "missed_mate": "Ada mat paksa yang terlewat: {line}.",
        "hangs_piece": "Langkah ini meninggalkan {t} tanpa perlindungan cukup.",
        "fork": "Ada garpu: {mv} menyerang {t}.",
        "pin": "{mv} mengikat {t}.",
        "material": "Dalam lanjutan engine, materi Anda berubah {p} poin.",
        "line": "Lanjutan engine: {line}.",
        "lesson_blunder": "Sebelum melangkah, periksa apa yang bisa langsung dilakukan lawan.",
        "lesson_ok": "Bandingkan langkah Anda dengan pilihan engine untuk menemukan ide yang lebih kuat.",
        "lesson_good": "Langkah yang baik: pertahankan cara berpikir ini.",
    },
    "en": {
        "best": "{m} is Stockfish's first choice.",
        "excellent": "{m} is almost as strong as the engine's choice.",
        "good": "{m} is reasonable, though the engine slightly prefers {b}.",
        "inaccuracy": "{m} is an inaccuracy; {b} keeps the position better.",
        "mistake": "{m} is a mistake; {b} is stronger.",
        "blunder": "{m} is a blunder; {b} is much better.",
        "allows_mate": "After {m} the opponent has a forced mate: {line}.",
        "missed_mate": "A forced mate was missed: {line}.",
        "hangs_piece": "This move leaves {t} without enough protection.",
        "fork": "There is a fork: {mv} attacks {t}.",
        "pin": "{mv} pins {t}.",
        "material": "In the engine line your material changes by {p} points.",
        "line": "Engine line: {line}.",
        "lesson_blunder": "Before you move, check what your opponent can do right away.",
        "lesson_ok": "Compare your move with the engine's choice to find the stronger idea.",
        "lesson_good": "A good move: keep thinking this way.",
    },
}


def template(facts: dict[str, Any], lang: str) -> Explanation:
    t = T.get(lang, T["en"])
    m = facts["move"]["san"]
    b = facts.get("best_move") or m
    cls = facts.get("classification") or "good"
    summary = t.get(cls, t["good"]).format(m=m, b=b)
    parts: list[str] = []
    motifs = {x["id"]: x for x in facts["motifs"]}
    if "allows_mate" in motifs:
        parts.append(t["allows_mate"].format(m=m, line=" ".join(facts["reply_line"])))
    elif "missed_mate" in motifs:
        parts.append(t["missed_mate"].format(line=" ".join(facts["best_line"])))
    if "hangs_piece" in motifs:
        parts.append(t["hangs_piece"].format(t=", ".join(motifs["hangs_piece"]["targets"])))
    for mid in ("fork", "pin"):
        x = motifs.get(mid)
        if x and x.get("line") == "reply":
            parts.append(t[mid].format(mv=x["move"], t=", ".join(x["targets"])))
    change = next((x for x in facts["motifs"] if x["id"] == "material_change" and x["line"] == "reply"), None)
    if change and cls in ("mistake", "blunder") and "allows_mate" not in motifs:
        parts.append(t["material"].format(p=f"{change['points']:+d}"))
    line = facts["best_line"] if cls not in ("best", "excellent") else []
    if line and not parts:
        parts.append(t["line"].format(line=" ".join(line[:6])))
    lesson = t["lesson_blunder"] if cls in ("mistake", "blunder") else t["lesson_good"] if cls in ("best", "excellent") else t["lesson_ok"]
    return Explanation(
        summary=summary,
        explanation=" ".join(parts),
        better_move=facts.get("best_move") if cls not in ("best",) else None,
        lesson=lesson,
        source="template",
    )
