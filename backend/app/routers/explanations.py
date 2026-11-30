import hashlib
import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

import chess
from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from ..coaches import CoachId
from ..config import get_settings
from ..deps import CurrentUser, Db
from ..explainer import PROMPT_VERSION, explain
from ..facts import Eval, build_facts
from ..llm import get_llm
from ..models import Analysis, Explanation, Feedback, MoveEval

router = APIRouter(prefix="/api/explanations", tags=["explanations"])


class ExplainIn(BaseModel):
    analysis_id: uuid.UUID
    ply: int = Field(ge=1)
    lang: Literal["id", "en"] | None = None
    level: Literal["beginner", "advanced", "master"] | None = None
    coach: CoachId | None = None


class ExplanationOut(BaseModel):
    key: str
    summary: str
    explanation: str
    better_move: str | None
    lesson: str
    source: str
    model: str | None
    cached: bool


class FeedbackIn(BaseModel):
    value: Literal[-1, 1]
    note: str | None = Field(default=None, max_length=500)


def _out(e: Explanation, cached: bool) -> ExplanationOut:
    return ExplanationOut(
        key=e.cache_key,
        summary=e.summary,
        explanation=e.explanation,
        better_move=e.better_move,
        lesson=e.lesson,
        source=e.source,
        model=e.model,
        cached=cached,
    )


@router.post("", response_model=ExplanationOut)
async def explain_move(body: ExplainIn, user: CurrentUser, db: Db):
    s = get_settings()
    job = await db.scalar(select(Analysis).where(Analysis.id == body.analysis_id, Analysis.user_id == user.id))
    if not job:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "analysis-not-found")
    if job.status != "done":
        raise HTTPException(status.HTTP_409_CONFLICT, "analysis-not-done")
    rows = (
        await db.execute(
            select(MoveEval).where(MoveEval.analysis_id == job.id, MoveEval.ply.in_((body.ply - 1, body.ply))).order_by(MoveEval.ply)
        )
    ).scalars().all()
    if len(rows) != 2 or not rows[1].move_uci:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "move-not-found")
    prev, cur = rows
    lang = body.lang or user.lang
    level = body.level or user.level

    llm = get_llm()
    model = llm.model if llm else "template"
    raw = "|".join([prev.fen, cur.move_uci, lang, level, job.engine_version or "", str(job.depth), PROMPT_VERSION, model, body.coach or ""])
    key = hashlib.sha256(raw.encode()).hexdigest()

    cached = await db.get(Explanation, key)
    if cached:
        return _out(cached, cached=True)

    if llm:
        since = datetime.now(UTC) - timedelta(days=1)
        used = await db.scalar(
            select(func.count())
            .select_from(Explanation)
            .where(Explanation.created_by == user.id, Explanation.source == "ai", Explanation.created_at >= since)
        )
        if (used or 0) >= s.daily_explanation_quota:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "explanation-quota-exceeded")

    before = chess.Board(prev.fen)
    move = chess.Move.from_uci(cur.move_uci)
    facts = cur.facts or build_facts(
        before,
        move,
        Eval(prev.score_type, prev.score_value, prev.best_uci, prev.pv),
        Eval(cur.score_type, cur.score_value, cur.best_uci, cur.pv),
        cur.classification,
        cur.loss,
    )
    result = await explain(llm, before, facts, lang, level, body.coach)

    row = {
        "cache_key": key,
        "fen": prev.fen,
        "move_uci": cur.move_uci,
        "lang": lang,
        "level": level,
        "summary": result.summary,
        "explanation": result.explanation,
        "better_move": result.better_move,
        "lesson": result.lesson,
        "source": result.source,
        "model": result.model,
        "prompt_version": PROMPT_VERSION,
        "created_by": user.id,
    }
    # A template answer given because the model failed is not cached, so the next request tries the model again
    if result.source == "ai" or llm is None:
        await db.execute(insert(Explanation).values(**row).on_conflict_do_nothing(index_elements=["cache_key"]))
        await db.commit()
    e = Explanation(**row)
    return _out(e, cached=False)


@router.post("/{key}/feedback", status_code=status.HTTP_204_NO_CONTENT)
async def feedback(key: str, body: FeedbackIn, user: CurrentUser, db: Db):
    if not await db.get(Explanation, key):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "explanation-not-found")
    stmt = insert(Feedback).values(user_id=user.id, cache_key=key, value=body.value, note=body.note)
    await db.execute(
        stmt.on_conflict_do_update(index_elements=["user_id", "cache_key"], set_={"value": body.value, "note": body.note})
    )
    await db.commit()
