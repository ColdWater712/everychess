"use client";

import { BookOpen, EyeOff, LoaderCircle, LogIn, LogOut, Puzzle, Settings, SquarePlus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Topbar } from "./Topbar";
import { api, type Dashboard as Data } from "@/lib/api";
import { DICTS, type Dict } from "@/lib/i18n";
import { GLYPH } from "@/lib/review";
import { useSharedSettings } from "@/lib/settings";
import { setUser, useUser } from "@/lib/user";

const CLASSES = ["best", "excellent", "good", "inaccuracy", "mistake", "blunder"] as const;

/** Puzzle rating over the last attempts: one line, muted grid, the accent for the series. */
function RatingChart({ points, t }: { points: { at: string; rating: number }[]; t: Dict }) {
  if (points.length < 2) return <p className="verdict-note">{t.dashboard.noHistory}</p>;
  const w = 640;
  const h = 180;
  const pad = { l: 44, r: 12, t: 12, b: 24 };
  const values = points.map((p) => p.rating);
  const lo = Math.floor((Math.min(...values) - 20) / 50) * 50;
  const hi = Math.ceil((Math.max(...values) + 20) / 50) * 50;
  const x = (i: number) => pad.l + (i / (points.length - 1)) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (h - pad.t - pad.b);
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.rating).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${t.dashboard.ratingHistory}: ${points[0].rating} → ${last.rating}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="chart-grid" />
            <text x={pad.l - 8} y={y(v) + 4} className="chart-label" textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        <path d={d} className="chart-line" />
        <circle cx={x(points.length - 1)} cy={y(last.rating)} r={4} className="chart-dot" />
        <text x={pad.l} y={h - 6} className="chart-label">
          {new Date(points[0].at).toLocaleDateString(t.locale, { day: "numeric", month: "short" })}
        </text>
        <text x={w - pad.r} y={h - 6} className="chart-label" textAnchor="end">
          {new Date(last.at).toLocaleDateString(t.locale, { day: "numeric", month: "short" })}
        </text>
      </svg>
    </figure>
  );
}

export function Dashboard() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const d = t.dashboard;
  const router = useRouter();
  const { status, user } = useUser();
  const [data, setData] = useState<Data | null | "error">(null);

  useEffect(() => {
    if (!user) return;
    let live = true;
    api.dashboard().then(
      (r) => live && setData(r),
      () => live && setData("error"),
    );
    return () => {
      live = false;
    };
  }, [user]);

  async function signOut() {
    try {
      await api.logout();
    } catch {}
    setUser(null);
    router.push("/");
  }

  const totalMoves = data && data !== "error" ? CLASSES.reduce((n, c) => n + data.moves.counts[c], 0) : 0;

  return (
    <>
      <Topbar t={t} current="dashboard" lang={settings.lang} onLang={(l) => update({ lang: l })} skipTo="#dashboard" skipLabel={t.skip} />
      <main className="page" id="dashboard" tabIndex={-1}>
        <header className="page-head dash-head">
          <div>
            <h1 className="families-title">{d.title}</h1>
            {user && <p className="verdict-note">{user.display_name}</p>}
          </div>
          {user && (
            <div className="bf-row">
              <Link className="btn btn-quiet btn-sm" href="/profile">
                <Settings size={14} aria-hidden="true" /> {d.settings}
              </Link>
              <button type="button" className="btn btn-quiet btn-sm" onClick={signOut}>
                <LogOut size={14} aria-hidden="true" /> {d.signOut}
              </button>
            </div>
          )}
        </header>

        {status === "loading" && <LoaderCircle className="spin" size={18} aria-hidden="true" />}

        {status === "ready" && !user && (
          <section className="panel">
            <p>{d.signedOut}</p>
            <div className="bf-row">
              <Link className="btn btn-primary" href="/login?next=/dashboard">
                <LogIn size={16} aria-hidden="true" /> {t.account.signIn}
              </Link>
              <Link className="btn btn-quiet" href="/register?next=/dashboard">
                <UserPlus size={16} aria-hidden="true" /> {t.account.signUp}
              </Link>
            </div>
          </section>
        )}

        {user && data === "error" && <p className="field-error">{t.games.failed}</p>}
        {user && !data && <LoaderCircle className="spin" size={18} aria-hidden="true" />}

        {user && data && data !== "error" && (
          <>
            <section className="stats" aria-label={d.title}>
              <div className="stat">
                <p className="stat-label">{d.games}</p>
                <p className="stat-value mono">{data.games}</p>
                <p className="stat-note">
                  {d.analysed}: {data.analysed}
                </p>
              </div>
              <div className="stat">
                <p className="stat-label">{d.accuracy}</p>
                <p className="stat-value mono">{data.moves.accuracy !== null ? `${data.moves.accuracy.toLocaleString(t.locale)}%` : "–"}</p>
                <p className="stat-note">{d.accuracyHint(data.moves.games)}</p>
              </div>
              <div className="stat">
                <p className="stat-label">{d.puzzleRating}</p>
                <p className="stat-value mono">{data.puzzles.rating}</p>
                <p className="stat-note">
                  {d.puzzleBest(data.puzzles.best)} · {d.puzzlesSolved(data.puzzles.solved, data.puzzles.attempts)}
                </p>
              </div>
              <div className="stat">
                <p className="stat-label">{d.ai}</p>
                <p className="stat-value mono">{d.aiUsed(data.explanations_today, data.explanation_quota)}</p>
                <p className="stat-note">{d.puzzles30(data.puzzles.last_30_days)}</p>
              </div>
            </section>

            <section className="panel" aria-labelledby="dash-chart">
              <h2 id="dash-chart" className="panel-title">
                {d.ratingHistory}
              </h2>
              <RatingChart points={data.puzzles.history} t={t} />
            </section>

            <div className="dash-grid">
              <section className="panel" aria-labelledby="dash-recent">
                <h2 id="dash-recent" className="panel-title">
                  {d.recent}
                </h2>
                {data.recent_games.length ? (
                  <ul className="pg-list">
                    {data.recent_games.map((g) => (
                      <li key={g.id}>
                        <Link className="pg-row dash-game" href={`/?game=${g.id}`}>
                          <span className="pg-players">
                            <span className="pg-name">{g.title}</span>
                            <span className="verdict-note">
                              {g.my_side ? d.you(g.my_side === "white" ? t.puzzles.white : t.puzzles.black) : `${g.white ?? "?"} – ${g.black ?? "?"}`}
                              {g.my_accuracy !== null && ` · ${g.my_accuracy.toLocaleString(t.locale)}%`}
                            </span>
                          </span>
                          <span className="pg-result mono">{(g.result ?? "*").replaceAll("1/2", "½")}</span>
                          <span className="verdict-note">{g.analysis_status ? t.account.status[g.analysis_status] : ""}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="verdict-note">{d.noGames}</p>
                )}
              </section>

              <section className="panel" aria-labelledby="dash-moves">
                <h2 id="dash-moves" className="panel-title">
                  {d.moves}
                </h2>
                {totalMoves ? (
                  <ul className="class-bars">
                    {CLASSES.map((c) => {
                      const n = data.moves.counts[c];
                      return (
                        <li key={c} style={{ "--class-color": `var(--c-${c})` } as React.CSSProperties}>
                          <span className="class-name">
                            {GLYPH[c] && (
                              <span className="glyph" data-class={c} aria-hidden="true">
                                {GLYPH[c]}
                              </span>
                            )}
                            {t.classes[c]}
                          </span>
                          <span className="class-track">
                            <span className="class-fill" style={{ width: `${(n / totalMoves) * 100}%` }} />
                          </span>
                          <span className="mono class-count">{n}</span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="verdict-note">{d.accuracyHint(0)}</p>
                )}
              </section>
            </div>

            <section className="games-section" aria-labelledby="dash-next">
              <h2 id="dash-next" className="section-title">
                {d.next}
              </h2>
              <ul className="next-links">
                <li>
                  <Link href="/puzzles">
                    <Puzzle size={16} aria-hidden="true" /> {d.nextPuzzles}
                  </Link>
                </li>
                <li>
                  <Link href="/openings/guide">
                    <BookOpen size={16} aria-hidden="true" /> {d.nextGuide}
                  </Link>
                </li>
                <li>
                  <Link href="/">
                    <SquarePlus size={16} aria-hidden="true" /> {d.nextAnalysis}
                  </Link>
                </li>
                <li>
                  <Link href="/blindfold">
                    <EyeOff size={16} aria-hidden="true" /> {d.nextBlindfold}
                  </Link>
                </li>
              </ul>
            </section>
          </>
        )}
      </main>
    </>
  );
}
