"""Move classification. Mirrors src/lib/review.ts in the frontend; keep the two in step."""

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Score:
    type: str  # "cp" | "mate", White's point of view
    value: int


def white_win_percent(s: Score) -> float:
    if s.type == "mate":
        return 100.0 if s.value > 0 else 0.0 if s.value < 0 else 50.0
    cp = max(-1000, min(1000, s.value))
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def classify(loss: float, is_best: bool) -> str:
    if is_best:
        return "best"
    if loss < 2:
        return "excellent"
    if loss < 5:
        return "good"
    if loss < 10:
        return "inaccuracy"
    if loss < 20:
        return "mistake"
    return "blunder"


def move_accuracy(loss: float) -> float:
    a = 103.1668 * math.exp(-0.04354 * max(0.0, loss)) - 3.1669
    return max(0.0, min(100.0, a))


def review_move(before: Score, after: Score, best_uci: str | None, played_uci: str, white_moved: bool):
    wb, wa = white_win_percent(before), white_win_percent(after)
    mover_before = wb if white_moved else 100 - wb
    mover_after = wa if white_moved else 100 - wa
    loss = max(0.0, mover_before - mover_after)
    return classify(loss, best_uci == played_uci), loss, move_accuracy(loss)
