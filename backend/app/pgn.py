import io

import chess
import chess.pgn


class PgnError(ValueError):
    pass


def parse_game(text: str) -> chess.pgn.Game:
    """Parses one PGN game (or a bare FEN) and rejects anything with illegal moves."""
    text = text.strip()
    if not text:
        raise PgnError("empty")
    if "[" not in text and "/" in text.split(" ")[0]:
        try:
            board = chess.Board(text)
        except ValueError:
            raise PgnError("bad-fen") from None
        game = chess.pgn.Game()
        game.setup(board)
        return game
    game = chess.pgn.read_game(io.StringIO(text))
    if game is None or game.errors:
        raise PgnError("bad-pgn")
    return game


def summary(game: chess.pgn.Game) -> dict:
    h = game.headers

    def clean(v: str | None) -> str | None:
        return None if v in (None, "", "?") else v[:100]

    plies = sum(1 for _ in game.mainline_moves())
    white, black = clean(h.get("White")), clean(h.get("Black"))
    title = f"{white or '?'} - {black or '?'}" if (white or black) else (clean(h.get("Event")) or "Partai tanpa judul")
    return {
        "white": white,
        "black": black,
        "result": clean(h.get("Result")) if h.get("Result") != "*" else None,
        "ply_count": plies,
        "title": title[:200],
    }
