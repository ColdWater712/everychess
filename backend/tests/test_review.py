from app.pgn import PgnError, parse_game, summary
from app.review import Score, classify, move_accuracy, review_move, white_win_percent


def test_win_percent_is_symmetric():
    assert white_win_percent(Score("cp", 0)) == 50
    assert round(white_win_percent(Score("cp", 300)) + white_win_percent(Score("cp", -300)), 6) == 100
    assert white_win_percent(Score("mate", 3)) == 100
    assert white_win_percent(Score("mate", -1)) == 0


def test_classification_thresholds():
    assert classify(30, True) == "best"
    assert [classify(x, False) for x in (1, 3, 7, 15, 25)] == ["excellent", "good", "inaccuracy", "mistake", "blunder"]


def test_accuracy_bounds():
    assert round(move_accuracy(0)) == 100
    assert 0 <= move_accuracy(80) < 5


def test_blunder_into_mate_for_black():
    # Black plays a move that allows mate: White's view goes from about equal to mate for White
    cls, loss, _ = review_move(Score("cp", -30), Score("mate", 1), "d8e7", "g8f6", white_moved=False)
    assert cls == "blunder" and loss > 40


def test_pgn_parsing():
    g = parse_game('[White "Ana"]\n[Black "?"]\n\n1. d4 d5 *')
    info = summary(g)
    assert info["white"] == "Ana" and info["black"] is None and info["ply_count"] == 2 and info["result"] is None
    try:
        parse_game("1. e4 e5 2. Ke3 Ke6 3. Qxh8")
    except PgnError:
        pass
    else:
        raise AssertionError("illegal PGN accepted")
