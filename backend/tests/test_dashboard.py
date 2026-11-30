import pytest

from app.models import User
from app.routers.dashboard import my_side

aio = pytest.mark.asyncio(loop_scope="session")


def test_side_from_linked_names():
    u = User(display_name="Budi", lichess_username="budi64", chesscom_username=None)
    assert my_side(u, "budi64", "Magnus") == "white"
    assert my_side(u, "Anna", "BUDI") == "black"
    assert my_side(u, "Anna", "Bob") is None


@aio
async def test_dashboard_needs_sign_in(client):
    client.cookies.clear()
    assert (await client.get("/api/me/dashboard")).status_code == 401


@aio
async def test_dashboard_counts_saved_games(client, user):
    pgn = '[White "Player X"]\n[Black "Someone"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0\n'
    assert (await client.post("/api/games", json={"pgn": pgn, "source": "manual"})).status_code == 201
    d = (await client.get("/api/me/dashboard")).json()
    assert d["games"] == 1 and d["recent_games"][0]["result"] == "1-0"
    assert d["puzzles"]["rating"] == 1500 and d["explanation_quota"] > 0
    assert set(d["moves"]["counts"]) == {"best", "excellent", "good", "inaccuracy", "mistake", "blunder"}
