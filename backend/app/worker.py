"""Analysis worker: takes queued jobs from Postgres (FOR UPDATE SKIP LOCKED) and runs Stockfish.

Run with `python -m app.worker`. Several workers can run side by side.
"""

import asyncio
import logging
import signal
from datetime import UTC, datetime, timedelta

import chess
import chess.engine
from sqlalchemy import delete, select, update

from .config import get_settings
from .db import SessionLocal
from .models import Analysis, MoveEval, UserGame
from .pgn import parse_game
from .facts import Eval, build_facts
from .review import Score, review_move

log = logging.getLogger("everychess.worker")
STALE_AFTER = timedelta(minutes=15)
_wake_event: asyncio.Event | None = None


def notify_worker() -> None:
    """Wakes the in-process embedded worker when a new analysis job is queued."""
    if _wake_event is not None:
        _wake_event.set()


def _score(info: chess.engine.InfoDict) -> Score:
    pov = info["score"].white()
    if pov.is_mate():
        return Score("mate", pov.mate() or 0)
    return Score("cp", pov.score() or 0)


def _terminal(board: chess.Board) -> Score | None:
    if board.is_checkmate():
        return Score("cp", -10000 if board.turn == chess.WHITE else 10000)
    if board.is_game_over(claim_draw=False):
        return Score("cp", 0)
    return None


async def claim_job() -> Analysis | None:
    async with SessionLocal() as db:
        # Requeue jobs whose worker died mid-run
        await db.execute(
            update(Analysis)
            .where(Analysis.status == "running", Analysis.started_at < datetime.now(UTC) - STALE_AFTER)
            .values(status="queued", progress=0)
        )
        job = (
            await db.execute(
                select(Analysis)
                .where(Analysis.status == "queued")
                .order_by(Analysis.created_at)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
        ).scalar_one_or_none()
        if job:
            job.status = "running"
            job.started_at = datetime.now(UTC)
            job.progress = 0
        await db.commit()
        return job


async def run_job(job: Analysis, engine: chess.engine.UciProtocol) -> None:
    async with SessionLocal() as db:
        game_row = await db.get(UserGame, job.game_id)
        if game_row is None:
            return
        game = parse_game(game_row.pgn)
        board = game.board()
        moves = list(game.mainline_moves())
        await db.execute(delete(MoveEval).where(MoveEval.analysis_id == job.id))
        await db.execute(
            update(Analysis)
            .where(Analysis.id == job.id)
            .values(total=len(moves), engine_version=engine.id.get("name", "Stockfish")[:60])
        )
        await db.commit()

        limit = chess.engine.Limit(depth=job.depth)
        threat_limit = chess.engine.Limit(depth=get_settings().threat_depth)
        prev: tuple[Score, str | None] | None = None
        prev_pv: list[str] = []
        prev_board: chess.Board | None = None
        for ply in range(len(moves) + 1):
            played = moves[ply - 1] if ply > 0 else None
            if played is not None:
                prev_board = board.copy(stack=False)
                board.push(played)
            score = _terminal(board)
            best, pv, depth = None, [], 0
            if score is None:
                info = await engine.analyse(board, limit)
                score = _score(info)
                pv = [m.uci() for m in info.get("pv", [])][:16]
                best = pv[0] if pv else None
                depth = info.get("depth", 0)
            row = MoveEval(
                analysis_id=job.id,
                ply=ply,
                fen=board.fen(),
                move_uci=played.uci() if played else None,
                score_type=score.type,
                score_value=score.value,
                best_uci=best,
                pv=pv,
                depth=depth,
                facts={},
            )
            if played is not None and prev is not None and prev_board is not None:
                white_moved = board.turn == chess.BLACK
                row.classification, row.loss, row.accuracy = review_move(prev[0], score, prev[1], played.uci(), white_moved)
                # What the opponent threatened before a weak move: search the position with the turn passed
                threat: list[str] | None = None
                if row.classification in ("inaccuracy", "mistake", "blunder") and not prev_board.is_check():
                    nb = prev_board.copy(stack=False)
                    nb.push(chess.Move.null())
                    if nb.is_valid() and not nb.is_game_over():
                        tinfo = await engine.analyse(nb, threat_limit)
                        threat = [m.uci() for m in tinfo.get("pv", [])][:4]
                row.facts = build_facts(
                    prev_board,
                    played,
                    Eval(prev[0].type, prev[0].value, prev[1], prev_pv),
                    Eval(score.type, score.value, best, pv),
                    row.classification,
                    row.loss,
                    threat,
                )
            db.add(row)
            prev = (score, best)
            prev_pv = pv
            # Commit every few plies so the client sees progress
            if ply % 4 == 0 or ply == len(moves):
                await db.execute(update(Analysis).where(Analysis.id == job.id).values(progress=ply))
                await db.commit()

        await db.execute(
            update(Analysis).where(Analysis.id == job.id).values(status="done", finished_at=datetime.now(UTC))
        )
        await db.commit()


async def fail_job(job: Analysis, reason: str) -> None:
    async with SessionLocal() as db:
        await db.execute(
            update(Analysis)
            .where(Analysis.id == job.id)
            .values(status="failed", error=reason[:200], finished_at=datetime.now(UTC))
        )
        await db.commit()


async def main() -> None:
    s = get_settings()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:  # Windows
            pass

    _, engine = await chess.engine.popen_uci(s.stockfish_path)
    await engine.configure({"Threads": s.analysis_threads, "Hash": s.analysis_hash_mb})
    log.info("worker ready: %s", engine.id.get("name"))
    try:
        while not stop.is_set():
            job = await claim_job()
            if job is None:
                try:
                    await asyncio.wait_for(stop.wait(), timeout=1.0)
                except TimeoutError:
                    pass
                continue
            log.info("analysis %s started (depth %s)", job.id, job.depth)
            try:
                await run_job(job, engine)
                log.info("analysis %s done", job.id)
            except chess.engine.EngineTerminatedError:
                await fail_job(job, "engine-crashed")
                _, engine = await chess.engine.popen_uci(s.stockfish_path)
                await engine.configure({"Threads": s.analysis_threads, "Hash": s.analysis_hash_mb})
            except Exception as e:  # keep the worker alive, record the failure
                log.exception("analysis %s failed", job.id)
                await fail_job(job, type(e).__name__)
    finally:
        await engine.quit()


async def run_embedded_worker(stop: asyncio.Event) -> None:
    """On-demand worker for single-container deployments.

    Only spawns Stockfish when a job is claimed and never polls the database while idle,
    so serverless Postgres (e.g. Neon Free) can auto-suspend and idle RAM stays low.
    """
    global _wake_event
    s = get_settings()
    wake = asyncio.Event()
    _wake_event = wake
    # Check once on startup in case jobs were queued before a restart
    wake.set()
    try:
        while not stop.is_set():
            wait_wake = asyncio.create_task(wake.wait())
            wait_stop = asyncio.create_task(stop.wait())
            done, pending = await asyncio.wait({wait_wake, wait_stop}, return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
            if stop.is_set():
                break
            wake.clear()

            try:
                job = await claim_job()
            except Exception:
                log.exception("embedded worker failed to claim job")
                continue
            if job is None:
                continue

            _, engine = await chess.engine.popen_uci(s.stockfish_path)
            await engine.configure({"Threads": s.analysis_threads, "Hash": s.analysis_hash_mb})
            log.info("embedded worker ready: %s", engine.id.get("name"))
            try:
                while job is not None and not stop.is_set():
                    log.info("analysis %s started (depth %s)", job.id, job.depth)
                    try:
                        await run_job(job, engine)
                        log.info("analysis %s done", job.id)
                    except chess.engine.EngineTerminatedError:
                        await fail_job(job, "engine-crashed")
                        _, engine = await chess.engine.popen_uci(s.stockfish_path)
                        await engine.configure({"Threads": s.analysis_threads, "Hash": s.analysis_hash_mb})
                    except Exception as e:
                        log.exception("analysis %s failed", job.id)
                        await fail_job(job, type(e).__name__)
                    job = await claim_job()
            finally:
                await engine.quit()
    finally:
        _wake_event = None


if __name__ == "__main__":
    asyncio.run(main())
