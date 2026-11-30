from pathlib import Path

import chess
import chess.pgn
import pytest

from app.progames import import_games, is_professional, position_key

aio = pytest.mark.asyncio(loop_scope="session")
PGN = str(Path(__file__).parent / "fixtures" / "pro.pgn")


def headers(**kw):
    h = chess.pgn.Headers()
    h.update({"Result": "1-0", "Event": "Open", "Site": "Prague CZE", "WhiteElo": "2500", "BlackElo": "2450", **kw})
    return h


def test_professional_filter():
    assert is_professional(headers(), 2300)
    assert not is_professional(headers(Site="chess.com INT"), 2300)
    assert not is_professional(headers(Event="Titled Tuesday"), 2300)
    assert not is_professional(headers(BlackElo="2100"), 2300)
    assert not is_professional(headers(Result="*"), 2300)
    assert is_professional(headers(Event="Sharjah Masters Int. Open", Site="Sharjah UAE"), 2300)
    assert is_professional(headers(WhiteElo="", BlackElo="", WhiteTitle="GM", BlackTitle="IM"), 2300)




@aio
async def test_import_and_explorer(client):
    await import_games([PGN], min_elo=2300, max_ply=30)
    await import_games([PGN], min_elo=2300, max_ply=30)  # a second import adds nothing

    r = await client.get("/api/pro-games", params={"player": "beta"})
    games = r.json()["games"]
    assert len(games) == 2 and {g["result"] for g in games} == {"1-0", "1/2-1/2"}
    najdorf = next(g for g in games if g["white"] == "Alpha, Ann")
    assert najdorf["opening_slug"].startswith("b90-sicilian-defense-najdorf-variation-english-attack")

    ex = (await client.get("/api/explorer", params={"fen": chess.STARTING_FEN})).json()
    assert ex["white"] == 1 and ex["draws"] == 1 and ex["black"] == 0
    assert [m["san"] for m in ex["moves"]] == ["e4", "d4"] or [m["san"] for m in ex["moves"]] == ["d4", "e4"]

    detail = (await client.get(f"/api/pro-games/{najdorf['id']}")).json()
    assert '[White "Alpha, Ann"]' in detail["pgn"] and "6. Be3 e5" in detail["pgn"]
    assert (await client.get("/api/explorer", params={"fen": "not a fen"})).status_code == 422


def test_position_key_is_signed_64_bit():
    k = position_key(chess.Board())
    assert -(1 << 63) <= k < (1 << 63)
