"""Evaluation set for facts and explanations.

    python -m eval.run                 # facts only: checks the expected motifs are detected
    python -m eval.run --explain       # also asks the explainer (needs EC_GEMINI_API_KEY or EC_ANTHROPIC_API_KEY)

Needs Stockfish (inside Docker: `docker compose run --rm worker python -m eval.run`).
Writes eval/report.jsonl with the facts, the explanation and an empty `rating` field for a
strong player to fill in (correct / partly / wrong). The DPPL target is 200 rated positions;
this file holds the seed set.
"""

import argparse
import asyncio
import json
from pathlib import Path

import chess
import chess.engine

from app.config import get_settings
from app.explainer import explain
from app.facts import Eval, build_facts
from app.llm import get_llm
from app.review import Score, review_move

HERE = Path(__file__).parent


def _eval(info: chess.engine.InfoDict) -> Eval:
    pov = info["score"].white()
    pv = [m.uci() for m in info.get("pv", [])][:12]
    if pov.is_mate():
        return Eval("mate", pov.mate() or 0, pv[0] if pv else None, pv)
    return Eval("cp", pov.score() or 0, pv[0] if pv else None, pv)


async def analyse(engine, board: chess.Board, depth: int) -> Eval:
    if board.is_checkmate():
        return Eval("cp", -10000 if board.turn == chess.WHITE else 10000)
    if board.is_game_over():
        return Eval("cp", 0)
    return _eval(await engine.analyse(board, chess.engine.Limit(depth=depth)))


async def main(with_explain: bool, depth: int, lang: str, level: str) -> int:
    s = get_settings()
    llm = get_llm() if with_explain else None
    if with_explain and llm is None:
        print("No EC_GEMINI_API_KEY or EC_ANTHROPIC_API_KEY: explanations will be templates.")
    _, engine = await chess.engine.popen_uci(s.stockfish_path)
    items = [json.loads(line) for line in (HERE / "positions.jsonl").read_text(encoding="utf8").splitlines() if line.strip()]
    passed = 0
    usage = {"input": 0, "output": 0}
    with (HERE / "report.jsonl").open("w", encoding="utf8") as out:
        for it in items:
            board = chess.Board(it["fen"])
            move = board.parse_san(it["move"])
            before = await analyse(engine, board, depth)
            after_board = board.copy()
            after_board.push(move)
            after = await analyse(engine, after_board, depth)
            cls, loss, _ = review_move(
                Score(before.score_type, before.score_value), Score(after.score_type, after.score_value), before.best, move.uci(), board.turn == chess.WHITE
            )
            facts = build_facts(board, move, before, after, cls, loss)
            found = {m["id"] for m in facts["motifs"]}
            missing = [e for e in it["expect"] if e not in found]
            ok = not missing
            passed += ok
            row = {"id": it["id"], "ok": ok, "missing": missing, "classification": cls, "found": sorted(found), "facts": facts}
            if with_explain:
                e = await explain(llm, board, facts, lang, level)
                row["explanation"] = e.__dict__
                row["rating"] = None
                if llm and llm.last_usage:
                    usage["input"] += llm.last_usage["input"]
                    usage["output"] += llm.last_usage["output"]
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(f"{'PASS' if ok else 'FAIL'} {it['id']:<18} {cls:<11} motifs={sorted(found)}" + (f" missing={missing}" if missing else ""))
    await engine.quit()
    print(f"\n{passed}/{len(items)} positions have their expected motifs. Report: eval/report.jsonl")
    if with_explain and llm:
        print(f"Tokens: {usage['input']} in, {usage['output']} out")
    return 0 if passed == len(items) else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--explain", action="store_true")
    ap.add_argument("--depth", type=int, default=16)
    ap.add_argument("--lang", default="id")
    ap.add_argument("--level", default="advanced")
    a = ap.parse_args()
    raise SystemExit(asyncio.run(main(a.explain, a.depth, a.lang, a.level)))
