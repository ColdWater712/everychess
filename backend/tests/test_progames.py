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


@aio
async def test_novelty_and_boards(client, tmp_path):
    # The position after 5...a6 must be well known (MIN_KNOWN_GAMES) before 6. Bg5 counts as a novelty
    tags = '[Event "Known {i}"]\n[Site "Prague CZE"]\n[Date "2024.01.0{i}"]\n[Round "1"]\n[White "Known{i}"]\n[Black "Other{i}"]\n'
    tags += '[Result "1/2-1/2"]\n[WhiteElo "2600"]\n[BlackElo "2600"]\n\n'
    moves = "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5 1/2-1/2\n\n"
    known = "".join(tags.format(i=i) + moves for i in range(1, 6))
    path = tmp_path / "known.pgn"
    path.write_text(known, encoding="utf8")
    await import_games([str(path)], min_elo=2300, max_ply=30)
    await import_games([str(Path(__file__).parent / "fixtures" / "novelty.pgn")], min_elo=2300, max_ply=30)
    r = (await client.get("/api/pro-games", params={"sort": "novelty", "boards": "true"})).json()
    g = next(x for x in r["games"] if x["white"] == "Gamma, Gil")
    assert g["novelty_ply"] == 11 and g["novelty_san"] == "Bg5"
    assert g["novelty_fen"].startswith("rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w")
    recent = (await client.get("/api/pro-games", params={"sort": "recent"})).json()["games"]
    assert recent[0]["date"] >= recent[-1]["date"]


@aio
async def test_famous_games(client):
    games = (await client.get("/api/pro-games/famous", params={"lang": "en"})).json()
    opera = next(g for g in games if g["slug"] == "opera-game")
    assert opera["name"] == "The Opera Game" and "17. Rd8#" in opera["pgn"]


def test_fast_games_are_skipped():
    assert not is_professional(headers(Event="World Blitz Championship"), 2300)
    assert not is_professional(headers(Event="Champions Armageddon"), 2300)
    assert not is_professional(headers(TimeControl="3 minutes + 2 seconds bullet"), 2300)
    assert is_professional(headers(Event="Grand Swiss", TimeControl="100 minutes + 30 seconds per move"), 2300)


def test_recent_months_are_complete_and_oldest_first():
    from datetime import date

    from app.progames import recent_months

    assert recent_months(3, date(2026, 12, 3)) == ["2026-09", "2026-10", "2026-11"]
    assert recent_months(2, date(2027, 1, 31)) == ["2026-11", "2026-12"]
    assert recent_months(0, date(2027, 1, 31)) == []


def test_pgn_marks_the_novelty_and_ends_with_the_result():
    from app.models import ProGame
    from app.routers.progames import to_pgn

    g = ProGame(event="E", site="S", date="2026.10.31", round="1", white="A", black="B", result="0-1", moves="e4 e5 Nf3 Nc6", novelty_ply=3)
    pgn = to_pgn(g)
    assert '[Novelty "3"]' in pgn
    assert pgn.rstrip().endswith("1. e4 e5 2. Nf3 $146 Nc6 0-1")
