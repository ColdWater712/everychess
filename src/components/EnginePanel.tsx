"use client";

import { Cpu, LoaderCircle } from "lucide-react";
import type { EngineUpdate, Score } from "@/lib/engine";
import type { Level } from "@/lib/accounts";
import type { Dict } from "@/lib/i18n";
import { formatScore } from "@/lib/review";
import { pvToSan } from "@/lib/tree";

type Props = {
  on: boolean;
  status: "idle" | "loading" | "running" | "failed";
  update: EngineUpdate | null;
  fen: string;
  level: Level;
  gameOver: string | null;
  onToggle: () => void;
  onPlay: (uci: string) => void;
  t: Dict;
};

export function verbalScore(s: Score, t: Dict): string {
  const v = t.verbal;
  if (s.type === "mate") return s.value > 0 ? v.mateW(s.value) : v.mateB(Math.abs(s.value));
  const cp = s.value;
  if (Math.abs(cp) < 40) return v.equal;
  if (cp >= 300) return v.winW;
  if (cp <= -300) return v.winB;
  if (cp >= 120) return v.clearW;
  if (cp <= -120) return v.clearB;
  return cp > 0 ? v.slightW : v.slightB;
}

/** Move number prefix for the first move of a line from this position. */
function numberFor(fen: string) {
  const [, turn, , , , full] = fen.split(" ");
  return turn === "w" ? `${full}.` : `${full}...`;
}

export function EnginePanel({ on, status, update, fen, level, gameOver, onToggle, onPlay, t }: Props) {
  const top = update?.lines[0];
  const showLines = level === "beginner" ? update?.lines.slice(0, 1) : update?.lines;

  return (
    <section className="engine" aria-labelledby="engine-title">
      <header className="engine-head">
        <button
          type="button"
          className="switch"
          aria-pressed={on}
          aria-label={on ? t.engineOff : t.engineOn}
          onClick={onToggle}
        >
          <span className="switch-knob" />
        </button>
        <h2 id="engine-title" className="engine-title">
          {t.engine}
        </h2>
        <span className="engine-meta">
          {on && !gameOver && status === "loading" && (
            <>
              <LoaderCircle className="spin" size={14} aria-hidden="true" /> {t.engineLoading}
            </>
          )}
          {on && status !== "loading" && update && update.depth > 0 && (
            <>
              {t.depth} {update.depth}
              {level === "master" && update.nps > 0 && (
                <> · {Math.round(update.nps / 1000).toLocaleString(t.locale)} kN/s</>
              )}
            </>
          )}
        </span>
        {on && top && !gameOver && (
          <span className="engine-score" aria-live="polite">
            {formatScore(top.score, t.locale)}
          </span>
        )}
      </header>

      {status === "failed" && <p className="engine-note engine-error">{t.engineFailed}</p>}
      {gameOver && <p className="engine-note">{gameOver}</p>}
      {!on && !gameOver && status !== "failed" && (
        <p className="engine-note engine-off">
          <Cpu size={16} aria-hidden="true" /> {t.engineOn}
        </p>
      )}

      {on && !gameOver && top && level === "beginner" && <p className="engine-verbal">{verbalScore(top.score, t)}</p>}

      {on && !gameOver && showLines && showLines.length > 0 && (
        <ul className="lines">
          {showLines.map((l) => {
            const san = pvToSan(fen, l.pv, level === "master" ? 14 : level === "advanced" ? 10 : 4);
            if (!san.length) return null;
            return (
              <li key={l.multipv} className="line">
                <span className="line-score" data-side={l.score.type === "mate" ? (l.score.value > 0 ? "white" : "black") : l.score.value >= 0 ? "white" : "black"}>
                  {formatScore(l.score, t.locale)}
                </span>
                <button type="button" className="line-moves" onClick={() => onPlay(l.pv[0])}>
                  <span className="line-num">{numberFor(fen)}</span> {san.join(" ")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
