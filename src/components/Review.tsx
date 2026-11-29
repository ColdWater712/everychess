"use client";

import { LoaderCircle, Server } from "lucide-react";
import type { GameNode } from "@/lib/tree";
import { CLASS_ORDER, GLYPH, whiteWinPercent, type MoveReview, type PositionEval } from "@/lib/review";
import type { Dict } from "@/lib/i18n";

type Props = {
  line: GameNode[];
  evals: Record<string, PositionEval>;
  reviews: Record<string, MoveReview>;
  currentId: string;
  status: "idle" | "running" | "done";
  progress: { done: number; total: number };
  stale: boolean;
  onRun: () => void;
  onCancel: () => void;
  onSelect: (id: string) => void;
  /** Set when the shown result came from the server. */
  source?: { engine: string; depth: number };
  server: { status: "idle" | "queued" | "running"; done: number; total: number; depth: number };
  onServerRun: () => void;
  t: Dict;
};

const W = 600;
const H = 120;

function EvalGraph({ line, evals, reviews, currentId, onSelect, t }: Pick<Props, "line" | "evals" | "reviews" | "currentId" | "onSelect" | "t">) {
  const n = line.length;
  if (n < 2) return null;
  const x = (i: number) => (i / (n - 1)) * W;
  const y = (p: number) => H - (p / 100) * H;
  const pts = line.map((node, i) => {
    const e = evals[node.id];
    return { x: x(i), y: y(e ? whiteWinPercent(e.score) : 50), node };
  });
  const area = `M0 ${H} ` + pts.map((p) => `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ") + ` L${W} ${H} Z`;
  const stroke = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const ci = line.findIndex((nd) => nd.id === currentId);

  return (
    <svg
      className="graph"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={t.graphLabel}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const i = Math.round(((e.clientX - r.left) / r.width) * (n - 1));
        onSelect(line[Math.max(0, Math.min(n - 1, i))].id);
      }}
    >
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="graph-mid" />
      <path d={area} className="graph-area" />
      <path d={stroke} className="graph-line" />
      {ci >= 0 && <line x1={x(ci)} x2={x(ci)} y1="0" y2={H} className="graph-cursor" />}
      {pts.map((p) => {
        const c = reviews[p.node.id]?.classification;
        if (c !== "mistake" && c !== "blunder" && c !== "inaccuracy") return null;
        return <circle key={p.node.id} cx={p.x} cy={p.y} r="3.5" className="graph-dot" data-class={c} vectorEffect="non-scaling-stroke" />;
      })}
    </svg>
  );
}

function sideStats(line: GameNode[], reviews: Record<string, MoveReview>, white: boolean) {
  const moves = line.filter((n) => n.ply > 0 && (n.ply % 2 === 1) === white && reviews[n.id]);
  const counts = Object.fromEntries(CLASS_ORDER.map((c) => [c, 0])) as Record<string, number>;
  let acc = 0;
  for (const m of moves) {
    counts[reviews[m.id].classification]++;
    acc += reviews[m.id].accuracy;
  }
  return { counts, accuracy: moves.length ? acc / moves.length : null };
}

export function Review(props: Props) {
  const { line, reviews, status, progress, stale, onRun, onCancel, source, server, onServerRun, t } = props;
  const serverBusy = server.status !== "idle";
  const hasMoves = line.length > 1;
  const reviewed = Object.keys(reviews).length > 0;

  const shown = ["blunder", "mistake", "inaccuracy", "best"] as const;
  const sides = [
    { name: t.white, key: "w", ...sideStats(line, reviews, true) },
    { name: t.black, key: "b", ...sideStats(line, reviews, false) },
  ];
  return (
    <section className="review" aria-labelledby="review-title">
      <header className="review-head">
        <h2 id="review-title" className="review-title">
          {t.review}
        </h2>
        {serverBusy ? (
          <div className="review-progress">
            <LoaderCircle className="spin" size={16} aria-hidden="true" />
            <span aria-live="polite">{server.status === "queued" ? t.account.serverQueued : t.account.serverRunning(server.done, server.total)}</span>
            {server.status === "running" && <progress max={server.total} value={server.done} />}
          </div>
        ) : status === "running" ? (
          <div className="review-progress">
            <LoaderCircle className="spin" size={16} aria-hidden="true" />
            <span aria-live="polite">{t.reviewRunning(progress.done, progress.total)}</span>
            <progress max={progress.total} value={progress.done} />
            <button type="button" className="btn btn-quiet" onClick={onCancel}>
              {t.reviewCancel}
            </button>
          </div>
        ) : (
          hasMoves && (
            <div className="review-actions">
              <button type="button" className="btn btn-quiet" onClick={onServerRun}>
                <Server size={16} aria-hidden="true" />
                {t.account.serverRun(server.depth)}
              </button>
              <button type="button" className={reviewed && !stale ? "btn btn-quiet" : "btn btn-primary"} onClick={onRun}>
                {reviewed ? t.reviewAgain : t.reviewRun}
              </button>
            </div>
          )
        )}
      </header>

      {!hasMoves && <p className="review-note">{t.reviewNeedsMoves}</p>}
      {source && reviewed && <p className="review-note review-source">{t.account.serverDone(source.engine, source.depth)}</p>}
      {stale && status !== "running" && reviewed && <p className="review-note">{t.reviewStale}</p>}

      {hasMoves && (reviewed || status === "running") && <EvalGraph {...props} />}

      {reviewed && status !== "running" && (
        <div className="summary-wrap">
        <table className="summary">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">{t.moves}</span>
              </th>
              <th scope="col">{t.accuracy}</th>
              {shown.map((c) => (
                <th scope="col" key={c}>
                  {GLYPH[c] && (
                    <span className="glyph" data-class={c} aria-hidden="true">
                      {GLYPH[c]}
                    </span>
                  )}{" "}
                  <span className={GLYPH[c] ? "class-label" : undefined}>{t.classes[c]}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sides.map((s) => (
              <tr key={s.key}>
                <th scope="row">
                  <span className="side-chip" data-side={s.key} aria-hidden="true" />
                  {s.name}
                </th>
                <td className="num">{s.accuracy == null ? "–" : `${Math.round(s.accuracy)}%`}</td>
                {shown.map((c) => (
                  <td className="num" key={c} data-zero={s.counts[c] === 0 || undefined}>
                    {s.counts[c]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}
