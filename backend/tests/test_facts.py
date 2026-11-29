import chess

from app.facts import Eval, allowed_tokens, back_rank_mate, build_facts, fork_after, pins_against


def ids(facts):
    return [m["id"] for m in facts["motifs"]]


def test_knight_fork_on_king_and_rook():
    b = chess.Board("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1")
    m = chess.Move.from_uci("b5c7")
    b.push(m)
    targets = fork_after(b, m)
    assert targets and any("king" in t for t in targets) and any("rook" in t for t in targets)


def test_pin_to_king():
    b = chess.Board("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1")
    b.push(chess.Move.from_uci("f1b5"))
    assert pins_against(b, chess.BLACK) == ["knight on c6"]


def test_back_rank_mate():
    b = chess.Board("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1")
    m = chess.Move.from_uci("a1a8")
    b.push(m)
    assert back_rank_mate(b, m)


def test_hanging_queen():
    b = chess.Board("4k3/8/3p4/8/8/6Q1/8/4K3 w - - 0 1")
    f = build_facts(b, chess.Move.from_uci("g3e5"), Eval("cp", 900, "g3g8", ["g3g8"]), Eval("cp", 0, "d6e5", ["d6e5"]), "blunder", 60.0)
    assert "hangs_piece" in ids(f)
    hang = next(m for m in f["motifs"] if m["id"] == "hangs_piece")
    assert hang["targets"] == ["queen on e5"]
    # The reply captures the queen: material swings against the mover
    change = next(m for m in f["motifs"] if m["id"] == "material_change" and m["line"] == "reply")
    assert change["points"] == -9


def test_scholars_mate_blunder():
    b = chess.Board()
    for san in ["e4", "e5", "Qh5", "Nc6", "Bc4"]:
        b.push_san(san)
    f = build_facts(
        b,
        b.parse_san("Nf6"),
        Eval("cp", 30, "d8e7", ["d8e7", "g1f3"]),
        Eval("mate", 1, "h5f7", ["h5f7"]),
        "blunder",
        48.0,
    )
    assert f["move"]["san"] == "Nf6" and f["side_to_move"] == "black"
    assert "allows_mate" in ids(f) and "checkmate" in ids(f)
    assert f["best_move"] == "Qe7" and f["reply_line"] == ["Qxf7#"]
    moves, squares = allowed_tokens(b, f)
    assert {"Nf6", "Qe7", "Qxf7"} <= moves
    assert "f7" in squares and "h5" in squares


def test_played_move_motifs():
    pin = build_facts(chess.Board("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1"), chess.Move.from_uci("f1b5"), Eval("cp", 300), Eval("cp", 300), "best", 0)
    assert "pin" in ids(pin)
    disc = build_facts(chess.Board("4k3/8/8/8/8/8/4N3/4R1K1 w - - 0 1"), chess.Move.from_uci("e2d4"), Eval("cp", 500), Eval("cp", 500), "best", 0)
    assert "discovered_check" in ids(disc)
    mate = build_facts(chess.Board("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1"), chess.Move.from_uci("a1a8"), Eval("mate", 1, "a1a8", ["a1a8"]), Eval("cp", 10000), "best", 0)
    assert "back_rank_mate" in ids(mate)
    fork = build_facts(chess.Board("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1"), chess.Move.from_uci("b5c7"), Eval("cp", 400), Eval("cp", 400), "best", 0)
    assert "fork" in ids(fork)
