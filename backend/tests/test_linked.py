import pytest
from sqlalchemy import select

from app import linked
from app.db import SessionLocal
from app.models import Analysis, User, UserGame

aio = pytest.mark.asyncio(loop_scope="session")


def pgn(n: int, white: str, black: str, result: str = "1-0") -> str:
    return (
        f'[Event "Rated blitz game"]\n[Site "https://lichess.org/game{n:04d}"]\n'
        f'[White "{white}"]\n[Black "{black}"]\n[Result "{result}"]\n\n1. e4 e5 2. Nf3 Nc6 {result}\n'
    )


@aio
async def test_linked_games_are_imported_once_and_queued_for_analysis(client, user, monkeypatch):
    calls = []

    async def fake(site, name, n):
        calls.append((site, name))
        return [pgn(1, name, "Rival"), pgn(2, "Rival", name, "0-1")]

    monkeypatch.setattr(linked, "fetch_pgns", fake)
    async with SessionLocal() as db:
        u = await db.get(User, user["id"])
        u.lichess_username = "budi64"
        await db.commit()
        assert await linked.sync_user(db, u, fake) == 2
        # A second run finds nothing new and does not queue the same games twice
        assert await linked.sync_user(db, u, fake) == 0
        games = (await db.scalars(select(UserGame).where(UserGame.user_id == u.id))).all()
        jobs = (await db.scalars(select(Analysis).where(Analysis.user_id == u.id))).all()
    assert calls == [("lichess", "budi64"), ("lichess", "budi64")]
    assert len(games) == 2 and {g.source for g in games} == {"lichess"}
    assert len(jobs) == 2 and all(j.auto and j.status == "queued" for j in jobs)

    # Automatic analyses do not use the player's own daily quota (2 in tests)
    for g in games:
        r = await client.post(f"/api/games/{g.id}/analyses", json={})
        assert r.status_code == 202
    d = (await client.get("/api/me/dashboard")).json()
    assert d["analysing"] == 2


def test_game_url_reads_lichess_site_and_chesscom_link():
    assert linked.game_url(pgn(7, "a", "b")) == "https://lichess.org/game0007"
    assert linked.game_url('[Site "Chess.com"]\n[Link "https://www.chess.com/game/live/123"]\n') == "https://www.chess.com/game/live/123"
    assert linked.game_url('[Site "?"]\n') is None
