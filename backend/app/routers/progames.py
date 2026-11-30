from typing import Annotated

import chess
from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import func, or_, select

from ..deps import Db
from ..models import ExplorerMove, ProGame
from ..progames import position_key

router = APIRouter(tags=["games-db"])


class ExplorerMoveOut(BaseModel):
    uci: str
    san: str
    white: int
    draws: int
    black: int


class ExplorerOut(BaseModel):
    white: int
    draws: int
    black: int
    moves: list[ExplorerMoveOut]


class ProGameOut(BaseModel):
    id: int
    white: str
    black: str
    white_elo: int | None
    black_elo: int | None
    white_title: str | None
    black_title: str | None
    event: str
    date: str
    result: str
    eco: str | None
    opening_slug: str | None
    ply_count: int


class ProGameList(BaseModel):
    games: list[ProGameOut]
    has_more: bool


class ProGameDetail(ProGameOut):
    site: str
    round: str
    pgn: str


@router.get("/api/explorer", response_model=ExplorerOut)
async def explorer(db: Db, fen: Annotated[str, Query(max_length=100)]):
    """Moves played from this position in the professional games, most played first."""
    try:
        board = chess.Board(fen)
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "bad-fen")
    rows = (await db.scalars(select(ExplorerMove).where(ExplorerMove.key == position_key(board)))).all()
    moves = []
    for r in sorted(rows, key=lambda r: -(r.white + r.draws + r.black)):
        try:
            san = board.san(chess.Move.from_uci(r.move))
        except (ValueError, AssertionError):
            continue  # a hash collision with another position
        moves.append(ExplorerMoveOut(uci=r.move, san=san, white=r.white, draws=r.draws, black=r.black))
    return ExplorerOut(
        white=sum(m.white for m in moves), draws=sum(m.draws for m in moves), black=sum(m.black for m in moves), moves=moves
    )


def _out(g: ProGame) -> ProGameOut:
    return ProGameOut.model_validate(g, from_attributes=True)


@router.get("/api/pro-games", response_model=ProGameList)
async def list_games(
    db: Db,
    opening: Annotated[str | None, Query(max_length=120)] = None,
    player: Annotated[str | None, Query(min_length=2, max_length=80)] = None,
    event: Annotated[str | None, Query(min_length=2, max_length=120)] = None,
    year_from: Annotated[int | None, Query(ge=1400, le=2100)] = None,
    year_to: Annotated[int | None, Query(ge=1400, le=2100)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=10000)] = 0,
):
    """Strongest games first (by the lower of the two ratings), then newest."""
    q = select(ProGame)
    if opening:
        q = q.where(ProGame.opening_slug == opening)
    if player:
        like = f"%{player.lower().replace('%', '').replace('_', '')}%"
        q = q.where(or_(func.lower(ProGame.white).like(like), func.lower(ProGame.black).like(like)))
    if event:
        q = q.where(func.lower(ProGame.event).like(f"%{event.lower().replace('%', '').replace('_', '')}%"))
    if year_from:
        q = q.where(ProGame.year >= year_from)
    if year_to:
        q = q.where(ProGame.year <= year_to)
    strength = func.least(func.coalesce(ProGame.white_elo, 0), func.coalesce(ProGame.black_elo, 0))
    rows = (await db.scalars(q.order_by(strength.desc(), ProGame.date.desc(), ProGame.id).offset(offset).limit(limit + 1))).all()
    return ProGameList(games=[_out(g) for g in rows[:limit]], has_more=len(rows) > limit)


@router.get("/api/pro-games/{game_id}", response_model=ProGameDetail)
async def get_game(game_id: int, db: Db):
    g = await db.get(ProGame, game_id)
    if not g:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "game-not-found")
    return ProGameDetail(**_out(g).model_dump(), site=g.site, round=g.round, pgn=to_pgn(g))


def to_pgn(g: ProGame) -> str:
    def tag(k: str, v) -> str:
        return f'[{k} "{str(v).replace(chr(92), "").replace(chr(34), "")}"]'

    tags = [tag("Event", g.event), tag("Site", g.site), tag("Date", g.date), tag("Round", g.round), tag("White", g.white), tag("Black", g.black), tag("Result", g.result)]
    for k, v in (("WhiteElo", g.white_elo), ("BlackElo", g.black_elo), ("WhiteTitle", g.white_title), ("BlackTitle", g.black_title), ("ECO", g.eco)):
        if v:
            tags.append(tag(k, v))
    san = g.moves.split()
    body = " ".join(f"{i // 2 + 1}. {m}" if i % 2 == 0 else m for i, m in enumerate(san))
    return "\n".join(tags) + f"\n\n{body} {g.result}\n"
