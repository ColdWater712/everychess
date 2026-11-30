import random
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from pydantic import BaseModel
from sqlalchemy import exists, select

from ..deps import CurrentUser, Db, current_user_optional
from ..models import Puzzle, PuzzleAttempt, User

router = APIRouter(prefix="/api/puzzles", tags=["puzzles"])

K = 24
THEME_RE = r"^[A-Za-z0-9]{2,40}$"


class PuzzleOut(BaseModel):
    id: str
    fen: str
    moves: list[str]
    rating: int
    themes: list[str]
    opening: str | None
    game_url: str | None


class AttemptIn(BaseModel):
    solved: bool


class AttemptOut(BaseModel):
    rating_before: int
    rating_after: int
    counted: bool


def _out(p: Puzzle) -> PuzzleOut:
    return PuzzleOut(id=p.id, fen=p.fen, moves=p.moves.split(), rating=p.rating, themes=p.themes, opening=p.opening, game_url=p.game_url)


def new_rating(user: int, puzzle: int, solved: bool) -> int:
    expected = 1 / (1 + 10 ** ((puzzle - user) / 400))
    return max(400, min(3400, round(user + K * ((1 if solved else 0) - expected))))


@router.get("/next", response_model=PuzzleOut)
async def next_puzzle(
    db: Db,
    user: Annotated[User | None, Depends(current_user_optional)],
    rating: Annotated[int | None, Query(ge=400, le=3400)] = None,
    theme: Annotated[str | None, Query(pattern=THEME_RE)] = None,
    exclude: Annotated[str | None, Query(max_length=8)] = None,
):
    """A random puzzle near the given rating (default: the user's puzzle rating, or 1500)."""
    target = rating or (user.puzzle_rating if user else 1500)
    r = random.random()
    for width in (100, 250, 500, 1200):
        q = select(Puzzle).where(Puzzle.rating.between(target - width, target + width))
        if theme:
            q = q.where(Puzzle.themes.contains([theme]))
        if exclude:
            q = q.where(Puzzle.id != exclude)
        if user:
            q = q.where(~exists().where(PuzzleAttempt.user_id == user.id, PuzzleAttempt.puzzle_id == Puzzle.id))
        p = await db.scalar(q.where(Puzzle.rnd >= r).order_by(Puzzle.rnd).limit(1)) or await db.scalar(
            q.where(Puzzle.rnd < r).order_by(Puzzle.rnd.desc()).limit(1)
        )
        if p:
            return _out(p)
    raise HTTPException(status.HTTP_404_NOT_FOUND, "no-puzzle")


@router.get("/{puzzle_id}", response_model=PuzzleOut)
async def get_puzzle(puzzle_id: Annotated[str, Path(max_length=8)], db: Db):
    p = await db.get(Puzzle, puzzle_id)
    if not p:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "puzzle-not-found")
    return _out(p)


@router.post("/{puzzle_id}/attempt", response_model=AttemptOut)
async def attempt(puzzle_id: str, body: AttemptIn, user: CurrentUser, db: Db):
    """Only the first attempt at a puzzle changes the rating."""
    p = await db.get(Puzzle, puzzle_id)
    if not p:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "puzzle-not-found")
    before = user.puzzle_rating
    done = await db.scalar(select(exists().where(PuzzleAttempt.user_id == user.id, PuzzleAttempt.puzzle_id == p.id)))
    if done:
        return AttemptOut(rating_before=before, rating_after=before, counted=False)
    after = new_rating(before, p.rating, body.solved)
    user.puzzle_rating = after
    db.add(PuzzleAttempt(user_id=user.id, puzzle_id=p.id, solved=body.solved, rating_before=before, rating_after=after))
    await db.commit()
    return AttemptOut(rating_before=before, rating_after=after, counted=True)
