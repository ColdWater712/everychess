"""One request for the dashboard: saved games, how the player's moves were judged, puzzles, AI use."""

import io
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache

import chess.pgn

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import func, select

from ..config import get_settings
from ..deps import CurrentUser, Db
from ..linked import is_syncing, schedule_sync
from ..models import Analysis, Explanation, MoveEval, OnlineGame, PlayRating, PuzzleAttempt, User, UserGame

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


class Results(BaseModel):
    win: int = 0
    draw: int = 0
    loss: int = 0


class AccuracyPoint(BaseModel):
    at: datetime
    accuracy: float


class ActivityDay(BaseModel):
    day: date
    count: int


class OpeningStat(BaseModel):
    name: str
    eco: str | None
    slug: str | None
    games: int
    score: float | None  # percent, from the account's side, when the side is known


class OnlineStat(BaseModel):
    category: str
    rating: int
    games: int
    win: int
    draw: int
    loss: int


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
    results: Results
    accuracy_history: list[AccuracyPoint]
    activity: list[ActivityDay]
    openings: list[OpeningStat]
    online: list[OnlineStat]
    # Games from linked accounts still being fetched or analysed; the profile says so instead of an empty chart.
    linked_syncing: bool = False
    analysing: int = 0


ACTIVITY_DAYS = 182
OPENING_GAMES = 80
CATEGORIES = ("bullet", "blitz", "rapid", "classical")


@lru_cache(maxsize=1)
def _identifier():
    from ..progames import make_identifier

    return make_identifier()


def _opening_of(pgn: str):
    try:
        game = chess.pgn.read_game(io.StringIO(pgn))
    except Exception:
        return None
    if game is None:
        return None
    board = game.board()
    san: list[str] = []
    for i, move in enumerate(game.mainline_moves()):
        if i >= 30:
            break
        san.append(board.san(move))
        board.push(move)
    return _identifier()(san) if san else None


def _points(result: str | None, side: str | None) -> float | None:
    if not side or result not in ("1-0", "0-1", "1/2-1/2"):
        return None
    if result == "1/2-1/2":
        return 0.5
    return 1.0 if (result == "1-0") == (side == "white") else 0.0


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
    schedule_sync(user)  # picks up new games from linked accounts, at most every half hour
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

    results = Results()
    acc_points: list[AccuracyPoint] = []
    by_opening: dict[str, dict] = {}
    for g in sorted(games, key=lambda g: g.created_at):
        side = my_side(user, g.white, g.black)
        pts = _points(g.result, side)
        if pts is not None:
            if pts == 1:
                results.win += 1
            elif pts == 0:
                results.loss += 1
            else:
                results.draw += 1
        if g.id in per_game_acc:
            acc_points.append(AccuracyPoint(at=g.created_at, accuracy=per_game_acc[g.id]))
    for g in games[:OPENING_GAMES]:
        o = _opening_of(g.pgn)
        if not o:
            continue
        # Group by family ("Sicilian Defense"), which reads better than the deepest variation
        family = o["name"].split(":")[0].strip()
        e = by_opening.setdefault(family, {"name": family, "eco": o["eco"], "slug": o["slug"], "games": 0, "pts": 0.0, "known": 0})
        e["games"] += 1
        pts = _points(g.result, my_side(user, g.white, g.black))
        if pts is not None:
            e["pts"] += pts
            e["known"] += 1
    openings = [
        OpeningStat(name=e["name"], eco=e["eco"], slug=e["slug"], games=e["games"], score=round(100 * e["pts"] / e["known"], 1) if e["known"] else None)
        for e in sorted(by_opening.values(), key=lambda e: (-e["games"], e["name"]))[:6]
    ]

    online_games = (
        await db.scalars(
            select(OnlineGame).where(OnlineGame.status == "finished", (OnlineGame.white_id == user.id) | (OnlineGame.black_id == user.id))
        )
    ).all()
    ratings = {r.category: r for r in (await db.scalars(select(PlayRating).where(PlayRating.user_id == user.id))).all()}
    per_cat = {c: Results() for c in CATEGORIES}
    for og in online_games:
        side = "white" if og.white_id == user.id else "black"
        pts = _points(og.result, side)
        r = per_cat.setdefault(og.category, Results())
        if pts == 1:
            r.win += 1
            results.win += 1
        elif pts == 0:
            r.loss += 1
            results.loss += 1
        elif pts == 0.5:
            r.draw += 1
            results.draw += 1
    online = [
        OnlineStat(category=c, rating=ratings[c].rating if c in ratings else 1500, games=ratings[c].games if c in ratings else 0, **per_cat[c].model_dump())
        for c in CATEGORIES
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
        results=results,
        accuracy_history=acc_points[-30:],
        activity=_activity(
            [g.created_at for g in games] + [a.created_at for a in attempts] + [og.finished_at for og in online_games if og.finished_at]
        ),
        openings=openings,
        online=online,
        linked_syncing=is_syncing(user.id),
        analysing=sum(1 for a in latest.values() if a.status in ("queued", "running")),
    )


def _activity(stamps: list[datetime]) -> list[ActivityDay]:
    """Things done per day (saved games, puzzles, online games) over the last ACTIVITY_DAYS, UTC."""
    since = datetime.now(UTC).date() - timedelta(days=ACTIVITY_DAYS - 1)
    days = Counter(t.astimezone(UTC).date() for t in stamps if t and t.astimezone(UTC).date() >= since)
    return [ActivityDay(day=d, count=n) for d, n in sorted(days.items())]
