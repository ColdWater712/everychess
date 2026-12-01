"use client";

import type { Score } from "@/lib/engine";
import { formatScore, whiteWinPercent } from "@/lib/review";

type Props = { score: Score | null; orientation: "white" | "black"; locale: string; label: string };

/** White's share of the bar is its winning chance; the number sits on the leading side. */
export function EvalBar({ score, orientation, locale, label }: Props) {
  const white = score ? whiteWinPercent(score) : 50;
  const text = score ? formatScore(score, locale) : "";
  const whiteLeads = white >= 50;
  return (
    <div
      className="evalbar"
      data-orientation={orientation}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white)}
      aria-valuetext={text || "—"}
    >
      <div className="evalbar-white" style={{ "--white": `${white}%` } as React.CSSProperties} />
      {text && (
        <span className="evalbar-text" data-side={whiteLeads ? "white" : "black"}>
          {text}
        </span>
      )}
    </div>
  );
}
