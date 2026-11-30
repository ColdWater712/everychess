"""Rules of online play that do not need the web layer: categories, clocks, results and ratings."""

from datetime import UTC, datetime, timedelta

import chess

# Time controls offered in the lobby: (base minutes, increment seconds)
TIME_CONTROLS = [(1, 0), (2, 1), (3, 0), (3, 2), (5, 0), (5, 3), (10, 0), (10, 5), (15, 10), (30, 0)]
RANGES = [100, 200, 400, None]  # None: any opponent
K = 32
SEEK_STALE = timedelta(seconds=20)  # a seek nobody polls for this long is ignored
FIRST_MOVE_GRACE = timedelta(seconds=30)  # a player who never makes a first move loses the game as aborted


def category(base_seconds: int, increment: int) -> str:
    """Lichess's split by estimated duration: base + 40 moves of increment."""
    est = base_seconds + 40 * increment
    if est < 180:
        return "bullet"
    if est < 480:
        return "blitz"
    if est < 1500:
        return "rapid"
    return "classical"


def now() -> datetime:
    return datetime.now(UTC)


def board_of(moves: str) -> chess.Board:
    b = chess.Board()
    for u in moves.split():
        b.push_uci(u)
    return b


def ply_count(moves: str) -> int:
    return len(moves.split()) if moves else 0


def clocks_running(moves: str) -> bool:
    """The clocks start once both players have moved."""
    return ply_count(moves) >= 2


def remaining_ms(game, at: datetime) -> dict[str, int]:
    """Clock readings now, without changing the game."""
    w, b = game.white_ms, game.black_ms
    if game.status == "active" and clocks_running(game.moves):
        spent = int((at - game.turn_started_at).total_seconds() * 1000)
        if board_of(game.moves).turn == chess.WHITE:
            w -= spent
        else:
            b -= spent
    return {"white": max(0, w), "black": max(0, b)}


def outcome_of(board: chess.Board) -> tuple[str, str] | None:
    """(result, reason) when the position ends the game by the rules."""
    if board.is_checkmate():
        return ("0-1" if board.turn == chess.WHITE else "1-0", "checkmate")
    if board.is_stalemate():
        return ("1/2-1/2", "stalemate")
    if board.is_insufficient_material():
        return ("1/2-1/2", "insufficient")
    if board.can_claim_threefold_repetition():
        return ("1/2-1/2", "repetition")
    if board.is_fifty_moves():
        return ("1/2-1/2", "fifty")
    return None


def timeout_result(game, side_out: str) -> tuple[str, str]:
    """The side whose flag fell loses, unless the opponent cannot possibly mate."""
    board = board_of(game.moves)
    winner = chess.BLACK if side_out == "white" else chess.WHITE
    if not board.has_insufficient_material(winner):
        return ("0-1" if side_out == "white" else "1-0", "timeout")
    return ("1/2-1/2", "timeout")


def elo(a: int, b: int, score: float) -> int:
    expected = 1 / (1 + 10 ** ((b - a) / 400))
    return round(K * (score - expected))


def rating_changes(white: int, black: int, result: str) -> tuple[int, int]:
    s = {"1-0": 1.0, "0-1": 0.0, "1/2-1/2": 0.5}[result]
    return elo(white, black, s), elo(black, white, 1 - s)


def compatible(a_rating: int, a_range: int | None, b_rating: int, b_range: int | None) -> bool:
    gap = abs(a_rating - b_rating)
    return (a_range is None or gap <= a_range) and (b_range is None or gap <= b_range)
