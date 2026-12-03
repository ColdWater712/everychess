"use client";

import { Camera, LoaderCircle, LogOut, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "./Avatar";
import { ApiError, api, type Dashboard as Data } from "@/lib/api";
import { AVATAR_ACCEPT, prepareAvatar } from "@/lib/avatar";
import type { Dict } from "@/lib/i18n";
import { GLYPH } from "@/lib/review";
import { setUser, useUser } from "@/lib/user";

const CLASSES = [
  "best",
  "excellent",
  "good",
  "inaccuracy",
  "mistake",
  "blunder",
] as const;
const WEEKS = 26;

type Point = { at: string; value: number };

/** One series over time: muted grid, an accent line with a soft area under it, the last value marked. */
function LineChart({
  points,
  label,
  t,
  unit = "",
  floor,
  ceil,
}: {
  points: Point[];
  label: string;
  t: Dict;
  unit?: string;
  floor?: number;
  ceil?: number;
}) {
  const w = 640;
  const h = 190;
  const pad = { l: 60, r: 14, t: 16, b: 30 };
  const values = points.map((p) => p.value);
  const step = unit ? 10 : 50;
  let lo = Math.floor((Math.min(...values) - step / 2) / step) * step;
  let hi = Math.ceil((Math.max(...values) + step / 2) / step) * step;
  if (floor !== undefined) lo = Math.max(floor, lo);
  if (ceil !== undefined) hi = Math.min(ceil, hi);
  const x = (i: number) =>
    pad.l + (i / Math.max(1, points.length - 1)) * (w - pad.l - pad.r);
  const y = (v: number) =>
    pad.t + (1 - (v - lo) / (hi - lo || 1)) * (h - pad.t - pad.b);
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const line = points
    .map(
      (p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`,
    )
    .join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${h - pad.b} L${x(0).toFixed(1)},${h - pad.b} Z`;
  const first = points[0];
  const last = points[points.length - 1];
  const date = (s: string) =>
    new Date(s).toLocaleDateString(t.locale, {
      day: "numeric",
      month: "short",
    });
  return (
    <figure className="chart">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${label}: ${first.value}${unit} → ${last.value}${unit}`}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line
              x1={pad.l}
              x2={w - pad.r}
              y1={y(v)}
              y2={y(v)}
              className="chart-grid"
            />
            <text
              x={pad.l - 8}
              y={y(v) + 4}
              className="chart-label"
              textAnchor="end"
            >
              {v}
              {unit}
            </text>
          </g>
        ))}
        <path d={area} className="chart-area" />
        <path d={line} className="chart-line" />
        <circle
          cx={x(points.length - 1)}
          cy={y(last.value)}
          r={4}
          className="chart-dot"
        />
        <text x={pad.l} y={h - 6} className="chart-label">
          {date(first.at)}
        </text>
        <text x={w - pad.r} y={h - 6} className="chart-label" textAnchor="end">
          {date(last.at)}
        </text>
      </svg>
    </figure>
  );
}

/** Wins, draws and losses as a ring, with the share of wins in the middle and a legend that carries the numbers. */
function ResultsDonut({ r, t }: { r: Data["results"]; t: Dict }) {
  const s = t.stats;
  const total = r.win + r.draw + r.loss;
  if (!total) return <p className="verdict-note">{s.noResults}</p>;
  const w = (r.win / total) * 100;
  const d = (r.draw / total) * 100;
  const pct = Math.round(w);
  const rows = [
    { key: "win", label: s.win, n: r.win },
    { key: "draw", label: s.draw, n: r.draw },
    { key: "loss", label: s.loss, n: r.loss },
  ];
  return (
    <div className="donut-wrap">
      <div
        className="donut"
        role="img"
        aria-label={s.resultsLabel(r.win, r.draw, r.loss)}
        style={{ "--w": `${w}%`, "--d": `${w + d}%` } as React.CSSProperties}
      >
        <span className="donut-center" aria-hidden="true">
          <span className="donut-value mono">{pct}%</span>
          <span className="donut-caption">{s.winRate}</span>
        </span>
      </div>
      <ul className="legend" aria-hidden="true">
        {rows.map((x) => (
          <li key={x.key}>
            <span className="legend-dot" data-result={x.key} />
            <span>{x.label}</span>
            <span className="mono legend-n">{x.n}</span>
            <span className="mono legend-pct">
              {Math.round((x.n / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Twelve weeks of activity, one square per day, Monday on top; the shade says how much. */
function ActivityGrid({ days, t }: { days: Data["activity"]; t: Dict }) {
  const s = t.stats;
  const counts = new Map(days.map((d) => [d.day, d.count]));
  const today = new Date();
  const utc = (dt: Date) => dt.toISOString().slice(0, 10);
  // Start on the Monday WEEKS-1 weeks before this week's Monday
  const start = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  start.setUTCDate(
    start.getUTCDate() - ((start.getUTCDay() + 6) % 7) - (WEEKS - 1) * 7,
  );
  const cells: { day: string; n: number; future: boolean }[] = [];
  for (let i = 0; i < WEEKS * 7; i++) {
    const dt = new Date(start);
    dt.setUTCDate(start.getUTCDate() + i);
    cells.push({
      day: utc(dt),
      n: counts.get(utc(dt)) ?? 0,
      future: dt > today,
    });
  }
  const max = Math.max(1, ...cells.map((c) => c.n));
  const level = (n: number) =>
    n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4));
  const total = days.reduce((a, d) => a + d.count, 0);
  const fmt = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString(t.locale, {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  return (
    <figure
      className="heat"
      aria-label={`${s.activity}: ${s.activityTotal(total)}`}
      role="img"
    >
      <div className="heat-grid" aria-hidden="true">
        {cells.map((c) => (
          <span
            key={c.day}
            className="heat-cell"
            data-level={c.future ? undefined : level(c.n)}
            data-future={c.future || undefined}
            title={c.future ? undefined : s.activityDay(c.n, fmt(c.day))}
          />
        ))}
      </div>
      <figcaption className="heat-foot" aria-hidden="true">
        <span className="mono">{s.activityTotal(total)}</span>
        <span className="heat-scale">
          {s.less}
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className="heat-cell" data-level={l} />
          ))}
          {s.more}
        </span>
      </figcaption>
    </figure>
  );
}

/** The account summary on the profile page: who, the key figures, and charts of results, accuracy and activity. */
export function AccountOverview({ t }: { t: Dict }) {
  const d = t.dashboard;
  const s = t.stats;
  const router = useRouter();
  const { user } = useUser();
  const [data, setData] = useState<Data | null | "error">(null);
  const [photo, setPhoto] = useState<{
    busy: boolean;
    note: string | null;
    error: string | null;
  }>({ busy: false, note: null, error: null });
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api.dashboard().then(
        (r) => {
          if (!live) return;
          setData(r);
          // Linked games are still arriving or being analysed: check again until the numbers settle.
          if (r.linked_syncing || r.analysing > 0) timer = setTimeout(load, 15000);
        },
        () => live && setData("error"),
      );
    load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // Reload when the account or its linked names change, not on every profile edit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.lichess_username, user?.chesscom_username]);

  async function signOut() {
    try {
      await api.logout();
    } catch {}
    setUser(null);
    router.push("/");
  }

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhoto({ busy: true, note: null, error: null });
    try {
      const u = await api.setAvatar(await prepareAvatar(file));
      setUser(u);
      setPhoto({ busy: false, note: s.photoSaved, error: null });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "error";
      setPhoto({
        busy: false,
        note: null,
        error: t.account.errors[code] ?? s.photoError,
      });
    }
  }

  async function removePhoto() {
    setPhoto({ busy: true, note: null, error: null });
    try {
      setUser(await api.removeAvatar());
      setPhoto({ busy: false, note: s.photoRemoved, error: null });
    } catch {
      setPhoto({ busy: false, note: null, error: s.photoError });
    }
  }

  if (!user) return null;
  const ready = data && data !== "error" ? data : null;
  const totalMoves = ready
    ? CLASSES.reduce((n, c) => n + ready.moves.counts[c], 0)
    : 0;
  const since = user.created_at
    ? new Date(user.created_at).toLocaleDateString(t.locale, {
        month: "long",
        year: "numeric",
      })
    : null;
  const linked = [
    user.lichess_username && {
      label: "Lichess",
      name: user.lichess_username,
      href: `https://lichess.org/@/${encodeURIComponent(user.lichess_username)}`,
    },
    user.chesscom_username && {
      label: "Chess.com",
      name: user.chesscom_username,
      href: `https://www.chess.com/member/${encodeURIComponent(user.chesscom_username)}`,
    },
  ].filter(Boolean) as { label: string; name: string; href: string }[];
  const topOnline = ready
    ? [...ready.online].sort(
        (a, b) => b.games - a.games || b.rating - a.rating,
      )[0]
    : null;
  const maxOpening = ready
    ? Math.max(1, ...ready.openings.map((o) => o.games))
    : 1;
  const onlineScale = ready
    ? {
        lo: Math.min(...ready.online.map((o) => o.rating)) - 200,
        hi: Math.max(...ready.online.map((o) => o.rating)) + 100,
      }
    : { lo: 0, hi: 1 };

  return (
    <>
      <section className="pf-hero" aria-labelledby="pf-name">
        <div className="pf-photo">
          <Avatar
            name={user.display_name}
            url={user.avatar_url}
            size={104}
            alt={s.photoOf(user.display_name)}
          />
          <button
            type="button"
            className="pf-photo-btn"
            onClick={() => fileInput.current?.click()}
            disabled={photo.busy}
            tabIndex={-1}
            aria-hidden="true"
            title={user.avatar_url ? s.changePhoto : s.addPhoto}
          >
            {photo.busy ? (
              <LoaderCircle className="spin" size={16} aria-hidden="true" />
            ) : (
              <Camera size={16} aria-hidden="true" />
            )}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={AVATAR_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={onPhoto}
          />
        </div>
        <div className="pf-who">
          <h1 id="pf-name" className="pf-name">
            {user.display_name}
          </h1>
          <p className="verdict-note">
            {user.email}
            {since && ` · ${s.memberSince(since)}`}
          </p>
          <div className="pf-chips">
            <span className="pf-chip">{t.levels[user.level]}</span>
            {linked.map((l) => (
              <a
                key={l.label}
                className="pf-chip pf-chip-link"
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {l.label}: {l.name}
              </a>
            ))}
          </div>
          <div className="pf-photo-actions">
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => fileInput.current?.click()}
              disabled={photo.busy}
            >
              <Camera size={14} aria-hidden="true" />{" "}
              {user.avatar_url ? s.changePhoto : s.addPhoto}
            </button>
            {user.avatar_url && (
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={removePhoto}
                disabled={photo.busy}
              >
                <Trash2 size={14} aria-hidden="true" /> {s.removePhoto}
              </button>
            )}
            <span className="verdict-note" role="status">
              {photo.busy ? s.photoBusy : photo.note}
            </span>
          </div>
          {photo.error && (
            <p className="field-error" role="alert">
              {photo.error}
            </p>
          )}
        </div>
        <button
          type="button"
          className="btn btn-quiet btn-sm pf-signout"
          onClick={signOut}
        >
          <LogOut size={14} aria-hidden="true" /> {d.signOut}
        </button>
      </section>

      {data === "error" && <p className="field-error">{t.games.failed}</p>}
      {!data && <LoaderCircle className="spin" size={18} aria-hidden="true" />}

      {ready && (
        <>
          <section className="stats pf-stats" aria-label={d.title}>
            <div className="stat">
              <p className="stat-label">{d.puzzleRating}</p>
              <p className="stat-value mono">{ready.puzzles.rating}</p>
              <p className="stat-note">
                {d.puzzleBest(ready.puzzles.best)} ·{" "}
                {d.puzzlesSolved(ready.puzzles.solved, ready.puzzles.attempts)}
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">{s.online}</p>
              <p className="stat-value mono">
                {topOnline ? topOnline.rating : "–"}
              </p>
              <p className="stat-note">
                {topOnline && topOnline.games
                  ? `${t.play.categories[topOnline.category] ?? topOnline.category} · ${s.gamesN(topOnline.games)}`
                  : s.noOnline}
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">{d.accuracy}</p>
              <p className="stat-value mono">
                {ready.moves.accuracy !== null
                  ? `${ready.moves.accuracy.toLocaleString(t.locale)}%`
                  : "–"}
              </p>
              <p className="stat-note" role="status">
                {ready.linked_syncing ? s.importing : ready.analysing > 0 ? s.analysingN(ready.analysing) : d.accuracyHint(ready.moves.games)}
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">{d.games}</p>
              <p className="stat-value mono">{ready.games}</p>
              <p className="stat-note">
                {d.analysed}: {ready.analysed} · {d.ai}:{" "}
                {d.aiUsed(ready.explanations_today, ready.explanation_quota)}
              </p>
            </div>
          </section>

          <div className="pf-grid">
            <section className="panel" aria-labelledby="pf-results">
              <h2 id="pf-results" className="panel-title">
                {s.results}
              </h2>
              <ResultsDonut r={ready.results} t={t} />
              <p className="verdict-note">{s.resultsHint}</p>
            </section>

            <section className="panel pf-wide" aria-labelledby="pf-rating">
              <h2 id="pf-rating" className="panel-title">
                {d.ratingHistory}
              </h2>
              {ready.puzzles.history.length >= 2 ? (
                <LineChart
                  points={ready.puzzles.history.map((p) => ({
                    at: p.at,
                    value: p.rating,
                  }))}
                  label={d.ratingHistory}
                  t={t}
                />
              ) : (
                <p className="verdict-note">{d.noHistory}</p>
              )}
            </section>

            <section className="panel pf-wide" aria-labelledby="pf-activity">
              <h2 id="pf-activity" className="panel-title">
                {s.activity}
              </h2>
              <ActivityGrid days={ready.activity} t={t} />
              <p className="verdict-note">{s.activityHint}</p>
            </section>

            <section className="panel" aria-labelledby="pf-online">
              <h2 id="pf-online" className="panel-title">
                {s.online}
              </h2>
              <ul className="rating-bars">
                {ready.online.map((o) => {
                  const n = o.win + o.draw + o.loss;
                  return (
                    <li key={o.category}>
                      <span className="rating-bars-name">
                        {t.play.categories[o.category] ?? o.category}
                      </span>
                      <span className="class-track">
                        <span
                          className="class-fill rating-fill"
                          style={{
                            width: `${((o.rating - onlineScale.lo) / (onlineScale.hi - onlineScale.lo || 1)) * 100}%`,
                          }}
                        />
                      </span>
                      <span className="mono rating-bars-value">{o.rating}</span>
                      <span className="verdict-note rating-bars-games">
                        {s.gamesN(o.games)}
                        {n > 0 && ` · ${o.win}/${o.draw}/${o.loss}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="panel" aria-labelledby="pf-openings">
              <h2 id="pf-openings" className="panel-title">
                {s.openings}
              </h2>
              {ready.openings.length ? (
                <ul className="open-bars">
                  {ready.openings.map((o) => (
                    <li key={o.name}>
                      <Link
                        className="open-bars-row"
                        href={
                          o.slug
                            ? `/openings?o=${encodeURIComponent(o.slug)}`
                            : "/openings"
                        }
                      >
                        <span className="open-bars-name">
                          {o.eco && <span className="eco-chip">{o.eco}</span>}
                          <span className="open-bars-label">{o.name}</span>
                        </span>
                        <span className="class-track">
                          <span
                            className="class-fill"
                            style={{
                              width: `${(o.games / maxOpening) * 100}%`,
                            }}
                          />
                        </span>
                        <span className="mono class-count">{o.games}</span>
                        <span className="verdict-note open-bars-score">
                          {o.score !== null ? s.score(Math.round(o.score)) : ""}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="verdict-note">{s.noOpenings}</p>
              )}
            </section>

            <section className="panel pf-wide" aria-labelledby="pf-accuracy">
              <h2 id="pf-accuracy" className="panel-title">
                {s.accuracyTrend}
              </h2>
              {ready.accuracy_history.length >= 2 ? (
                <LineChart
                  points={ready.accuracy_history.map((p) => ({
                    at: p.at,
                    value: p.accuracy,
                  }))}
                  label={s.accuracyTrend}
                  t={t}
                  unit="%"
                  floor={0}
                  ceil={100}
                />
              ) : (
                <p className="verdict-note">{ready.linked_syncing || ready.analysing > 0 ? s.analysingSoon : s.noAccuracy}</p>
              )}
            </section>

            {totalMoves > 0 && (
              <section className="panel" aria-labelledby="pf-moves">
                <h2 id="pf-moves" className="panel-title">
                  {d.moves}
                </h2>
                {totalMoves ? (
                  <ul className="class-bars">
                    {CLASSES.map((c) => {
                      const n = ready.moves.counts[c];
                      return (
                        <li
                          key={c}
                          style={
                            {
                              "--class-color": `var(--c-${c})`,
                            } as React.CSSProperties
                          }
                        >
                          <span className="class-name">
                            {GLYPH[c] && (
                              <span
                                className="glyph"
                                data-class={c}
                                aria-hidden="true"
                              >
                                {GLYPH[c]}
                              </span>
                            )}
                            {t.classes[c]}
                          </span>
                          <span className="class-track">
                            <span
                              className="class-fill"
                              style={{ width: `${(n / totalMoves) * 100}%` }}
                            />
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
            )}

            <section
              className={`panel ${totalMoves > 0 ? "pf-wide" : "pf-full"}`}
              aria-labelledby="pf-recent"
            >
              <h2 id="pf-recent" className="panel-title">
                {d.recent}
              </h2>
              {ready.recent_games.length ? (
                <ul className="pg-list">
                  {ready.recent_games.map((g) => (
                    <li key={g.id}>
                      <Link
                        className="pg-row dash-game"
                        href={`/analysis?game=${g.id}`}
                      >
                        <span className="pg-players">
                          <span className="pg-name">{g.title}</span>
                          <span className="verdict-note">
                            {g.my_side
                              ? d.you(
                                  g.my_side === "white"
                                    ? t.puzzles.white
                                    : t.puzzles.black,
                                )
                              : `${g.white ?? "?"} – ${g.black ?? "?"}`}
                            {g.my_accuracy !== null &&
                              ` · ${g.my_accuracy.toLocaleString(t.locale)}%`}
                          </span>
                        </span>
                        <span className="pg-result mono">
                          {(g.result ?? "*").replaceAll("1/2", "½")}
                        </span>
                        <span className="verdict-note">
                          {g.analysis_status
                            ? t.account.status[g.analysis_status]
                            : ""}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="verdict-note">{d.noGames}</p>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
