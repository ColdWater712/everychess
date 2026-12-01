import type { Score } from "./engine";

export type Classification = "best" | "excellent" | "good" | "inaccuracy" | "mistake" | "blunder";

export const CLASS_ORDER: Classification[] = ["best", "excellent", "good", "inaccuracy", "mistake", "blunder"];

/** Informator-style glyphs; the signature of the review. */
export const GLYPH: Record<Classification, string> = {
  best: "",
  excellent: "",
  good: "",
  inaccuracy: "?!",
  mistake: "?",
  blunder: "??",
};

/** Turns a score into centipawns from White's view, mapping mate to a large value. */
export function scoreToCp(s: Score): number {
  if (s.type === "cp") return s.value;
  if (s.value === 0) return 0;
  return Math.sign(s.value) * (10000 - Math.abs(s.value) * 10);
}

/** Winning chances for White, 0 to 100 (the logistic model Lichess publishes). */
export function whiteWinPercent(s: Score): number {
  if (s.type === "mate") return s.value > 0 ? 100 : s.value < 0 ? 0 : 50;
  const cp = Math.max(-1000, Math.min(1000, s.value));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** Win-percentage thresholds. Initial values from the DPPL, to be calibrated. */
export function classify(lossPoints: number, isBest: boolean): Classification {
  if (isBest) return "best";
  if (lossPoints < 2) return "excellent";
  if (lossPoints < 5) return "good";
  if (lossPoints < 10) return "inaccuracy";
  if (lossPoints < 20) return "mistake";
  return "blunder";
}

/** Per-move accuracy, the curve Lichess publishes for its accuracy score. */
export function moveAccuracy(lossPoints: number): number {
  const a = 103.1668 * Math.exp(-0.04354 * Math.max(0, lossPoints)) - 3.1669;
  return Math.max(0, Math.min(100, a));
}

export function formatScore(s: Score, locale: string): string {
  if (s.type === "mate") {
    if (s.value === 0) return "#";
    return `${s.value > 0 ? "" : "−"}M${Math.abs(s.value)}`;
  }
  const v = s.value / 100;
  const txt = Math.abs(v).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (Math.abs(v) < 0.05) return "0" + (locale.startsWith("id") ? ",0" : ".0");
  return (v > 0 ? "+" : "−") + txt;
}

export type MoveReview = {
  classification: Classification;
  loss: number;
  accuracy: number;
  /** Score before the move (White's view) and the engine's best move there. */
  before: Score;
  after: Score;
  bestUci: string | null;
  bestPv: string[];
};

export type PositionEval = { score: Score; best: string | null; pv: string[]; depth: number };

/** Reviews one move from the evaluations of the positions before and after it. */
export function reviewMove(before: PositionEval, after: PositionEval, uci: string, whiteMoved: boolean): MoveReview {
  const wBefore = whiteWinPercent(before.score);
  const wAfter = whiteWinPercent(after.score);
  const moverBefore = whiteMoved ? wBefore : 100 - wBefore;
  const moverAfter = whiteMoved ? wAfter : 100 - wAfter;
  const loss = Math.max(0, moverBefore - moverAfter);
  const isBest = before.best === uci;
  return {
    classification: classify(loss, isBest),
    loss,
    accuracy: moveAccuracy(loss),
    before: before.score,
    after: after.score,
    bestUci: before.best,
    bestPv: before.pv,
  };
}
