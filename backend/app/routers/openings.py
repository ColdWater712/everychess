import json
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
from ..opening_guide import PROMPT_VERSION as GUIDE_VERSION
from ..opening_guide import cache_key as guide_key
from ..opening_guide import guide_facts, write_guide
from ..opening_guide import template as guide_template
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



# ---------- opening guides ----------


class SideGuide(BaseModel):
    plan: str
    attack: str
    defence: str
    development: str
    pawn_structure: str


class GuideOut(BaseModel):
    key: str
    overview: str
    white: SideGuide
    black: SideGuide
    typical_play: str
    source: str
    model: str | None
    games: int
    can_generate: bool


def _guide_out(key: str, g: dict, source: str, model: str | None, games: int, can_generate: bool) -> GuideOut:
    return GuideOut(key=key, overview=g["overview"], white=g["white"], black=g["black"], typical_play=g["typical_play"], source=source, model=model, games=games, can_generate=can_generate)


def _guide_row(slug: str, lang: str, level: str, g: dict, model: str | None, user_id) -> dict:
    o = by_slug()[slug]
    return {
        "cache_key": guide_key(slug, lang, level),
        "fen": o["epd"],
        "move_uci": o["uci"][-1],
        "lang": lang,
        "level": level,
        "summary": g["overview"],
        "explanation": json.dumps(g, ensure_ascii=False),
        "better_move": None,
        "lesson": g["typical_play"],
        "source": "ai",
        "model": model,
        "prompt_version": GUIDE_VERSION,
        "created_by": user_id,
    }


@router.get("/{slug}/guide", response_model=GuideOut)
async def get_guide(slug: str, db: Db, lang: Annotated[Lang, Query()] = "id", level: Annotated[Level, Query()] = "advanced"):
    """Public: the cached AI guide when there is one, otherwise a template from the same facts."""
    if slug not in by_slug():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "opening-not-found")
    key = guide_key(slug, lang, level)
    facts = await guide_facts(db, slug)
    games = (facts.get("professional_games") or {}).get("games", 0)
    cached = await db.get(Explanation, key)
    if cached:
        return _guide_out(key, json.loads(cached.explanation), "ai", cached.model, games, False)
    return _guide_out(key, guide_template(facts, lang), "template", None, games, get_llm() is not None)


@router.post("/{slug}/guide", response_model=GuideOut)
async def generate_guide(slug: str, db: Db, user: CurrentUser, lang: Annotated[Lang, Query()] = "id", level: Annotated[Level, Query()] = "advanced"):
    if slug not in by_slug():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "opening-not-found")
    key = guide_key(slug, lang, level)
    facts = await guide_facts(db, slug)
    games = (facts.get("professional_games") or {}).get("games", 0)
    cached = await db.get(Explanation, key)
    if cached:
        return _guide_out(key, json.loads(cached.explanation), "ai", cached.model, games, False)
    llm = get_llm()
    if llm is None:
        return _guide_out(key, guide_template(facts, lang), "template", None, games, False)
    since = datetime.now(UTC) - timedelta(days=1)
    used = await db.scalar(
        select(func.count()).select_from(Explanation).where(Explanation.created_by == user.id, Explanation.source == "ai", Explanation.created_at >= since)
    )
    if (used or 0) >= get_settings().daily_explanation_quota:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "explanation-quota-exceeded")
    g, source, model = await write_guide(llm, facts, lang, level)
    if source == "ai":
        await db.execute(insert(Explanation).values(**_guide_row(slug, lang, level, g, model, user.id)).on_conflict_do_nothing(index_elements=["cache_key"]))
        await db.commit()
    return _guide_out(key, g, source, model, games, source != "ai")
