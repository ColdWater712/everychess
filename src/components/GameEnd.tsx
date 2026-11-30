"use client";

import { Crown, Flag, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CoachAvatar } from "./CoachPicker";
import type { CoachId } from "@/lib/coaches";
import type { Dict } from "@/lib/i18n";
import { usePrefs } from "@/lib/prefs";

const GLYPHS: Record<string, string> = { wK: "♔", wQ: "♕", wR: "♖", wB: "♗", wN: "♘", wP: "♙", bK: "♚", bQ: "♛", bR: "♜", bB: "♝", bN: "♞", bP: "♟" };
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

type Placed = { code: string; sq: string };
type Sprite = { key: string; code: string; from: string | null; to: string | null };

function placements(board: string): Placed[] {
  const out: Placed[] = [];
  board.split("/").forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else {
        out.push({ code: (ch === ch.toUpperCase() ? "w" : "b") + ch.toUpperCase(), sq: "abcdefgh"[f] + (8 - r) });
        f++;
      }
    }
  });
  return out;
}

/**
 * The tournament convention for a finished game: every piece back on its starting square,
 * and the kings in the centre: both on light squares when White won, both on dark squares
 * when Black won, one on each when the game was drawn.
 */
export function finalArrangement(result: string): Placed[] {
  const kings: Record<string, [string, string]> = { "1-0": ["e4", "d5"], "0-1": ["d4", "e5"], "1/2-1/2": ["e4", "e5"] };
  const [wk, bk] = kings[result] ?? kings["1/2-1/2"];
  return placements(START).map((p) => (p.code === "wK" ? { ...p, sq: wk } : p.code === "bK" ? { ...p, sq: bk } : p));
}

const dist = (a: string, b: string) => Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) + Math.abs(Number(a[1]) - Number(b[1]));

/** Matches each piece on the final board to a square of the arrangement; captured pieces appear, extra ones fade. */
function plan(fen: string, result: string): Sprite[] {
  const now = placements(fen.split(" ")[0]);
  const target = finalArrangement(result);
  const sprites: Sprite[] = [];
  const codes = new Set([...now, ...target].map((p) => p.code));
  for (const code of codes) {
    const from = now.filter((p) => p.code === code).map((p) => p.sq);
    const to = target.filter((p) => p.code === code).map((p) => p.sq);
    // Greedy nearest pairing keeps the paths short
    const pairs: [string, string, number][] = [];
    for (const a of from) for (const b of to) pairs.push([a, b, dist(a, b)]);
    pairs.sort((x, y) => x[2] - y[2]);
    const usedA = new Set<string>();
    const usedB = new Set<string>();
    for (const [a, b] of pairs) {
      if (usedA.has(a) || usedB.has(b)) continue;
      usedA.add(a);
      usedB.add(b);
      sprites.push({ key: `${code}-${a}`, code, from: a, to: b });
    }
    from.filter((a) => !usedA.has(a)).forEach((a) => sprites.push({ key: `${code}-${a}-x`, code, from: a, to: null }));
    to.filter((b) => !usedB.has(b)).forEach((b) => sprites.push({ key: `${code}-new-${b}`, code, from: null, to: b }));
  }
  return sprites;
}

function pos(sq: string, orientation: "white" | "black") {
  const f = sq.charCodeAt(0) - 97;
  const r = Number(sq[1]) - 1;
  const col = orientation === "white" ? f : 7 - f;
  const row = orientation === "white" ? 7 - r : r;
  return { left: `${col * 12.5}%`, top: `${row * 12.5}%` };
}

export type EndStat = { label: string; count: number; cls: string };

type Props = {
  fen: string;
  orientation: "white" | "black";
  result: "1-0" | "0-1" | "1/2-1/2";
  checkmate: boolean;
  title: string;
  reason: string | null;
  rating?: { label: string; value: number; delta: number | null } | null;
  coach?: { id: CoachId; text: string } | null;
  stats?: EndStat[];
  actions: ReactNode;
  t: Dict;
};

type Phase = "final" | "celebrate" | "arrange" | "card" | "closed";

/** Plays the end of a game over the board: a short king animation, the tournament arrangement, then the result card. */
export function GameEnd({ fen, orientation, result, checkmate, title, reason, rating, coach, stats, actions, t }: Props) {
  const [prefs] = usePrefs();
  const sprites = useMemo(() => plan(fen, result), [fen, result]);
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [phase, setPhase] = useState<Phase>(reduce ? "card" : "final");
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduce) return;
    const timers = [
      setTimeout(() => setPhase("celebrate"), 60),
      setTimeout(() => setPhase("arrange"), 1300),
      setTimeout(() => setPhase("card"), 2600),
    ];
    return () => timers.forEach(clearTimeout);
  }, [reduce]);

  useEffect(() => {
    if (phase === "card") card.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (phase !== "card") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPhase("closed");
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [phase]);

  const winner = result === "1-0" ? "w" : result === "0-1" ? "b" : null;
  const arranged = phase === "arrange" || phase === "card";

  if (phase === "closed") {
    return (
      <button type="button" className="btn btn-quiet btn-sm end-reopen" onClick={() => setPhase("card")}>
        {t.end.showResult}
      </button>
    );
  }

  return (
    <div className="end-layer" data-phase={phase}>
      <div className="end-pieces" aria-hidden="true">
        {sprites.map((s, i) => {
          const at = arranged ? s.to ?? s.from! : s.from ?? s.to!;
          const visible = arranged ? s.to !== null : s.from !== null;
          const isKing = s.code[1] === "K";
          const king = isKing ? (winner === null ? "draw" : s.code[0] === winner ? "win" : "lose") : undefined;
          return (
            <span
              key={s.key}
              className="end-piece"
              data-king={king}
              data-mate={isKing && checkmate ? "" : undefined}
              style={{ ...pos(at, orientation), opacity: visible ? 1 : 0, transitionDelay: arranged ? `${(i % 16) * 30}ms` : "0ms" }}
            >
              {prefs.pieces === "glyph" ? (
                <span className="piece-glyph" data-color={s.code[0]}>
                  {GLYPHS[s.code]}
                </span>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/pieces/${s.code}.svg`} alt="" draggable={false} />
              )}
              {king && phase !== "final" && (
                <span className="end-badge" data-kind={king}>
                  {king === "win" ? <Crown size={12} /> : king === "lose" ? <Flag size={12} /> : "½"}
                </span>
              )}
            </span>
          );
        })}
      </div>

      {phase === "card" && (
        <div className="end-card" role="dialog" aria-labelledby="end-title" tabIndex={-1} ref={card}>
          <button type="button" className="icon-btn icon-btn-sm end-close" aria-label={t.end.close} onClick={() => setPhase("closed")}>
            <X size={16} aria-hidden="true" />
          </button>
          <h2 id="end-title" className="end-title">
            {title}
          </h2>
          {reason && <p className="end-reason">{reason}</p>}
          {rating && (
            <p className="end-rating">
              <span className="mono end-rating-value">{rating.value}</span>
              {rating.delta !== null && (
                <span className="mono pz-delta" data-up={rating.delta > 0 || undefined}>
                  {rating.delta >= 0 ? `+${rating.delta}` : `−${Math.abs(rating.delta)}`}
                </span>
              )}
              <span className="end-rating-label">{rating.label}</span>
            </p>
          )}
          {coach && (
            <div className="coach-bubble end-coach">
              <CoachAvatar id={coach.id} size={40} />
              <p className="coach-bubble-text">{coach.text}</p>
            </div>
          )}
          {stats && stats.length > 0 && (
            <ul className="end-stats">
              {stats.map((s) => (
                <li key={s.label} style={{ "--class-color": `var(--c-${s.cls})` } as React.CSSProperties}>
                  <span className="mono end-stat-count">{s.count}</span>
                  <span className="end-stat-label">{s.label}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="end-actions">{actions}</div>
        </div>
      )}
    </div>
  );
}
