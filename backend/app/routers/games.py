import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from ..config import get_settings
from ..deps import CurrentUser, Db
from ..models import Analysis, UserGame
from ..pgn import PgnError, parse_game, summary
from ..schemas import AnalysisIn, AnalysisOut, AnalysisSummary, GameDetail, GameIn, GameOut, GameUpdate, MoveEvalOut
from ..worker import notify_worker

router = APIRouter(prefix="/api", tags=["games"])


def _latest(game: UserGame) -> AnalysisSummary | None:
    if not game.analyses:
        return None
    a = max(game.analyses, key=lambda x: x.created_at)
    return AnalysisSummary.model_validate(a)


def _job_out(job: Analysis, with_evals: bool = False) -> AnalysisOut:
    base = AnalysisSummary.model_validate(job).model_dump()
    return AnalysisOut(
        **base,
        game_id=job.game_id,
        engine_version=job.engine_version,
        error=job.error,
        evals=[MoveEvalOut.model_validate(e) for e in job.evals] if with_evals else [],
    )


def _out(game: UserGame, detail: bool = False):
    model = GameDetail if detail else GameOut
    data = model.model_validate(game, from_attributes=True)
    data.latest_analysis = _latest(game)
    return data


async def _own_game(db: Db, user: CurrentUser, game_id: uuid.UUID) -> UserGame:
    game = (
        await db.execute(
            select(UserGame)
            .options(selectinload(UserGame.analyses))
            .where(UserGame.id == game_id, UserGame.user_id == user.id)
        )
    ).scalar_one_or_none()
    if not game:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "game-not-found")
    return game


def _parse(pgn: str):
    if len(pgn) > get_settings().max_pgn_chars:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "pgn-too-large")
    try:
        return parse_game(pgn)
    except PgnError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from None


@router.get("/games", response_model=list[GameOut])
async def list_games(user: CurrentUser, db: Db):
    games = (
        await db.execute(
            select(UserGame)
            .options(selectinload(UserGame.analyses))
            .where(UserGame.user_id == user.id)
            .order_by(UserGame.updated_at.desc())
            .limit(200)
        )
    ).scalars()
    return [_out(g) for g in games]


@router.post("/games", response_model=GameDetail, status_code=status.HTTP_201_CREATED)
async def create_game(body: GameIn, user: CurrentUser, db: Db):
    count = await db.scalar(select(func.count()).select_from(UserGame).where(UserGame.user_id == user.id))
    if (count or 0) >= get_settings().max_games_per_user:
        raise HTTPException(status.HTTP_409_CONFLICT, "too-many-games")
    game = _parse(body.pgn)
    info = summary(game)
    row = UserGame(
        user_id=user.id,
        pgn=body.pgn.strip(),
        source=body.source,
        **{**info, "title": (body.title or info["title"]).strip()[:200]},
    )
    row.analyses = []
    db.add(row)
    await db.commit()
    return _out(row, detail=True)


@router.get("/games/{game_id}", response_model=GameDetail)
async def get_game(game_id: uuid.UUID, user: CurrentUser, db: Db):
    return _out(await _own_game(db, user, game_id), detail=True)


@router.patch("/games/{game_id}", response_model=GameDetail)
async def update_game(game_id: uuid.UUID, body: GameUpdate, user: CurrentUser, db: Db):
    game = await _own_game(db, user, game_id)
    if body.pgn is not None:
        info = summary(_parse(body.pgn))
        game.pgn = body.pgn.strip()
        game.white, game.black, game.result, game.ply_count = info["white"], info["black"], info["result"], info["ply_count"]
    if body.title is not None and body.title.strip():
        game.title = body.title.strip()
    game.updated_at = datetime.now(UTC)
    await db.commit()
    return _out(game, detail=True)


@router.delete("/games/{game_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_game(game_id: uuid.UUID, user: CurrentUser, db: Db):
    game = await _own_game(db, user, game_id)
    await db.delete(game)
    await db.commit()


@router.post("/games/{game_id}/analyses", response_model=AnalysisOut, status_code=status.HTTP_202_ACCEPTED)
async def request_analysis(game_id: uuid.UUID, body: AnalysisIn, user: CurrentUser, db: Db):
    s = get_settings()
    game = await _own_game(db, user, game_id)
    if game.ply_count == 0:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "no-moves")
    active = await db.scalar(
        select(Analysis).where(Analysis.game_id == game.id, Analysis.status.in_(("queued", "running")))
    )
    if active:
        return _job_out(active)
    since = datetime.now(UTC) - timedelta(days=1)
    used = await db.scalar(
        select(func.count()).select_from(Analysis).where(Analysis.user_id == user.id, Analysis.created_at >= since, Analysis.auto.is_(False))
    )
    if (used or 0) >= s.daily_analysis_quota:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "quota-exceeded")
    job = Analysis(
        game_id=game.id, user_id=user.id, depth=body.depth or s.analysis_depth, total=game.ply_count, status="queued"
    )
    db.add(job)
    await db.commit()
    notify_worker()
    return _job_out(job)


@router.get("/analyses/{analysis_id}", response_model=AnalysisOut)
async def get_analysis(analysis_id: uuid.UUID, user: CurrentUser, db: Db):
    job = (
        await db.execute(
            select(Analysis)
            .options(selectinload(Analysis.evals))
            .where(Analysis.id == analysis_id, Analysis.user_id == user.id)
        )
    ).scalar_one_or_none()
    if not job:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "analysis-not-found")
    return _job_out(job, with_evals=True)
