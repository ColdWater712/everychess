from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from ..config import get_settings
from ..deps import CurrentUser, Db
from ..llm import get_llm
from ..models import Explanation
from ..opening_explainer import cache_key, explain_opening, row, template
from ..openings import by_slug, opening_facts

router = APIRouter(prefix="/api/openings", tags=["openings"])

Lang = Literal["id", "en"]
Level = Literal["beginner", "advanced", "master"]


class EngineOut(BaseModel):
    verdict: str
    best_line: list[str]
    depth: int


class OpeningExplanationOut(BaseModel):
    key: str
    summary: str
    explanation: str
    lesson: str
    source: str
    model: str | None
    engine: EngineOut | None
    # True when the AI can still be asked for this variation (no AI answer cached yet)
    can_generate: bool


def _facts(slug: str) -> dict[str, Any]:
    if slug not in by_slug():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "opening-not-found")
    return opening_facts(slug)


def _out(key: str, e, facts: dict[str, Any], can_generate: bool) -> OpeningExplanationOut:
    return OpeningExplanationOut(
        key=key,
        summary=e.summary,
        explanation=e.explanation,
        lesson=e.lesson,
        source=e.source,
        model=e.model,
        engine=facts.get("engine"),
        can_generate=can_generate,
    )


@router.get("/{slug}/explanation", response_model=OpeningExplanationOut)
async def get_explanation(slug: str, db: Db, lang: Annotated[Lang, Query()] = "id", level: Annotated[Level, Query()] = "advanced"):
    """Public: the cached AI explanation when there is one, otherwise a template built on the spot."""
    facts = _facts(slug)
    key = cache_key(slug, lang, level)
    cached = await db.get(Explanation, key)
    if cached:
        return _out(key, cached, facts, False)
    return _out(key, template(facts, lang), facts, get_llm() is not None)


@router.post("/{slug}/explanation", response_model=OpeningExplanationOut)
async def generate_explanation(
    slug: str,
    db: Db,
    user: CurrentUser,
    lang: Annotated[Lang, Query()] = "id",
    level: Annotated[Level, Query()] = "advanced",
):
    """Signed in: ask the AI now. Shares the daily explanation quota with move explanations."""
    facts = _facts(slug)
    key = cache_key(slug, lang, level)
    cached = await db.get(Explanation, key)
    if cached:
        return _out(key, cached, facts, False)
    llm = get_llm()
    if llm is None:
        return _out(key, template(facts, lang), facts, False)
    since = datetime.now(UTC) - timedelta(days=1)
    used = await db.scalar(
        select(func.count())
        .select_from(Explanation)
        .where(Explanation.created_by == user.id, Explanation.source == "ai", Explanation.created_at >= since)
    )
    if (used or 0) >= get_settings().daily_explanation_quota:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "explanation-quota-exceeded")
    e = await explain_opening(llm, facts, lang, level)
    if e.source == "ai":
        await db.execute(insert(Explanation).values(**row(slug, lang, level, e, user.id)).on_conflict_do_nothing(index_elements=["cache_key"]))
        await db.commit()
    return _out(key, e, facts, e.source != "ai")

