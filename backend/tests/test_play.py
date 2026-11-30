import itertools
import uuid
from datetime import timedelta

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, update

from app.db import SessionLocal
from app.main import app
from app.models import OnlineGame, PlayRating, Seek
from app.play import category, compatible, now, rating_changes, timeout_result

aio = pytest.mark.asyncio(loop_scope="session")
HEADERS = {"x-requested-with": "everychess"}
_n = itertools.count(1)


@pytest_asyncio.fixture(loop_scope="session")
async def pair():
    """Two signed-in players with their own cookies, and a clean lobby."""
    async with SessionLocal() as db:
        await db.execute(delete(Seek))
        await db.execute(update(OnlineGame).values(status="finished"))
        await db.commit()
    clients = []
    for _ in range(2):
        c = AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=HEADERS)
        i = next(_n)
        r = await c.post("/api/auth/register", json={"email": f"online{i}-{uuid.uuid4().hex[:6]}@example.com", "password": "correct horse 1", "display_name": f"Online {i}"})
        assert r.status_code == 201, r.text
        c.user_id = r.json()["id"]
        clients.append(c)
    yield clients
    for c in clients:
        await c.aclose()


async def start_game(a, b, base=3, inc=2):
    ra = (await a.post("/api/play/seek", json={"base_minutes": base, "increment": inc, "rating_range": 200})).json()
    assert ra["status"] == "waiting"
    rb = (await b.post("/api/play/seek", json={"base_minutes": base, "increment": inc, "rating_range": 200})).json()
    assert rb["status"] == "matched"
    wa = (await a.get(f"/api/play/seek/{ra['seek_id']}")).json()
    assert wa["status"] == "matched" and wa["game_id"] == rb["game_id"]
    g = (await a.get(f"/api/play/games/{rb['game_id']}")).json()
    white, black = (a, b) if g["white"]["id"] == a.user_id else (b, a)
    return g, white, black


async def play(client, game, uci):
    r = await client.post(f"/api/play/games/{game['id']}/move", json={"uci": uci, "version": game["version"]})
    assert r.status_code == 200, r.text
    return r.json()


def test_rules():
    assert category(60, 0) == "bullet" and category(180, 2) == "blitz" and category(600, 5) == "rapid" and category(1800, 0) == "classical"
    assert compatible(1500, 200, 1650, None) and not compatible(1500, 100, 1650, 400)
    assert rating_changes(1500, 1500, "1-0") == (16, -16)


def test_timeout_result():
    g = OnlineGame(moves="e2e4 e7e5")
    assert timeout_result(g, "white") == ("0-1", "timeout")
    # A side left with a bare king cannot win on time
    bare = OnlineGame(moves="")
    import chess

    assert chess.Board("4k3/8/8/8/8/8/8/4K2Q w - - 0 1").has_insufficient_material(chess.BLACK)
    assert timeout_result(bare, "black") == ("1-0", "timeout")


@aio
async def test_match_play_and_checkmate(pair):
    a, b = pair
    g, white, black = await start_game(a, b)
    assert g["category"] == "blitz" and g["clocks"] == {"white": 180000, "black": 180000} and not g["running"]

    bad = await black.post(f"/api/play/games/{g['id']}/move", json={"uci": "e7e5", "version": g["version"]})
    assert bad.status_code == 409 and bad.json()["detail"] == "not-your-turn"
    illegal = await white.post(f"/api/play/games/{g['id']}/move", json={"uci": "e2e5", "version": g["version"]})
    assert illegal.status_code == 422

    g = await play(white, g, "f2f3")
    stale = await black.post(f"/api/play/games/{g['id']}/move", json={"uci": "e7e5", "version": g["version"] - 1})
    assert stale.status_code == 409
    g = await play(black, g, "e7e5")
    assert g["running"]
    g = await play(white, g, "g2g4")
    g = await play(black, g, "d8h4")
    assert g["status"] == "finished" and g["result"] == "0-1" and g["reason"] == "checkmate"
    assert g["black"]["delta"] > 0 > g["white"]["delta"]
    ratings = (await black.get("/api/play/options")).json()["ratings"]
    assert ratings["blitz"] == 1500 + g["black"]["delta"]


@aio
async def test_rating_range_keeps_players_apart(pair):
    a, b = pair
    async with SessionLocal() as db:
        db.add(PlayRating(user_id=uuid.UUID(b.user_id), category="blitz", rating=1900, games=10))
        await db.commit()
    ra = (await a.post("/api/play/seek", json={"base_minutes": 5, "increment": 0, "rating_range": 100})).json()
    rb = (await b.post("/api/play/seek", json={"base_minutes": 5, "increment": 0, "rating_range": None})).json()
    assert ra["status"] == "waiting" and rb["status"] == "waiting"
    assert (await a.delete(f"/api/play/seek/{ra['seek_id']}")).status_code == 204


@aio
async def test_abort_draw_and_resign(pair):
    a, b = pair
    g, white, black = await start_game(a, b, 10, 5)
    g = (await white.post(f"/api/play/games/{g['id']}/abort")).json()
    assert g["status"] == "aborted" and g["white"]["delta"] is None

    g, white, black = await start_game(a, b, 10, 5)
    g = await play(white, g, "e2e4")
    g = await play(black, g, "e7e5")
    assert (await white.post(f"/api/play/games/{g['id']}/abort")).status_code == 409
    g = (await white.post(f"/api/play/games/{g['id']}/draw", json={"action": "offer"})).json()
    assert g["draw_offer"] == "white"
    g = (await black.post(f"/api/play/games/{g['id']}/draw", json={"action": "accept"})).json()
    assert g["result"] == "1/2-1/2" and g["reason"] == "agreement"

    g, white, black = await start_game(a, b, 10, 5)
    g = await play(white, g, "d2d4")
    g = await play(black, g, "d7d5")
    g = (await black.post(f"/api/play/games/{g['id']}/resign")).json()
    assert g["result"] == "1-0" and g["reason"] == "resign"


@aio
async def test_flag_falls_on_the_server(pair):
    a, b = pair
    g, white, black = await start_game(a, b, 1, 0)
    g = await play(white, g, "e2e4")
    g = await play(black, g, "c7c5")
    async with SessionLocal() as db:
        await db.execute(update(OnlineGame).where(OnlineGame.id == uuid.UUID(g["id"])).values(turn_started_at=now() - timedelta(seconds=61)))
        await db.commit()
    g = (await black.get(f"/api/play/games/{g['id']}")).json()
    assert g["status"] == "finished" and g["reason"] == "timeout" and g["result"] == "0-1"
    assert g["clocks"]["white"] == 0
