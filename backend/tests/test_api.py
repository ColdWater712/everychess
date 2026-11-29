import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app

from .conftest import HEADERS

pytestmark = pytest.mark.asyncio(loop_scope="session")

SCHOLAR = '[White "A"]\n[Black "B"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'


async def test_register_sets_cookie_and_me(client, user):
    assert "ec_session" in client.cookies
    r = await client.get("/api/auth/me")
    assert r.status_code == 200
    assert r.json()["email"] == user["email"]
    assert "password_hash" not in r.json()


async def test_duplicate_email_is_rejected(client, user):
    r = await client.post(
        "/api/auth/register", json={"email": user["email"].upper(), "password": "another pass 2", "display_name": "X"}
    )
    assert r.status_code == 409
    assert r.json()["detail"] == "email-taken"


async def test_short_password_is_rejected(client):
    r = await client.post("/api/auth/register", json={"email": "short@example.com", "password": "abc", "display_name": "S"})
    assert r.status_code == 422


async def test_login_logout(client, user):
    await client.post("/api/auth/logout")
    assert (await client.get("/api/auth/me")).status_code == 401
    bad = await client.post("/api/auth/login", json={"email": user["email"], "password": "wrong password"})
    assert bad.status_code == 401
    ok = await client.post("/api/auth/login", json={"email": user["email"], "password": user["password"]})
    assert ok.status_code == 200
    assert (await client.get("/api/auth/me")).status_code == 200


async def test_login_rate_limit(client, user):
    codes = [
        (await client.post("/api/auth/login", json={"email": user["email"], "password": "nope nope"})).status_code
        for _ in range(11)
    ]
    assert codes[-1] == 429


async def test_profile_update(client, user):
    r = await client.patch("/api/auth/me", json={"level": "master", "lang": "en", "lichess_username": "  someone "})
    assert r.status_code == 200
    body = r.json()
    assert (body["level"], body["lang"], body["lichess_username"]) == ("master", "en", "someone")


async def test_write_without_json_or_header_is_blocked(user):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as raw:
        form = await raw.post("/api/auth/login", data={"email": "a@b.c", "password": "x"})
        assert form.status_code == 415
        bare = await raw.post("/api/auth/logout")
        assert bare.status_code == 403


async def test_game_lifecycle(client, user):
    r = await client.post("/api/games", json={"pgn": SCHOLAR, "source": "pgn"})
    assert r.status_code == 201, r.text
    game = r.json()
    assert (game["white"], game["black"], game["result"], game["ply_count"]) == ("A", "B", "1-0", 7)
    assert game["title"] == "A - B"

    listed = (await client.get("/api/games")).json()
    assert [g["id"] for g in listed] == [game["id"]]

    upd = await client.patch(f"/api/games/{game['id']}", json={"title": "Scholar's mate"})
    assert upd.json()["title"] == "Scholar's mate"

    assert (await client.delete(f"/api/games/{game['id']}")).status_code == 204
    assert (await client.get(f"/api/games/{game['id']}")).status_code == 404


async def test_illegal_pgn_is_rejected(client, user):
    r = await client.post("/api/games", json={"pgn": "1. e4 e5 2. Ke3 Ke6 3. Qxh8"})
    assert r.status_code == 422


async def test_games_are_private(client, user):
    game = (await client.post("/api/games", json={"pgn": SCHOLAR})).json()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=HEADERS) as other:
        reg = await other.post(
            "/api/auth/register", json={"email": "other@example.com", "password": "other pass 3", "display_name": "O"}
        )
        assert reg.status_code == 201
        assert (await other.get(f"/api/games/{game['id']}")).status_code == 404
        assert (await other.delete(f"/api/games/{game['id']}")).status_code == 404
        assert (await other.post(f"/api/games/{game['id']}/analyses", json={})).status_code == 404


async def test_analysis_queue_dedup_and_quota(client, user):
    g1 = (await client.post("/api/games", json={"pgn": SCHOLAR})).json()
    g2 = (await client.post("/api/games", json={"pgn": SCHOLAR})).json()
    g3 = (await client.post("/api/games", json={"pgn": SCHOLAR})).json()

    a1 = await client.post(f"/api/games/{g1['id']}/analyses", json={"depth": 10})
    assert a1.status_code == 202
    assert a1.json()["status"] == "queued" and a1.json()["depth"] == 10 and a1.json()["total"] == 7

    again = await client.post(f"/api/games/{g1['id']}/analyses", json={})
    assert again.json()["id"] == a1.json()["id"]  # an active job is reused

    assert (await client.post(f"/api/games/{g2['id']}/analyses", json={})).status_code == 202
    over = await client.post(f"/api/games/{g3['id']}/analyses", json={})
    assert over.status_code == 429  # quota is 2 per day in tests

    got = await client.get(f"/api/analyses/{a1.json()['id']}")
    assert got.status_code == 200 and got.json()["evals"] == []

    listed = {g["id"]: g for g in (await client.get("/api/games")).json()}
    assert listed[g1["id"]]["latest_analysis"]["status"] == "queued"


async def test_delete_account_removes_games(client, user):
    await client.post("/api/games", json={"pgn": SCHOLAR})
    assert (await client.delete("/api/auth/me")).status_code == 204
    assert (await client.get("/api/auth/me")).status_code == 401
    again = await client.post("/api/auth/login", json={"email": user["email"], "password": user["password"]})
    assert again.status_code == 401


async def _done_analysis(client):
    """Saves the scholar's mate game and writes a finished analysis straight into the database."""
    import chess

    from app.db import SessionLocal
    from app.models import Analysis, MoveEval

    game = (await client.post("/api/games", json={"pgn": SCHOLAR})).json()
    me = (await client.get("/api/auth/me")).json()
    evals = [
        ("cp", 30, "e2e4", ["e2e4"]),
        ("cp", 30, "e7e5", ["e7e5"]),
        ("cp", 30, "g1f3", ["g1f3"]),
        ("cp", -20, "b8c6", ["b8c6"]),
        ("cp", -20, "f1c4", ["f1c4"]),
        ("cp", -30, "d8e7", ["d8e7", "g1f3"]),
        ("mate", 1, "h5f7", ["h5f7"]),
        ("cp", 10000, None, []),
    ]
    moves = ["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6", "h5f7"]
    board = chess.Board()
    async with SessionLocal() as db:
        job = Analysis(game_id=game["id"], user_id=me["id"], status="done", depth=16, total=7, progress=7, engine_version="Stockfish 17.1")
        db.add(job)
        await db.flush()
        for ply, (t, v, best, pv) in enumerate(evals):
            if ply:
                board.push_uci(moves[ply - 1])
            cls = "blunder" if ply == 6 else ("best" if ply else None)
            db.add(MoveEval(analysis_id=job.id, ply=ply, fen=board.fen(), move_uci=moves[ply - 1] if ply else None, score_type=t,
                            score_value=v, best_uci=best, pv=pv, depth=16, classification=cls, loss=48.0 if ply == 6 else 0.0,
                            accuracy=10.0, facts={}))
        await db.commit()
        return str(job.id)


async def test_explanation_template_cache_and_feedback(client, user):
    analysis_id = await _done_analysis(client)
    r = await client.post("/api/explanations", json={"analysis_id": analysis_id, "ply": 6, "lang": "en"})
    assert r.status_code == 200, r.text
    e = r.json()
    assert e["source"] == "template" and e["better_move"] == "Qe7" and not e["cached"]
    again = (await client.post("/api/explanations", json={"analysis_id": analysis_id, "ply": 6, "lang": "en"})).json()
    assert again["cached"] and again["key"] == e["key"]
    other_lang = (await client.post("/api/explanations", json={"analysis_id": analysis_id, "ply": 6, "lang": "id"})).json()
    assert other_lang["key"] != e["key"]
    fb = await client.post(f"/api/explanations/{e['key']}/feedback", json={"value": -1, "note": "unclear"})
    assert fb.status_code == 204
    assert (await client.post(f"/api/explanations/{e['key']}/feedback", json={"value": 1})).status_code == 204


async def test_explanation_requires_own_finished_analysis(client, user):
    analysis_id = await _done_analysis(client)
    assert (await client.post("/api/explanations", json={"analysis_id": analysis_id, "ply": 99})).status_code == 404
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=HEADERS) as other:
        await other.post("/api/auth/register", json={"email": "intruder@example.com", "password": "intruder pass", "display_name": "I"})
        assert (await other.post("/api/explanations", json={"analysis_id": analysis_id, "ply": 6})).status_code == 404
