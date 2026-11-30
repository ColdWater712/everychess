"""Opening guides: how each side plays a variation, built from facts code can check.

Facts come from three places:
- the variation's final position: pawn structure, centre, open files, space, development, castling;
- Stockfish's line from that position (data/openings-eval.json): the natural next moves of each side;
- professional games that reached the variation (when the database has them): where each piece
  usually stands twenty plies later, which side each player castles, the usual pawn breaks, results.

The model writes the guide from these facts only and is checked like the move explainer; without
a model, or when its answer fails the check, a template is built from the same facts.
"""

import hashlib
import json
import logging
from collections import Counter
from typing import Any

import chess

from .coaches import persona, tip
from .explainer import LLM, SAN_RE
from .openings import by_slug, evals, opening_facts

log = logging.getLogger("everychess.opening_guide")

PROMPT_VERSION = "g2"
COACH = "opening"
SIDES = ("white", "black")
PIECE_NAMES = {chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook", chess.QUEEN: "queen"}
LOOK_AHEAD = 20  # plies after the variation at which piece placement is sampled
MAX_GAMES = 400


def cache_key(slug: str, lang: str, level: str) -> str:
    return hashlib.sha256(f"guide|{slug}|{lang}|{level}|{PROMPT_VERSION}".encode()).hexdigest()


# ---------- facts from the position ----------


def pawn_structure(board: chess.Board) -> dict[str, Any]:
    out: dict[str, Any] = {}
    files = {c: [chess.square_file(s) for s in board.pieces(chess.PAWN, c)] for c in (chess.WHITE, chess.BLACK)}
    name = {chess.WHITE: "white", chess.BLACK: "black"}
    for c in (chess.WHITE, chess.BLACK):
        other = not c
        mine, theirs = set(files[c]), set(files[other])
        pawns = sorted(board.pieces(chess.PAWN, c), key=lambda q: (chess.square_file(q), chess.square_rank(q)))
        fwd = 1 if c == chess.WHITE else -1
        chains = []
        for s in pawns:
            for df in (-1, 1):
                f, r = chess.square_file(s) + df, chess.square_rank(s) + fwd
                if 0 <= f < 8 and 0 <= r < 8 and chess.square(f, r) in pawns:
                    chains.append(f"{chess.square_name(s)}-{chess.square_name(chess.square(f, r))}")
        advanced = [chess.square_name(s) for s in pawns if (chess.square_rank(s) >= 4 if c == chess.WHITE else chess.square_rank(s) <= 3)]
        out[name[c]] = {
            "pawns": [chess.square_name(s) for s in pawns],
            "half_open_files": sorted(chess.FILE_NAMES[f] for f in range(8) if f not in mine and f in theirs),
            "isolated": sorted({chess.square_name(s) for s in pawns if chess.square_file(s) - 1 not in mine and chess.square_file(s) + 1 not in mine}),
            "doubled_files": sorted(chess.FILE_NAMES[f] for f, n in Counter(files[c]).items() if n > 1),
            "chains": chains,
            "space_pawns": advanced,
        }
    out["open_files"] = sorted(chess.FILE_NAMES[f] for f in range(8) if f not in files[chess.WHITE] and f not in files[chess.BLACK])
    centre = {sq: board.piece_at(chess.parse_square(sq)) for sq in ("d4", "e4", "d5", "e5", "d3", "e3", "d6", "e6", "c4", "c5", "f4", "f5")}
    blocked = []
    for f in ("c", "d", "e", "f"):
        for r in range(1, 7):
            a, b = board.piece_at(chess.parse_square(f"{f}{r}")), board.piece_at(chess.parse_square(f"{f}{r + 1}"))
            if a and b and a.piece_type == b.piece_type == chess.PAWN and a.color == chess.WHITE and b.color == chess.BLACK:
                blocked.append(f"{f}{r}/{f}{r + 1}")
    centre_pawns = sum(1 for p in centre.values() if p and p.piece_type == chess.PAWN)
    out["centre"] = "closed" if len(blocked) >= 2 else "locked pawn pair" if blocked else "open" if centre_pawns <= 1 else "mobile"
    out["blocked_pawns"] = blocked
    return out


def development(board: chess.Board) -> dict[str, Any]:
    homes = {
        chess.WHITE: {chess.B1: "knight", chess.G1: "knight", chess.C1: "bishop", chess.F1: "bishop"},
        chess.BLACK: {chess.B8: "knight", chess.G8: "knight", chess.C8: "bishop", chess.F8: "bishop"},
    }
    out = {}
    for c, side in ((chess.WHITE, "white"), (chess.BLACK, "black")):
        undeveloped = []
        for sq, kind in homes[c].items():
            p = board.piece_at(sq)
            if p and p.color == c and PIECE_NAMES.get(p.piece_type) == kind:
                undeveloped.append(f"{kind} on {chess.square_name(sq)}")
        developed = [
            f"{PIECE_NAMES[p.piece_type]} on {chess.square_name(s)}"
            for s, p in board.piece_map().items()
            if p.color == c and p.piece_type in (chess.KNIGHT, chess.BISHOP, chess.QUEEN) and s not in homes[c] and s not in (chess.D1, chess.D8)
        ]
        out[side] = {"undeveloped": undeveloped, "developed": developed}
    return out


def engine_plans(slug: str, board: chess.Board) -> dict[str, list[str]]:
    ev = evals().get(slug)
    plans: dict[str, list[str]] = {"white": [], "black": []}
    if not ev:
        return plans
    b = board.copy()
    for san in ev["best_line"]:
        try:
            m = b.parse_san(san)
        except ValueError:
            break
        plans["white" if b.turn == chess.WHITE else "black"].append(san)
        b.push(m)
    return plans


# ---------- facts from professional games ----------


async def game_stats(db, san: list[str]) -> dict[str, Any] | None:
    from sqlalchemy import select

    from .models import ProGame

    prefix = " ".join(san)
    rows = (
        await db.execute(
            select(ProGame.moves, ProGame.result).where((ProGame.moves == prefix) | ProGame.moves.startswith(prefix + " ")).limit(MAX_GAMES)
        )
    ).all()
    if len(rows) < 5:
        return {"games": len(rows)} if rows else None
    squares: dict[str, Counter] = {}
    castles = {"white": Counter(), "black": Counter()}
    breaks = {"white": Counter(), "black": Counter()}
    results = Counter(r.result for r in rows)
    for moves, _ in rows:
        sans = moves.split()
        b = chess.Board()
        castled = {"white": "none", "black": "none"}
        for i, s in enumerate(sans[: len(san) + LOOK_AHEAD]):
            try:
                m = b.parse_san(s)
            except ValueError:
                break
            side = "white" if b.turn == chess.WHITE else "black"
            if b.is_castling(m):
                castled[side] = "queenside" if chess.square_file(m.to_square) < 4 else "kingside"
            if i >= len(san) and b.piece_type_at(m.from_square) == chess.PAWN and chess.square_rank(m.to_square) in (3, 4):
                breaks[side][s] += 1
            b.push(m)
        for side in SIDES:
            castles[side][castled[side]] += 1
        for sq, p in b.piece_map().items():
            if p.piece_type in PIECE_NAMES:
                key = f"{'white' if p.color else 'black'} {PIECE_NAMES[p.piece_type]}"
                squares.setdefault(key, Counter())[chess.square_name(sq)] += 1
    n = len(rows)
    pct = lambda c: round(100 * c / n)  # noqa: E731
    return {
        "games": n,
        "score_pct": {"white_wins": pct(results["1-0"]), "draws": pct(results["1/2-1/2"]), "black_wins": pct(results["0-1"])},
        "castling_pct": {side: {k: pct(v) for k, v in castles[side].most_common()} for side in SIDES},
        "usual_squares_after_20_plies": {k: [f"{sq} {pct(c)}%" for sq, c in v.most_common(2) if pct(c) >= 20] for k, v in squares.items()},
        "usual_pawn_moves": {side: [f"{s} {pct(c)}%" for s, c in breaks[side].most_common(4) if pct(c) >= 10] for side in SIDES},
    }


async def guide_facts(db, slug: str) -> dict[str, Any]:
    o = by_slug()[slug]
    base = opening_facts(slug)
    board = chess.Board()
    for u in o["uci"]:
        board.push_uci(u)
    facts = {
        "name": base["name"],
        "eco": base["eco"],
        "moves": base["moves"],
        "defining_moves": base["defining_moves"],
        "side_to_move": base["side_to_move"],
        "material_white_minus_black": base["material_white_minus_black"],
        "gambit_in_name": base["gambit_in_name"],
        "castling": base["castled_or_rights"],
        "pawn_structure": pawn_structure(board),
        "development": development(board),
        "engine_next_moves": engine_plans(slug, board),
        "engine_verdict": base.get("engine", {}).get("verdict"),
        "sub_variations": base["sub_variations"],
    }
    stats = await game_stats(db, o["san"]) if db is not None else None
    if stats:
        facts["professional_games"] = stats
    return facts


# ---------- the model and its check ----------

SECTION = {
    "type": "object",
    "properties": {
        "plan": {"type": "string", "description": "The side's main plan in two or three sentences."},
        "attack": {"type": "string", "description": "Where and how this side attacks."},
        "defence": {"type": "string", "description": "What this side must watch for and how it defends."},
        "development": {"type": "string", "description": "Natural squares for the pieces and the order to develop them."},
        "pawn_structure": {"type": "string", "description": "What the pawn structure means for this side: breaks, weaknesses, files."},
    },
    "required": ["plan", "attack", "defence", "development", "pawn_structure"],
    "additionalProperties": False,
}

SCHEMA = {
    "type": "object",
    "properties": {
        "overview": {"type": "string", "description": "Two sentences: what kind of game this variation gives."},
        "white": SECTION,
        "black": SECTION,
        "typical_play": {"type": "string", "description": "Two or three sentences on how games usually go."},
    },
    "required": ["overview", "white", "black", "typical_play"],
    "additionalProperties": False,
}

SYSTEM = """You are a chess coach for EveryChess. You write a short opening guide for one named variation, for both White and Black.

You receive FACTS produced by a program from the position, Stockfish and (when present) professional games. They are the only source of concrete information.
- Write moves only from FACTS (moves, defining_moves, engine_next_moves, sub_variations.next_moves, professional_games.usual_pawn_moves), exactly as given.
- Name a square only if it appears in FACTS (pawn lists, piece squares, files and moves).
- engine_next_moves are Stockfish's natural continuations for each side; use them for development and plans.
- professional_games, when present, says where pieces usually stand, where players castle and which pawn moves are common; prefer it over general ideas, and do not quote its percentages unless they help.
- Explain using chess principles (centre, development, king safety, open and half-open files, pawn breaks, weak squares) tied to these facts. Never invent concrete lines, traps, statistics, player names, years or history.
- If professional_games is missing, do not claim what players usually do; describe what the position suggests.

Levels:
- beginner: plain words, explain each term briefly, one idea per field.
- advanced: name the plans and pawn breaks, give the key moves.
- master: concise and concrete.

Write in the requested language (id = Indonesian, en = English). Each field at most 60 words."""


def _allowed(facts: dict[str, Any]) -> tuple[set[str], set[str]]:
    blob = json.dumps(facts, ensure_ascii=False)
    squares = set(SQUARE_RE.findall(blob))
    moves = {t.rstrip("+#") for t in SAN_RE.findall(blob)}
    board = chess.Board()
    for s in facts["moves"]:
        board.push_san(s)
    for sq, p in board.piece_map().items():
        if p.piece_type != chess.PAWN:
            moves.add(p.symbol().upper() + chess.square_name(sq))
    return moves, squares


SQUARE_RE = __import__("re").compile(r"(?<![a-z])([a-h][1-8])(?![0-9])")


def texts(out: dict[str, Any]) -> list[str]:
    parts = [out.get("overview", ""), out.get("typical_play", "")]
    for side in SIDES:
        parts += [str(v) for v in (out.get(side) or {}).values()]
    return parts


def violations(facts: dict[str, Any], out: dict[str, Any]) -> list[str]:
    import re

    moves, squares = _allowed(facts)
    text = " ".join(texts(out))
    problems = []
    for token in SAN_RE.findall(text):
        bare = token.rstrip("+#")
        if len(bare) == 2:
            if bare not in squares:
                problems.append(f"square {bare} does not appear in the facts")
        elif bare not in moves:
            problems.append(f"move {bare} is not in the facts")
    if re.search(r"\b(1[5-9]|20)\d{2}\b", text):
        problems.append("the text names a year, which is not in the facts")
    return sorted(set(problems))


async def write_guide(llm: LLM | None, facts: dict[str, Any], lang: str, level: str) -> tuple[dict[str, Any], str, str | None]:
    """Returns the guide, its source ("ai" or "template") and the model."""
    if llm is not None:
        prompt = f"Language: {lang}\nLevel: {level}\n\nFACTS:\n{json.dumps(facts, ensure_ascii=False, sort_keys=True)}"
        for attempt in range(2):
            try:
                out = await llm.complete(persona(SYSTEM, COACH), prompt, SCHEMA)
            except Exception:
                log.exception("guide call failed")
                break
            if not out:
                break
            problems = violations(facts, out)
            if not problems:
                return out, "ai", llm.model
            log.info("guide rejected (attempt %d): %s", attempt + 1, problems)
            prompt += "\n\nYour previous answer was rejected because: " + "; ".join(problems) + ". Answer again using only the facts."
    return template(facts, lang), "template", None


# ---------- template ----------

W = {
    "id": {
        "white": "Putih", "black": "Hitam",
        "centre": {"closed": "Pusat tertutup: bidak saling mengunci, jadi permainan bergeser ke sayap.", "locked pawn pair": "Ada sepasang bidak pusat yang saling mengunci; terobosan bidak di sebelahnya menjadi penting.", "open": "Pusat terbuka: buah bergerak bebas, dan perkembangan cepat serta keamanan raja paling penting.", "mobile": "Pusat masih cair: siapa yang menguasai dan memajukan bidak pusat menentukan arah partai."},
        "overview": "{name} ({eco}). {centre}",
        "gambit": "{side} memberikan materi demi perkembangan dan inisiatif.",
        "engine": "Menurut Stockfish posisinya: {verdict}.",
        "plan_moves": "Lanjutan alami menurut Stockfish untuk {side}: {moves}.",
        "plan_none": "Selesaikan perkembangan buah, rokade, lalu hubungkan benteng.",
        "attack_files": "Kolom {files} setengah terbuka untuk {side}: tempatkan benteng atau menteri di sana untuk menekan.",
        "attack_space": "Bidak di {pawns} memberi ruang; serangan biasanya datang di sayap tempat bidak itu berada.",
        "attack_breaks": "Terobosan bidak yang sering dimainkan: {moves}.",
        "attack_none": "Cari serangan setelah perkembangan selesai, di sayap tempat Anda punya lebih banyak ruang.",
        "attack_engine_breaks": "Langkah bidak yang disarankan Stockfish: {moves}.",
        "attack_base": "Dasar rantai bidak lawan ada di {squares}: sasaran utama untuk terobosan bidak dan tekanan buah.",
        "defence_weak": "Waspadai kelemahan sendiri: {items}.",
        "defence_king": "Raja: {state}.",
        "defence_castle": "Pemain profesional biasanya merokade ke {side_name} ({pct}% partai).",
        "dev_undeveloped": "Buah yang belum keluar: {items}.",
        "dev_squares": "Petak yang biasa ditempati: {items}.",
        "dev_done": "Buah ringan sudah berkembang; berikutnya rokade dan aktifkan benteng.",
        "pawns": "Bidak {side}: {pawns}.",
        "chains": "Rantai bidak {chains}: ujungnya memberi ruang, dasarnya harus dijaga.",
        "isolated": "Bidak terisolasi di {sq} butuh perlindungan buah, tetapi memberi kolom terbuka di sampingnya.",
        "doubled": "Bidak dobel di kolom {files}.",
        "typical_games": "Dari {n} partai profesional: Putih menang {w}%, remis {d}%, Hitam menang {b}%.",
        "typical_subs": "Cabang bernama berikutnya: {subs}.",
        "typical_none": "Belum ada cukup partai profesional untuk variasi ini di database.",
        "castle": {"kingside": "sayap raja", "queenside": "sayap menteri", "none": "tidak rokade"},
        "king": {"castled": "sudah rokade", "king moved, cannot castle": "sudah bergerak, tidak bisa rokade", "lost castling rights": "kehilangan hak rokade"},
        "can_castle": "masih bisa rokade",
        "piece": {"knight": "kuda", "bishop": "gajah", "rook": "benteng", "queen": "menteri"},
        "on": "di",
    },
    "en": {
        "white": "White", "black": "Black",
        "centre": {"closed": "A closed centre: the pawns lock each other, so play moves to the wings.", "locked pawn pair": "One pair of centre pawns is locked; pawn breaks next to it matter most.", "open": "An open centre: pieces move freely, and quick development and king safety come first.", "mobile": "A fluid centre: whoever controls and advances the centre pawns sets the course of the game."},
        "overview": "{name} ({eco}). {centre}",
        "gambit": "{side} gives material for development and the initiative.",
        "engine": "Stockfish assesses the position: {verdict}.",
        "plan_moves": "Stockfish's natural continuation for {side}: {moves}.",
        "plan_none": "Finish developing, castle, then connect the rooks.",
        "attack_files": "The {files} file is half-open for {side}: put a rook or the queen there to apply pressure.",
        "attack_space": "The pawns on {pawns} gain space; attacks usually come on the wing where they stand.",
        "attack_breaks": "Common pawn breaks: {moves}.",
        "attack_none": "Look for an attack once development is complete, on the wing where you have more space.",
        "attack_engine_breaks": "Pawn moves Stockfish suggests: {moves}.",
        "attack_base": "The base of the opponent's pawn chain is on {squares}: the main target for pawn breaks and piece pressure.",
        "defence_weak": "Watch your own weaknesses: {items}.",
        "defence_king": "King: {state}.",
        "defence_castle": "Professionals usually castle {side_name} ({pct}% of games).",
        "dev_undeveloped": "Pieces still at home: {items}.",
        "dev_squares": "Usual squares: {items}.",
        "dev_done": "The minor pieces are out; next, castle and activate the rooks.",
        "pawns": "{side}'s pawns: {pawns}.",
        "chains": "Pawn chain {chains}: its head gains space, its base must be defended.",
        "isolated": "The isolated pawn on {sq} needs piece support, but the files beside it are open.",
        "doubled": "Doubled pawns on the {files} file.",
        "typical_games": "From {n} professional games: White wins {w}%, draws {d}%, Black wins {b}%.",
        "typical_subs": "Named branches that follow: {subs}.",
        "typical_none": "The database does not hold enough professional games in this variation yet.",
        "castle": {"kingside": "kingside", "queenside": "queenside", "none": "not at all"},
        "king": {"castled": "already castled", "king moved, cannot castle": "has moved and cannot castle", "lost castling rights": "has lost the right to castle"},
        "can_castle": "can still castle",
        "piece": {"knight": "knight", "bishop": "bishop", "rook": "rook", "queen": "queen"},
        "on": "on",
    },
}


def _pieces(items: list[str], w: dict) -> str:
    out = []
    for it in items:
        kind, _, sq = it.partition(" on ")
        out.append(f"{w['piece'].get(kind, kind)} {w['on']} {sq}")
    return ", ".join(out)


def template(facts: dict[str, Any], lang: str) -> dict[str, Any]:
    w = W.get(lang, W["en"])
    ps = facts["pawn_structure"]
    pro = facts.get("professional_games") or {}
    overview = [w["overview"].format(name=facts["name"], eco=facts["eco"], centre=w["centre"][ps["centre"]])]
    bal = facts["material_white_minus_black"]
    if bal:
        overview.append(w["gambit"].format(side=w["black"] if bal > 0 else w["white"]))
    if facts.get("engine_verdict"):
        from .opening_explainer import T as OT

        overview.append(w["engine"].format(verdict=OT.get(lang, OT["en"])["verdict"].get(facts["engine_verdict"], facts["engine_verdict"])))
    guide: dict[str, Any] = {"overview": " ".join(overview)}
    for side in SIDES:
        name = w[side]
        mine = ps[side]
        nxt = facts["engine_next_moves"].get(side) or []
        plan = w["plan_moves"].format(side=name, moves=", ".join(nxt[:4])) if nxt else w["plan_none"]
        attack = []
        if mine["half_open_files"]:
            attack.append(w["attack_files"].format(files=", ".join(mine["half_open_files"]), side=name))
        if mine["space_pawns"]:
            attack.append(w["attack_space"].format(pawns=", ".join(mine["space_pawns"])))
        breaks = [b.split()[0] for b in ((pro.get("usual_pawn_moves") or {}).get(side) or [])]
        engine_pawn = [m for m in nxt if m[0] in "abcdefgh"]
        if breaks:
            attack.append(w["attack_breaks"].format(moves=", ".join(breaks)))
        elif engine_pawn:
            attack.append(w["attack_engine_breaks"].format(moves=", ".join(engine_pawn[:2])))
        theirs = ps["black" if side == "white" else "white"]["chains"]
        ends = {c.split("-")[1] for c in theirs}
        bases = sorted({c.split("-")[0] for c in theirs} - ends)
        if bases:
            attack.append(w["attack_base"].format(squares=", ".join(bases)))
        defence = []
        weak = [*mine["isolated"], *(f"{f}" for f in mine["doubled_files"])]
        if weak:
            defence.append(w["defence_weak"].format(items=", ".join(weak)))
        state = facts["castling"][side]
        defence.append(w["defence_king"].format(state=w["king"].get(state, w["can_castle"])))
        cast = (pro.get("castling_pct") or {}).get(side)
        if cast:
            top, pct = next(iter(cast.items()))
            defence.append(w["defence_castle"].format(side_name=w["castle"].get(top, top), pct=pct))
        dev = []
        und = facts["development"][side]["undeveloped"]
        dev.append(w["dev_undeveloped"].format(items=_pieces(und, w)) if und else w["dev_done"])
        usual = [f"{w['piece'].get(k.split()[1], k.split()[1])} {v[0].split()[0]}" for k, v in (pro.get("usual_squares_after_20_plies") or {}).items() if k.startswith(side) and v]
        if usual:
            dev.append(w["dev_squares"].format(items=", ".join(usual[:5])))
        pawns = [w["pawns"].format(side=name, pawns=", ".join(mine["pawns"]))]
        if mine["chains"]:
            pawns.append(w["chains"].format(chains=", ".join(mine["chains"][:2])))
        if mine["isolated"]:
            pawns.append(w["isolated"].format(sq=mine["isolated"][0]))
        if mine["doubled_files"]:
            pawns.append(w["doubled"].format(files=", ".join(mine["doubled_files"])))
        guide[side] = {
            "plan": plan,
            "attack": " ".join(attack) or w["attack_none"],
            "defence": " ".join(defence),
            "development": " ".join(dev),
            "pawn_structure": " ".join(pawns),
        }
    typical = []
    if pro.get("score_pct"):
        s = pro["score_pct"]
        typical.append(w["typical_games"].format(n=pro["games"], w=s["white_wins"], d=s["draws"], b=s["black_wins"]))
    else:
        typical.append(w["typical_none"])
    subs = list(dict.fromkeys(sv["name"] for sv in facts["sub_variations"] if sv["name"] != facts["name"]))[:3]
    if subs:
        typical.append(w["typical_subs"].format(subs=", ".join(subs)))
    t = tip(COACH, lang)
    if t:
        typical.append(t)
    guide["typical_play"] = " ".join(typical)
    return guide


async def batch(langs: list[str], levels: list[str], limit: int, rpm: float) -> None:
    """Fills the guide cache for every variation; resumable, like the explanation batch."""
    import asyncio
    import time

    from sqlalchemy import select
    from sqlalchemy.dialects.postgresql import insert

    from .db import SessionLocal
    from .llm import get_llm
    from .models import Explanation
    from .openings import all_openings
    from .routers.openings import _guide_row

    llm = get_llm()
    if llm is None:
        print("No EC_GEMINI_API_KEY or EC_ANTHROPIC_API_KEY: guides stay templates.")
        return
    gap = 60.0 / rpm
    calls = made = failed = 0
    async with SessionLocal() as db:
        have = set((await db.scalars(select(Explanation.cache_key).where(Explanation.prompt_version == PROMPT_VERSION))).all())
        todo = [(o["slug"], lang, level) for o in all_openings() for lang in langs for level in levels if cache_key(o["slug"], lang, level) not in have]
        print(f"{len(todo)} guides to write with {llm.model}")
        for slug, lang, level in todo:
            if limit and calls >= limit:
                break
            t0 = time.monotonic()
            g, source, model = await write_guide(llm, await guide_facts(db, slug), lang, level)
            calls += 1
            if source == "ai":
                await db.execute(insert(Explanation).values(**_guide_row(slug, lang, level, g, model, None)).on_conflict_do_nothing(index_elements=["cache_key"]))
                await db.commit()
                made += 1
            else:
                failed += 1
                if failed >= 5 and made == 0:
                    print("The model keeps failing (quota or key?). Stopping.")
                    break
            await asyncio.sleep(max(0.0, gap - (time.monotonic() - t0)))
    print(f"Done: {calls} calls, {made} guides saved, {failed} fell back to the template")
