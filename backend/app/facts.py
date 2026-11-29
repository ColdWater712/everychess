"""Facts about a move, derived by code from the board and Stockfish's lines.

The explainer may only talk about what is in here. Every motif carries the line it
appears in and the moves involved, so a sentence can be traced back to the engine.
"""

from dataclasses import dataclass, field
from typing import Any

import chess

VALUE = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}
NAME = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook", chess.QUEEN: "queen", chess.KING: "king"}
LINE_PLIES = 6  # how far into each engine line motifs are looked for


@dataclass
class Eval:
    """Evaluation of a position, White's point of view."""

    score_type: str
    score_value: int
    best: str | None = None
    pv: list[str] = field(default_factory=list)


def material(board: chess.Board, color: chess.Color) -> int:
    return sum(VALUE[p.piece_type] for p in board.piece_map().values() if p.color == color)


def balance(board: chess.Board, color: chess.Color) -> int:
    """Material of `color` minus the opponent's."""
    return material(board, color) - material(board, not color)


def fmt_score(score_type: str, value: int, pov: chess.Color) -> str:
    v = value if pov == chess.WHITE else -value
    if score_type == "mate":
        return f"mate in {abs(v)} for {'us' if v > 0 else 'them'}" if v else "checkmate"
    if abs(v) >= 9000:
        return "winning" if v > 0 else "lost"
    return f"{v / 100:+.1f}"


def piece_label(board: chess.Board, sq: chess.Square) -> str:
    p = board.piece_at(sq)
    return f"{NAME[p.piece_type]} on {chess.square_name(sq)}" if p else chess.square_name(sq)


def play_line(board: chess.Board, ucis: list[str], max_plies: int = LINE_PLIES) -> list[tuple[chess.Board, chess.Move, str]]:
    """Plays a UCI line from `board`; returns (board before the move, move, SAN) for each legal ply."""
    b = board.copy(stack=False)
    out = []
    for u in ucis[:max_plies]:
        try:
            m = chess.Move.from_uci(u)
        except ValueError:
            break
        if m not in b.legal_moves:
            break
        out.append((b.copy(stack=False), m, b.san(m)))
        b.push(m)
    return out


def to_san(board: chess.Board, ucis: list[str], max_plies: int = LINE_PLIES) -> list[str]:
    return [san for _, _, san in play_line(board, ucis, max_plies)]


# ---------- single-move motif detectors ----------


def is_undefended_or_cheaper_attacked(board: chess.Board, sq: chess.Square) -> bool:
    """A piece is en prise when it is attacked and either undefended or attacked by something cheaper."""
    p = board.piece_at(sq)
    if not p or p.piece_type == chess.KING:
        return False
    attackers = board.attackers(not p.color, sq)
    if not attackers:
        return False
    if not board.attackers(p.color, sq):
        return True
    return min(VALUE[board.piece_at(a).piece_type] for a in attackers) < VALUE[p.piece_type]


def fork_after(board_after: chess.Board, move: chess.Move) -> list[str] | None:
    """The moved piece attacks two or more valuable targets (king, or pieces worth more or loose)."""
    sq = move.to_square
    piece = board_after.piece_at(sq)
    if piece is None:
        return None
    targets = []
    for t in board_after.attacks(sq):
        tp = board_after.piece_at(t)
        if not tp or tp.color == piece.color:
            continue
        if tp.piece_type == chess.KING or VALUE[tp.piece_type] > VALUE[piece.piece_type] or (
            VALUE[tp.piece_type] >= 3 and not board_after.attackers(tp.color, t)
        ):
            targets.append(piece_label(board_after, t))
    return targets if len(targets) >= 2 else None


def pins_against(board: chess.Board, color: chess.Color) -> list[str]:
    """Pieces of `color` pinned to their king (pawns left out)."""
    out = []
    for sq, p in board.piece_map().items():
        if p.color == color and p.piece_type not in (chess.KING, chess.PAWN) and board.is_pinned(color, sq):
            out.append(piece_label(board, sq))
    return out


def discovered_check(board_after: chess.Board, move: chess.Move) -> bool:
    if not board_after.is_check():
        return False
    checkers = board_after.checkers()
    return any(c != move.to_square for c in checkers)


def back_rank_mate(board_after: chess.Board, move: chess.Move) -> bool:
    if not board_after.is_checkmate():
        return False
    p = board_after.piece_at(move.to_square)
    king = board_after.king(board_after.turn)
    if p is None or king is None or p.piece_type not in (chess.ROOK, chess.QUEEN):
        return False
    back = 0 if board_after.turn == chess.WHITE else 7
    return chess.square_rank(king) == back and chess.square_rank(move.to_square) == back


def pawn_weaknesses(board: chess.Board, color: chess.Color) -> dict[str, list[str]]:
    pawns = board.pieces(chess.PAWN, color)
    files = [chess.square_file(s) for s in pawns]
    doubled = sorted({chess.FILE_NAMES[f] for f in files if files.count(f) > 1})
    isolated = sorted({chess.FILE_NAMES[f] for f in files if (f - 1 not in files and f + 1 not in files)})
    return {"doubled": doubled, "isolated": isolated}


def line_motifs(start: chess.Board, ucis: list[str], line: str, mover: chess.Color) -> list[dict[str, Any]]:
    """Motifs that occur while an engine line is played out from `start`."""
    out: list[dict[str, Any]] = []
    plies = play_line(start, ucis)
    for i, (before, move, san) in enumerate(plies):
        after = before.copy(stack=False)
        after.push(move)
        side = "us" if before.turn == mover else "them"
        base = {"line": line, "ply": i + 1, "move": san, "by": side}
        if fork := fork_after(after, move):
            out.append({"id": "fork", **base, "targets": fork})
        if discovered_check(after, move):
            out.append({"id": "discovered_check", **base})
        if after.is_checkmate():
            out.append({"id": "back_rank_mate" if back_rank_mate(after, move) else "checkmate", **base})
        new_pins = set(pins_against(after, after.turn)) - set(pins_against(before, after.turn))
        if new_pins:
            out.append({"id": "pin", **base, "targets": sorted(new_pins)})
        captured = before.piece_at(move.to_square)
        if captured and VALUE[captured.piece_type] >= 3:
            out.append({"id": "wins_piece", **base, "targets": [piece_label(before, move.to_square)]})
    # Net material over the line, from the mover's side
    if plies:
        end = plies[-1][0].copy(stack=False)
        end.push(plies[-1][1])
        delta = balance(end, mover) - balance(start, mover)
        if delta:
            out.append({"id": "material_change", "line": line, "plies": len(plies), "by": "us", "points": delta})
    return out


def build_facts(
    before: chess.Board,
    move: chess.Move,
    ev_before: Eval,
    ev_after: Eval,
    classification: str | None,
    loss: float | None,
    threat: list[str] | None = None,
) -> dict[str, Any]:
    """Everything the explainer is allowed to use about one move."""
    mover = before.turn
    after = before.copy(stack=False)
    after.push(move)
    piece = before.piece_at(move.from_square)
    captured = before.piece_at(move.to_square) or (
        before.piece_at(chess.square(chess.square_file(move.to_square), chess.square_rank(move.from_square)))
        if before.is_en_passant(move)
        else None
    )

    best_line = to_san(before, ev_before.pv) if ev_before.pv else []
    reply_line = to_san(after, ev_after.pv) if ev_after.pv else []

    motifs: list[dict[str, Any]] = []
    # Pieces the move leaves loose
    hanging = [piece_label(after, sq) for sq, p in after.piece_map().items() if p.color == mover and is_undefended_or_cheaper_attacked(after, sq)]
    hanging_before = [piece_label(before, sq) for sq, p in before.piece_map().items() if p.color == mover and is_undefended_or_cheaper_attacked(before, sq)]
    new_hanging = [h for h in hanging if h not in hanging_before or h.endswith(chess.square_name(move.to_square))]
    if new_hanging:
        motifs.append({"id": "hangs_piece", "line": "played", "by": "us", "targets": new_hanging})
    # The played move itself: fork, pin, discovered check, mate, capture
    motifs += [m for m in line_motifs(before, [move.uci()], "played", mover) if m["id"] != "material_change"]
    if not after.is_checkmate() and ev_before.score_type == "mate" and ((ev_before.score_value > 0) == (mover == chess.WHITE)) and not (
        ev_after.score_type == "mate" and (ev_after.score_value > 0) == (mover == chess.WHITE)
    ):
        motifs.append({"id": "missed_mate", "line": "best", "by": "us", "mate_in": abs(ev_before.score_value)})
    if ev_after.score_type == "mate" and (ev_after.score_value > 0) != (mover == chess.WHITE) and ev_after.score_value != 0:
        motifs.append({"id": "allows_mate", "line": "reply", "by": "them", "mate_in": abs(ev_after.score_value)})
    if best_line and best_line[0] != before.san(move):
        motifs += line_motifs(before, ev_before.pv, "best", mover)
    motifs += line_motifs(after, ev_after.pv, "reply", mover)

    pw_before, pw_after = pawn_weaknesses(before, mover), pawn_weaknesses(after, mover)
    for kind in ("doubled", "isolated"):
        new = sorted(set(pw_after[kind]) - set(pw_before[kind]))
        if new:
            motifs.append({"id": f"{kind}_pawn", "line": "played", "by": "us", "files": new})
    if piece and piece.piece_type == chess.KING and not before.is_castling(move) and before.has_castling_rights(mover):
        motifs.append({"id": "loses_castling", "line": "played", "by": "us"})

    threat_san = to_san(_null_moved(before), threat, 4) if threat else []

    return {
        "side_to_move": "white" if mover == chess.WHITE else "black",
        "move": {
            "san": before.san(move),
            "uci": move.uci(),
            "piece": NAME[piece.piece_type] if piece else None,
            "captures": NAME[captured.piece_type] if captured else None,
            "check": after.is_check(),
            "castling": before.is_castling(move),
            "promotion": NAME[move.promotion] if move.promotion else None,
        },
        "classification": classification,
        "win_chance_lost": round(loss, 1) if loss is not None else None,
        "eval_before": fmt_score(ev_before.score_type, ev_before.score_value, mover),
        "eval_after": fmt_score(ev_after.score_type, ev_after.score_value, mover),
        "best_move": best_line[0] if best_line else None,
        "best_line": best_line,
        "reply_line": reply_line,
        "threat_line": threat_san,
        "material_balance": balance(before, mover),
        "motifs": motifs,
    }


def _null_moved(board: chess.Board) -> chess.Board:
    b = board.copy(stack=False)
    b.push(chess.Move.null())
    return b


def allowed_tokens(before: chess.Board, facts: dict[str, Any]) -> tuple[set[str], set[str]]:
    """SAN moves and squares a text about this move may mention."""
    moves = {facts["move"]["san"], *facts["best_line"], *facts["reply_line"], *facts.get("threat_line", [])}
    moves |= {m.get("move") for m in facts["motifs"] if m.get("move")}
    moves = {m.rstrip("+#") for m in moves if m}
    squares = {chess.square_name(s) for s in before.piece_map()}
    after = before.copy(stack=False)
    after.push(chess.Move.from_uci(facts["move"]["uci"]))
    squares |= {chess.square_name(s) for s in after.piece_map()}
    for m in moves:
        for i in range(len(m) - 1):
            if m[i] in "abcdefgh" and m[i + 1] in "12345678":
                squares.add(m[i : i + 2])
    return moves, squares
