import base64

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


@aio
async def test_dashboard_charts(client, user):
    name = user["display_name"]
    for res, opp_white in (("1-0", False), ("0-1", False), ("1/2-1/2", True)):
        white, black = ("Someone", name) if opp_white else (name, "Someone")
        pgn = f'[White "{white}"]\n[Black "{black}"]\n[Result "{res}"]\n\n1. e4 c5 2. Nf3 d6 {res}\n'
        assert (await client.post("/api/games", json={"pgn": pgn, "source": "manual"})).status_code == 201
    d = (await client.get("/api/me/dashboard")).json()
    assert d["results"] == {"win": 1, "draw": 1, "loss": 1}
    assert d["openings"][0]["name"] == "Sicilian Defense" and d["openings"][0]["games"] == 3
    assert d["openings"][0]["score"] == 50.0
    assert sum(a["count"] for a in d["activity"]) == 3
    assert [o["category"] for o in d["online"]] == ["bullet", "blitz", "rapid", "classical"]


PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


@aio
async def test_avatar_upload_serve_and_remove(client, user):
    assert (await client.get("/api/auth/me")).json()["avatar_url"] is None
    def b64(b: bytes) -> dict:
        return {"data": base64.b64encode(b).decode()}

    assert (await client.put("/api/auth/me/avatar", json=b64(b"<svg onload=alert(1)>"))).status_code == 415
    assert (await client.put("/api/auth/me/avatar", json={"data": "not base64!"})).status_code == 415
    assert (await client.put("/api/auth/me/avatar", json=b64(PNG + b"\x00" * 400_000))).status_code == 422
    r = await client.put("/api/auth/me/avatar", json=b64(PNG))
    assert r.status_code == 200
    url = r.json()["avatar_url"]
    assert url.startswith(f"/api/users/{user['id']}/avatar?v=")
    img = await client.get(url)
    assert img.status_code == 200 and img.content == PNG
    assert img.headers["content-type"] == "image/png" and img.headers["x-content-type-options"] == "nosniff"
    assert (await client.delete("/api/auth/me/avatar")).json()["avatar_url"] is None
    assert (await client.get(url)).status_code == 404
