"use client";

import { Crown, Flag, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CoachAvatar } from "./CoachPicker";
import type { Mood } from "./CoachFace";
import type { CoachId } from "@/lib/coaches";
import type { Dict } from "@/lib/i18n";
import { usePrefs } from "@/lib/prefs";

const GLYPHS: Record<string, string> = { wK: "♔", wQ: "♕", wR: "♖", wB: "♗", wN: "♘", wP: "♙", bK: "♚", bQ: "♛", bR: "♜", bB: "♝", bN: "♞", bP: "♟" };
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

/** Timeline in ms: the losing king falls and the winner waves its flag, then the pieces set up the result. */
const FALL_AT = 80;
const ARRANGE_AT = 1050;
const CARD_AT = 2150;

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
  coach?: { id: CoachId; text: string; mood?: Mood } | null;
  stats?: EndStat[];
  actions: ReactNode;
  /** Where the result card goes: beside the board, so the arranged board stays in view */
  cardTarget: HTMLElement | null;
  t: Dict;
};

type Phase = "final" | "fall" | "arrange" | "done" | "closed";

function useMotion(): boolean {
  const [prefs] = usePrefs();
  if (prefs.endAnimation === "off") return false;
  if (prefs.endAnimation === "always") return true;
  return typeof window === "undefined" || !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The end of a game on the board: the losing king falls, the winner waves a flag, the pieces set up the result. */
export function GameEnd({ fen, orientation, result, checkmate, title, reason, rating, coach, stats, actions, cardTarget, t }: Props) {
  const [prefs] = usePrefs();
  const motion = useMotion();
  const sprites = useMemo(() => plan(fen, result), [fen, result]);
  const [phase, setPhase] = useState<Phase>(motion ? "final" : "done");
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!motion) return;
    const timers = [setTimeout(() => setPhase("fall"), FALL_AT), setTimeout(() => setPhase("arrange"), ARRANGE_AT), setTimeout(() => setPhase("done"), CARD_AT)];
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per finished game
  }, []);

  useEffect(() => {
    if (phase === "done") card.current?.focus({ preventScroll: true });
  }, [phase]);

  const winner = result === "1-0" ? "w" : result === "0-1" ? "b" : null;
  const arranged = phase === "arrange" || phase === "done";

  const resultCard =
    phase === "closed" ? (
      <button type="button" className="btn btn-quiet end-reopen" onClick={() => setPhase("done")}>
        {t.end.showResult}
      </button>
    ) : phase === "done" ? (
      <section className="end-card" aria-labelledby="end-title" tabIndex={-1} ref={card}>
        <button type="button" className="icon-btn icon-btn-sm end-close" aria-label={t.end.close} title={t.end.close} onClick={() => setPhase("closed")}>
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
            <CoachAvatar id={coach.id} size={40} mood={coach.mood} />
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
        <p className="verdict-note end-setup-note">{winner === "w" ? t.end.setupWhite : winner === "b" ? t.end.setupBlack : t.end.setupDraw}</p>
        <div className="end-actions">{actions}</div>
      </section>
    ) : null;

  return (
    <>
      {phase !== "closed" && (
        <div className="end-layer" data-phase={phase} data-motion={motion ? "on" : "off"} aria-hidden="true">
          <div className="end-pieces">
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
                  style={{ ...pos(at, orientation), opacity: visible ? 1 : 0, transitionDelay: arranged && motion ? `${(i % 16) * 18}ms` : "0ms" }}
                >
                  <span className="end-piece-body">
                    {prefs.pieces === "glyph" ? (
                      <span className="piece-glyph" data-color={s.code[0]}>
                        {GLYPHS[s.code]}
                      </span>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/pieces/${s.code}.svg`} alt="" draggable={false} />
                    )}
                  </span>
                  {king === "win" && phase === "fall" && (
                    <span className="end-flag">
                      <Flag size={18} strokeWidth={2.4} />
                    </span>
                  )}
                  {king && arranged && (
                    <span className="end-badge" data-kind={king}>
                      {king === "win" ? <Crown size={12} /> : king === "lose" ? <Flag size={11} /> : "½"}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}
      {cardTarget && resultCard ? createPortal(resultCard, cardTarget) : null}
    </>
  );
}
