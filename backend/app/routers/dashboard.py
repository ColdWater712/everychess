"""One request for the dashboard: saved games, how the player's moves were judged, puzzles, AI use."""

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import func, select

from ..config import get_settings
from ..deps import CurrentUser, Db
from ..models import Analysis, Explanation, MoveEval, PuzzleAttempt, User, UserGame

router = APIRouter(prefix="/api/me", tags=["dashboard"])

CLASSES = ("best", "excellent", "good", "inaccuracy", "mistake", "blunder")


class RecentGame(BaseModel):
    id: str
    title: str
    white: str | None
    black: str | None
    result: str | None
    ply_count: int
    updated_at: datetime
    analysis_status: str | None
    my_side: str | None
    my_accuracy: float | None


class MoveStats(BaseModel):
    games: int
    accuracy: float | None
    counts: dict[str, int]


class RatingPoint(BaseModel):
    at: datetime
    rating: int


class PuzzleStats(BaseModel):
    rating: int
    best: int
    attempts: int
    solved: int
    last_30_days: int
    history: list[RatingPoint]


class DashboardOut(BaseModel):
    display_name: str
    level: str
    games: int
    analysed: int
    recent_games: list[RecentGame]
    moves: MoveStats
    puzzles: PuzzleStats
    explanations_today: int
    explanation_quota: int


def my_side(user: User, white: str | None, black: str | None) -> str | None:
    """Which colour the account played, from its linked usernames or display name."""
    names = {n.strip().lower() for n in (user.lichess_username, user.chesscom_username, user.display_name) if n and n.strip()}
    w, b = (white or "").strip().lower(), (black or "").strip().lower()
    if w in names and b not in names:
        return "white"
    if b in names and w not in names:
        return "black"
    return None


@router.get("/dashboard", response_model=DashboardOut)
async def dashboard(user: CurrentUser, db: Db):
    games = (await db.scalars(select(UserGame).where(UserGame.user_id == user.id).order_by(UserGame.updated_at.desc()))).all()
    latest: dict = {}
    for a in (await db.scalars(select(Analysis).where(Analysis.user_id == user.id).order_by(Analysis.created_at))).all():
        latest[a.game_id] = a  # the newest analysis of each game wins

    counts = dict.fromkeys(CLASSES, 0)
    acc_sum = acc_n = side_games = 0
    per_game_acc: dict = {}
    for g in games:
        a = latest.get(g.id)
        side = my_side(user, g.white, g.black)
        if not a or a.status != "done" or not side:
            continue
        side_games += 1
        parity = 1 if side == "white" else 0  # ply 1 is White's first move
        rows = (
            await db.execute(
                select(MoveEval.classification, MoveEval.accuracy).where(MoveEval.analysis_id == a.id, MoveEval.ply > 0, MoveEval.ply % 2 == parity)
            )
        ).all()
        g_sum = g_n = 0
        for cls, acc in rows:
            if cls in counts:
                counts[cls] += 1
            if acc is not None:
                g_sum += acc
                g_n += 1
        if g_n:
            per_game_acc[g.id] = round(g_sum / g_n, 1)
            acc_sum += g_sum
            acc_n += g_n

    recent = [
        RecentGame(
            id=str(g.id),
            title=g.title,
            white=g.white,
            black=g.black,
            result=g.result,
            ply_count=g.ply_count,
            updated_at=g.updated_at,
            analysis_status=latest[g.id].status if g.id in latest else None,
            my_side=my_side(user, g.white, g.black),
            my_accuracy=per_game_acc.get(g.id),
        )
        for g in games[:6]
    ]

    attempts = (await db.scalars(select(PuzzleAttempt).where(PuzzleAttempt.user_id == user.id).order_by(PuzzleAttempt.created_at))).all()
    month = datetime.now(UTC) - timedelta(days=30)
    day = datetime.now(UTC) - timedelta(days=1)
    used = await db.scalar(
        select(func.count()).select_from(Explanation).where(Explanation.created_by == user.id, Explanation.source == "ai", Explanation.created_at >= day)
    )
    return DashboardOut(
        display_name=user.display_name,
        level=user.level,
        games=len(games),
        analysed=sum(1 for a in latest.values() if a.status == "done"),
        recent_games=recent,
        moves=MoveStats(games=side_games, accuracy=round(acc_sum / acc_n, 1) if acc_n else None, counts=counts),
        puzzles=PuzzleStats(
            rating=user.puzzle_rating,
            best=max([user.puzzle_rating, *(a.rating_after for a in attempts)]),
            attempts=len(attempts),
            solved=sum(1 for a in attempts if a.solved),
            last_30_days=sum(1 for a in attempts if a.created_at >= month),
            history=[RatingPoint(at=a.created_at, rating=a.rating_after) for a in attempts[-60:]],
        ),
        explanations_today=used or 0,
        explanation_quota=get_settings().daily_explanation_quota,
    )
