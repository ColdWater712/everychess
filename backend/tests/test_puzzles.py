import pytest
import pytest_asyncio
from sqlalchemy.dialects.postgresql import insert

from app.db import SessionLocal
from app.models import Puzzle
from app.puzzles import keep, sample
from app.routers.puzzles import new_rating

aio = pytest.mark.asyncio(loop_scope="session")

ROWS = [
    {"id": "tA1", "fen": "r6k/pp2r2p/4Rp1Q/3p4/8/1N1P2R1/PqP2bPP/7K b - - 0 24", "moves": "f2g3 e6e7 b2b1 b3c1 b1c1 h6c1",
     "rating": 1500, "rating_deviation": 75, "popularity": 95, "plays": 900, "themes": ["crushing", "fork", "middlegame"],
     "opening": None, "game_url": None, "rnd": 0.2},
    {"id": "tA2", "fen": "5rk1/1p3ppp/pq3b2/8/8/1P1Q1N2/1P3PPP/3R2K1 w - - 2 27", "moves": "d3d6 f8d8 d6d8 f6d8",
     "rating": 1550, "rating_deviation": 75, "popularity": 90, "plays": 800, "themes": ["advantage", "endgame", "short"],
     "opening": None, "game_url": None, "rnd": 0.7},
]


@pytest_asyncio.fixture(scope="module", loop_scope="session")
async def puzzles():
    async with SessionLocal() as db:
        await db.execute(insert(Puzzle).values(ROWS).on_conflict_do_nothing(index_elements=["id"]))
        await db.commit()


def test_rating_moves_toward_result():
    assert new_rating(1500, 1500, True) == 1512
    assert new_rating(1500, 1500, False) == 1488
    assert new_rating(1500, 2300, True) > 1520


def test_sample_keeps_good_puzzles_per_band():
    src = [
        {"Rating": str(1000 + i % 300), "Popularity": "90", "NbPlays": "500", "RatingDeviation": "75"} for i in range(1000)
    ] + [{"Rating": "1200", "Popularity": "10", "NbPlays": "50", "RatingDeviation": "300"}]
    picked, total = sample(iter(src), per_band=50)
    assert total == 1001 and len(picked) == 150
    assert not keep(src[-1])


@aio
async def test_next_puzzle_by_rating_and_theme(client, puzzles):
    r = await client.get("/api/puzzles/next", params={"rating": 1500, "theme": "fork"})
    assert r.status_code == 200 and r.json()["id"] == "tA1"
    assert r.json()["moves"][0] == "f2g3"
    assert (await client.get("/api/puzzles/next", params={"theme": "nope<script>"})).status_code == 422


@aio
async def test_attempt_counts_once(client, user, puzzles):
    r = await client.post("/api/puzzles/tA2/attempt", json={"solved": True})
    assert r.status_code == 200
    body = r.json()
    assert body["counted"] and body["rating_after"] > body["rating_before"]
    again = (await client.post("/api/puzzles/tA2/attempt", json={"solved": False})).json()
    assert not again["counted"] and again["rating_after"] == body["rating_after"]
    me = (await client.get("/api/auth/me")).json()
    assert me["puzzle_rating"] == body["rating_after"]
    # A solved puzzle is not served again to the same user
    nxt = await client.get("/api/puzzles/next", params={"rating": 1550})
    assert nxt.json()["id"] != "tA2"
