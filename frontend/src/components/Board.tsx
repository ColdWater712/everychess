"use client";

import { Chess, type Square } from "chess.js";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Dict } from "@/lib/i18n";
import { usePrefs } from "@/lib/prefs";
import { playSound } from "@/lib/sound";

const FILES = "abcdefgh";

export type Arrow = { from: string; to: string; weight: number };

type Props = {
  fen: string;
  orientation: "white" | "black";
  lastMove: string | null;
  arrows: Arrow[];
  onMove: (m: { from: string; to: string; promotion?: string }) => void;
  t: Dict;
  /** Lets this colour queue one move while the opponent is to move */
  premove?: { color: "w" | "b"; queued: { from: string; to: string } | null; onSet: (m: { from: string; to: string; promotion?: string } | null) => void };
};

const GLYPHS: Record<string, string> = { wK: "♔", wQ: "♕", wR: "♖", wB: "♗", wN: "♘", wP: "♙", bK: "♚", bQ: "♛", bR: "♜", bB: "♝", bN: "♞", bP: "♟" };

function PieceImage({ code, glyph, className }: { code: string; glyph: boolean; className?: string }) {
  if (glyph)
    return (
      <span className={`${className ?? "piece"} piece-glyph`} data-color={code[0]} aria-hidden="true">
        {GLYPHS[code]}
      </span>
    );
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/pieces/${code}.svg`} alt="" draggable={false} className={className} />;
}

/** Squares a piece could reach if it were its side's turn; used for premoves. */
function reachable(fen: string, from: string, color: "w" | "b"): Set<string> {
  const parts = fen.split(" ");
  parts[1] = color;
  parts[3] = "-";
  try {
    const c = new Chess(parts.join(" "));
    return new Set(c.moves({ square: from as Square, verbose: true }).map((m) => m.to));
  } catch {
    return new Set();
  }
}

function countPieces(fen: string) {
  return fen.split(" ")[0].replace(/[^a-zA-Z]/g, "").length;
}

type Drag = { from: string; piece: string; x: number; y: number; size: number };

function squareAt(index: number, orientation: "white" | "black") {
  const row = Math.floor(index / 8);
  const col = index % 8;
  const file = orientation === "white" ? col : 7 - col;
  const rank = orientation === "white" ? 8 - row : row + 1;
  return `${FILES[file]}${rank}`;
}

function squareCenter(sq: string, orientation: "white" | "black") {
  const f = FILES.indexOf(sq[0]);
  const r = Number(sq[1]);
  const col = orientation === "white" ? f : 7 - f;
  const row = orientation === "white" ? 8 - r : r - 1;
  return { x: col + 0.5, y: row + 0.5 };
}

export function Board({ fen, orientation, lastMove, arrows, onMove, t, premove }: Props) {
  const chess = useMemo(() => new Chess(fen), [fen]);
  const [prefs] = usePrefs();
  const glyph = prefs.pieces === "glyph";
  const offTurn = !!premove && prefs.premove && premove.color !== chess.turn();

  // Sound for each new position that follows a move
  const heard = useRef({ fen, lastMove });
  useEffect(() => {
    const prev = heard.current;
    heard.current = { fen, lastMove };
    if (prev.fen === fen || !lastMove || prev.lastMove === lastMove) return;
    if (chess.isGameOver()) playSound("end");
    else if (chess.inCheck()) playSound("check");
    else if (countPieces(fen) < countPieces(prev.fen)) playSound("capture");
    else playSound("move");
  }, [fen, lastMove, chess]);
  const [selected, setSelected] = useState<string | null>(null);
  const [focusSq, setFocusSq] = useState<string>(orientation === "white" ? "e2" : "e7");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [prevFen, setPrevFen] = useState(fen);

  // Clear a selection when the position changes from outside (navigation, import)
  if (prevFen !== fen) {
    setPrevFen(fen);
    setSelected(null);
    setPromotion(null);
  }

  const targets = useMemo(() => {
    if (!selected) return new Set<string>();
    if (offTurn) return reachable(fen, selected, premove!.color);
    return new Set(chess.moves({ square: selected as Square, verbose: true }).map((m) => m.to));
  }, [chess, selected, offTurn, fen, premove]);

  const checkSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (const row of chess.board()) for (const p of row) if (p && p.type === "k" && p.color === turn) return p.square;
    return null;
  }, [chess]);

  const pieceAt = (sq: string) => chess.get(sq as Square);
  const mover = offTurn ? premove!.color : chess.turn();
  const ownPiece = (sq: string) => pieceAt(sq)?.color === mover;

  function tryMove(from: string, to: string) {
    if (offTurn) {
      if (!reachable(fen, from, premove!.color).has(to)) return false;
      const p = pieceAt(from);
      const promo = p?.type === "p" && (to[1] === "8" || to[1] === "1") ? "q" : undefined;
      premove!.onSet({ from, to, promotion: promo });
      setSelected(null);
      return true;
    }
    const legal = chess.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to);
    if (!legal.length) return false;
    if (legal.some((m) => m.promotion)) {
      if (prefs.autoQueen) {
        onMove({ from, to, promotion: "q" });
        setSelected(null);
        return true;
      }
      setPromotion({ from, to });
      return true;
    }
    onMove({ from, to });
    setSelected(null);
    return true;
  }

  function activate(sq: string) {
    if (selected && selected !== sq && tryMove(selected, sq)) return;
    if (ownPiece(sq)) setSelected(selected === sq ? null : sq);
    else {
      setSelected(null);
      if (offTurn && premove?.queued) premove.onSet(null);
    }
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>, sq: string) {
    if (e.button !== 0 || promotion) return;
    const p = pieceAt(sq);
    if (!p || p.color !== mover) {
      if (selected) activate(sq);
      return;
    }
    const rect = boardRef.current!.getBoundingClientRect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSelected(sq);
    setDrag({ from: sq, piece: p.color + p.type.toUpperCase(), x: e.clientX, y: e.clientY, size: rect.width / 8 });
    e.preventDefault();
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (drag) setDrag({ ...drag, x: e.clientX, y: e.clientY });
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    if (!drag) return;
    const rect = boardRef.current!.getBoundingClientRect();
    const col = Math.floor(((e.clientX - rect.left) / rect.width) * 8);
    const row = Math.floor(((e.clientY - rect.top) / rect.height) * 8);
    setDrag(null);
    if (col < 0 || col > 7 || row < 0 || row > 7) return;
    const to = squareAt(row * 8 + col, orientation);
    if (to === drag.from) return; // a click: keep the selection
    if (!tryMove(drag.from, to)) setSelected(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const keys: Record<string, [number, number]> = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    };
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activate(focusSq);
      return;
    }
    if (e.key === "Escape") {
      setSelected(null);
      return;
    }
    const d = keys[e.key];
    if (!d || e.altKey || e.ctrlKey || e.metaKey) return;
    const c = squareCenter(focusSq, orientation);
    const col = c.x - 0.5 + d[0];
    const row = c.y - 0.5 + d[1];
    if (col < 0 || col > 7 || row < 0 || row > 7) return; // let the page scroll
    e.preventDefault();
    e.stopPropagation();
    const next = squareAt(row * 8 + col, orientation);
    setFocusSq(next);
    boardRef.current?.querySelector<HTMLElement>(`[data-square="${next}"]`)?.focus();
  }

  const squares = Array.from({ length: 64 }, (_, i) => squareAt(i, orientation));
  const pieceName = (code: string) => {
    const names: Record<string, string> = { K: "king", Q: "queen", R: "rook", B: "bishop", N: "knight", P: "pawn" };
    return `${code[0] === "w" ? "white" : "black"} ${names[code[1]]}`;
  };

  return (
    <div className="board-wrap">
      <div
        ref={boardRef}
        className="board"
        role="grid"
        aria-label={t.board}
        onKeyDown={onKeyDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
      >
        {Array.from({ length: 8 }, (_, row) => (
          <div role="row" key={row} className="board-row">
            {squares.slice(row * 8, row * 8 + 8).map((sq, col) => {
              const p = pieceAt(sq);
              const code = p ? p.color + p.type.toUpperCase() : null;
              const dark = (FILES.indexOf(sq[0]) + Number(sq[1])) % 2 === 0;
              const isLast = lastMove && (lastMove.slice(0, 2) === sq || lastMove.slice(2, 4) === sq);
              const classes = [
                "sq",
                dark ? "sq-dark" : "sq-light",
                isLast ? "sq-last" : "",
                selected === sq ? "sq-selected" : "",
                targets.has(sq) ? (p ? "sq-capture" : "sq-target") : "",
                checkSquare === sq ? "sq-check" : "",
                premove?.queued && (premove.queued.from === sq || premove.queued.to === sq) ? "sq-premove" : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <div
                  key={sq}
                  role="gridcell"
                  data-square={sq}
                  tabIndex={focusSq === sq ? 0 : -1}
                  aria-label={`${sq}${code ? `, ${pieceName(code)}` : ""}`}
                  aria-selected={selected === sq}
                  className={classes}
                  onFocus={() => setFocusSq(sq)}
                  onPointerDown={(e) => onPointerDown(e, sq)}
                >
                  {code && <PieceImage code={code} glyph={glyph} className={drag?.from === sq ? "piece piece-lifted" : "piece"} />}
                  {col === 0 && <span className="coord coord-rank">{sq[1]}</span>}
                  {row === 7 && <span className="coord coord-file">{sq[0]}</span>}
                </div>
              );
            })}
          </div>
        ))}

        <svg className="arrows" viewBox="0 0 8 8" aria-hidden="true">
          <defs>
            <marker id="arrowhead" viewBox="0 0 10 10" refX="4.5" refY="5" markerWidth="3" markerHeight="3" orient="auto">
              <path d="M0 0L10 5L0 10z" fill="context-stroke" />
            </marker>
          </defs>
          {arrows.map((a, i) => {
            const s = squareCenter(a.from, orientation);
            const e = squareCenter(a.to, orientation);
            const dx = e.x - s.x;
            const dy = e.y - s.y;
            const len = Math.hypot(dx, dy);
            const ex = e.x - (dx / len) * 0.32;
            const ey = e.y - (dy / len) * 0.32;
            return (
              <line
                key={`${a.from}${a.to}${i}`}
                x1={s.x}
                y1={s.y}
                x2={ex}
                y2={ey}
                className="arrow"
                strokeWidth={0.16 * a.weight + 0.06}
                strokeOpacity={0.35 + 0.5 * a.weight}
                markerEnd="url(#arrowhead)"
              />
            );
          })}
        </svg>

        {promotion && (
          <div className="promo" role="group" aria-label={t.promote}>
            {(["q", "r", "b", "n"] as const).map((p) => {
              const code = mover + p.toUpperCase();
              return (
                <button
                  key={p}
                  type="button"
                  className="promo-btn"
                  aria-label={`${t.promote} ${t.pieces[p]}`}
                  autoFocus={p === "q"}
                  onClick={() => {
                    onMove({ ...promotion, promotion: p });
                    setPromotion(null);
                    setSelected(null);
                  }}
                >
                  <PieceImage code={code} glyph={glyph} />
                </button>
              );
            })}
            <button type="button" className="promo-cancel" aria-label={t.dialog.close} onClick={() => setPromotion(null)}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {drag && (
        <span className="drag-ghost" style={{ width: drag.size, height: drag.size, translate: `${drag.x - drag.size / 2}px ${drag.y - drag.size / 2}px` }}>
          <PieceImage code={drag.piece} glyph={glyph} className="piece" />
        </span>
      )}
    </div>
  );
}
