"use client";

import { Chess } from "chess.js";
import { ArrowUpDown, ChevronLeft, ChevronsLeft, LoaderCircle, MessageSquareText, Search, SquareArrowOutUpRight } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Board } from "./Board";
import { EvalBar } from "./EvalBar";
import { Topbar } from "./Topbar";
import { ExplorerPanel, GameList } from "./ProGames";
import { OpeningTabs } from "./OpeningGuide";
import { SectionCoach } from "./CoachPicker";
import Link from "next/link";
import { verbalScore } from "./EnginePanel";
import { ApiError, api, type OpeningExplanation, type ProGame } from "@/lib/api";
import { DICTS } from "@/lib/i18n";
import { ancestry, continuations, identify, loadRepertoire, numbered, search, type Opening, type Repertoire } from "@/lib/openings";
import { formatScore } from "@/lib/review";
import { useSharedSettings } from "@/lib/settings";

const ECO_VOLUMES = ["A", "B", "C", "D", "E"] as const;

function replay(san: string[]) {
  const c = new Chess();
  let last: string | null = null;
  for (const s of san) {
    const m = c.move(s);
    last = m.from + m.to + (m.promotion ?? "");
  }
  return { fen: c.fen(), last };
}

export function Openings() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const o = t.openings;
  const params = useSearchParams();
  const router = useRouter();

  const [rep, setRep] = useState<Repertoire | null>(null);
  const [failed, setFailed] = useState(false);
  const [line, setLine] = useState<string[] | null>(null);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [explanations, setExplanations] = useState<Record<string, OpeningExplanation | "error">>({});
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [variationGames, setVariationGames] = useState<Record<string, ProGame[] | "error">>({});

  useEffect(() => {
    loadRepertoire().then(setRep, () => setFailed(true));
    api.me().then(
      () => setSignedIn(true),
      () => {},
    );
  }, []);

  // The line comes from ?o=<slug> until the user plays a move
  const fromUrl = useMemo(() => {
    const slug = params.get("o");
    return (slug && rep?.bySlug.get(slug)?.san) || [];
  }, [params, rep]);
  const san = line ?? fromUrl;
  const { fen, last } = useMemo(() => replay(san), [san]);
  const found = rep ? identify(rep, san) : null;
  const current: Opening | null = found?.opening ?? null;
  const next = useMemo(() => (rep ? continuations(rep, san) : []), [rep, san]);
  const results = useMemo(() => (rep ? search(rep, deferredQuery) : []), [rep, deferredQuery]);

  function go(nextLine: string[]) {
    setLine(nextLine);
    setAskError(null);
    const named = rep ? identify(rep, nextLine) : null;
    const slug = named?.exact ? named.opening.slug : null;
    router.replace(slug ? `/openings?o=${slug}` : "/openings", { scroll: false });
  }

  const key = current ? `${current.slug}:${settings.lang}:${settings.level}` : "";
  const explanation = key ? explanations[key] : undefined;
  useEffect(() => {
    if (!current || explanations[key]) return;
    let live = true;
    api.openingExplanation(current.slug, settings.lang, settings.level).then(
      (e) => live && setExplanations((m) => ({ ...m, [key]: e })),
      () => live && setExplanations((m) => ({ ...m, [key]: "error" })),
    );
    return () => {
      live = false;
    };
  }, [current, key, explanations, settings.lang, settings.level]);

  const exactSlug = current && found?.exact ? current.slug : null;
  useEffect(() => {
    if (!exactSlug || variationGames[exactSlug]) return;
    let live = true;
    api.proGames({ opening: exactSlug, limit: 5 }).then(
      (r) => live && setVariationGames((m) => ({ ...m, [exactSlug]: r.games })),
      () => live && setVariationGames((m) => ({ ...m, [exactSlug]: "error" })),
    );
    return () => {
      live = false;
    };
  }, [exactSlug, variationGames]);
  const gamesHere = exactSlug ? variationGames[exactSlug] : undefined;

  async function askAi() {
    if (!current) return;
    setAsking(true);
    setAskError(null);
    try {
      const e = await api.generateOpeningExplanation(current.slug, settings.lang, settings.level);
      setExplanations((m) => ({ ...m, [key]: e }));
      if (e.source !== "ai") setAskError(t.account.errors.error);
    } catch (e) {
      setAskError(t.account.errors[e instanceof ApiError ? e.code : "error"] ?? t.account.errors.error);
    } finally {
      setAsking(false);
    }
  }

  function openInAnalysis() {
    const c = new Chess();
    san.forEach((s) => c.move(s));
    if (current) {
      c.setHeader("Opening", current.name);
      c.setHeader("ECO", current.eco);
    }
    localStorage.setItem("ec:pgn", c.pgn());
    localStorage.removeItem("ec:saved");
    router.push("/analysis");
  }

  function play(m: { from: string; to: string; promotion?: string }) {
    const c = new Chess(fen);
    try {
      const mv = c.move(m);
      go([...san, mv.san]);
    } catch {}
  }

  // Breadcrumb: each step named by its own variation, consecutive repeats dropped
  const chain = (rep && current ? ancestry(rep, current) : [])
    .map((c) => ({ c, label: c.variation || c.family }))
    .filter((x, i, all) => i === 0 || x.label !== all[i - 1].label);
  const score = current && found?.exact ? current.score : null;

  return (
    <>
      <Topbar
        t={t}
        current="openings"
        lang={settings.lang}
        onLang={(l) => update({ lang: l })}
        skipTo="#board"
        skipLabel={t.skip}
      />
      <OpeningTabs current="repertoire" slug={found?.exact ? current?.slug ?? null : null} t={t} />
      <main className="workspace" id="board" tabIndex={-1}>
        <h1 className="sr-only">{o.title}</h1>
        <div className="stage">
          <EvalBar score={score} orientation={orientation} locale={t.locale} label={t.engine} />
          <div className="board-col">
            <div className="opening-head">
              {current ? (
                <>
                  <span className="eco-chip">{current.eco}</span>
                  <h2 className="opening-name">{found?.exact ? current.name : o.leavesBook(current.name)}</h2>
                </>
              ) : (
                <h2 className="opening-name">{san.length ? o.unnamed : o.start}</h2>
              )}
            </div>
            <Board fen={fen} orientation={orientation} lastMove={last} arrows={[]} onMove={play} t={t} />
            <div className="controls" role="toolbar" aria-label={o.moves}>
              <button type="button" className="icon-btn" aria-label={o.reset} title={o.reset} onClick={() => go([])} disabled={!san.length}>
                <ChevronsLeft size={18} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn" aria-label={o.back} title={o.back} onClick={() => go(san.slice(0, -1))} disabled={!san.length}>
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={t.flip}
                title={t.flip}
                onClick={() => setOrientation(orientation === "white" ? "black" : "white")}
              >
                <ArrowUpDown size={18} aria-hidden="true" />
              </button>
              <span className="controls-gap" />
              <button type="button" className="btn btn-quiet btn-sm" onClick={openInAnalysis} disabled={!san.length}>
                <SquareArrowOutUpRight size={14} aria-hidden="true" /> {o.openInAnalysis}
              </button>
            </div>
          </div>
        </div>

        <div className="side side-scroll">
          <section className="panel opening-search" aria-label={o.search}>
            <label className="search-field">
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">{o.search}</span>
              <input type="search" placeholder={o.search} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" spellCheck={false} />
            </label>
            {deferredQuery.trim() && (
              <>
                <p className="verdict-note" role="status">
                  {o.results(results.length)}
                </p>
                <ul className="opening-results">
                  {results.map((r) => (
                    <li key={r.slug}>
                      <button
                        type="button"
                        className="opening-row"
                        onClick={() => {
                          go(r.san);
                          setQuery("");
                        }}
                      >
                        <span className="eco-chip">{r.eco}</span>
                        <span className="opening-row-name">{r.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {!rep && (
            <section className="panel">
              <p className="engine-note">
                {failed ? (
                  <span className="engine-error">{o.loadFailed}</span>
                ) : (
                  <>
                    <LoaderCircle className="spin" size={16} aria-hidden="true" /> {o.loading}
                  </>
                )}
              </p>
            </section>
          )}

          {rep && (
            <section className="panel opening-info" aria-labelledby="opening-moves">
              {chain.length > 1 && (
                <nav aria-label={t.openings.families} className="crumbs">
                  <ol>
                    {chain.map(({ c, label }, i) => (
                      <li key={c.slug}>
                        {i === chain.length - 1 && found?.exact ? (
                          <span aria-current="page">{label}</span>
                        ) : (
                          <button type="button" onClick={() => go(c.san)}>
                            {label}
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
              <h3 id="opening-moves" className="panel-label">
                {o.moves}
              </h3>
              {san.length ? (
                <p className="opening-moves">
                  {san.map((m, i) => (
                    <button key={i} type="button" className="opening-move" aria-current={i === san.length - 1 ? "step" : undefined} onClick={() => go(san.slice(0, i + 1))}>
                      {i % 2 === 0 && <span className="opening-move-no">{i / 2 + 1}.</span>}
                      {m}
                    </button>
                  ))}
                </p>
              ) : (
                <p className="verdict-note">{o.start}</p>
              )}
              {score && (
                <div className="opening-engine">
                  <span className="engine-title">{o.engine}</span>
                  <span className="opening-verbal">{verbalScore(score, t)}</span>
                  <span className="engine-score opening-score">{formatScore(score, t.locale)}</span>
                </div>
              )}
              {explanation && explanation !== "error" && explanation.engine && found?.exact && (
                <p className="verdict-note">
                  {t.explain.line}: <span className="mono">{numbered(explanation.engine.best_line.slice(0, 6), san.length + 1)}</span>
                </p>
              )}
            </section>
          )}

          {current && (
            <section className="panel" aria-labelledby="opening-expl">
              <h3 id="opening-expl" className="panel-label">
                {o.explanation}
              </h3>
              <SectionCoach id="opening" lang={settings.lang} label={t.coach.fixed} />
              {!explanation && (
                <p className="engine-note">
                  <LoaderCircle className="spin" size={16} aria-hidden="true" /> {t.explain.asking}
                </p>
              )}
              {explanation === "error" && <p className="verdict-note">{o.explainFailed}</p>}
              {explanation && explanation !== "error" && (
                <div className="explain explain-flat" aria-live="polite">
                  <p className="explain-summary">{explanation.summary}</p>
                  {explanation.explanation && <p className="explain-body">{explanation.explanation}</p>}
                  <p className="explain-lesson">
                    <span className="explain-lesson-label">{t.explain.lesson}</span> {explanation.lesson}
                  </p>
                  <p className="verdict-note">{explanation.source === "ai" ? t.explain.byAi : t.explain.byTemplate}</p>
                  {explanation.can_generate &&
                    (signedIn ? (
                      <button type="button" className="btn btn-quiet btn-sm" onClick={askAi} disabled={asking}>
                        {asking ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : <MessageSquareText size={14} aria-hidden="true" />}
                        {asking ? t.explain.asking : o.askAi}
                      </button>
                    ) : (
                      <p className="verdict-note">{o.askAiNeedsSignIn}</p>
                    ))}
                  {askError && (
                    <p className="field-error" role="alert">
                      {askError}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}

          {rep && (
            <section className="panel" aria-labelledby="opening-next">
              <h3 id="opening-next" className="panel-label">
                {o.next}
              </h3>
              {next.length ? (
                <ul className="opening-next">
                  {next.map((n) => (
                    <li key={n.move}>
                      <button type="button" className="opening-row" onClick={() => go([...san, n.move])}>
                        <span className="opening-next-move">{numbered([n.move], san.length + 1)}</span>
                        <span className="opening-row-name">{(n.named ?? n.openings[0]).variation || (n.named ?? n.openings[0]).name}</span>
                        <span className="opening-count">{n.openings.length}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="verdict-note">{o.nextEmpty}</p>
              )}
            </section>
          )}
          <ExplorerPanel fen={fen} onPlay={(m) => go([...san, m])} t={t} />

          {exactSlug && Array.isArray(gamesHere) && gamesHere.length > 0 && (
            <section className="panel" aria-labelledby="variation-games">
              <h3 id="variation-games" className="panel-label">
                {t.games.inOpening}
              </h3>
              <GameList games={gamesHere} t={t} />
              <Link className="crumbs-link" href={`/games?opening=${exactSlug}`}>
                {t.games.seeAll}
              </Link>
            </section>
          )}
        </div>

        {rep && (
          <section className="below families" aria-labelledby="families-title">
            <h2 id="families-title" className="families-title">
              {o.families}
            </h2>
            <p className="verdict-note">{o.intro(rep.all.length)}</p>
            <div className="families-grid">
              {ECO_VOLUMES.map((v) => (
                <div key={v} className="family-volume">
                  <h3 className="panel-label">
                    <span className="mono">{v}</span> {o.eco[v]}
                  </h3>
                  <ul>
                    {rep.families
                      .filter((f) => f.eco.startsWith(v))
                      .map((f) => (
                        <li key={f.name}>
                          <button type="button" className="family-link" onClick={() => go(f.root.san)} aria-current={current?.family === f.name ? "true" : undefined}>
                            <span>{f.name}</span>
                            <span className="opening-count">{f.count}</span>
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  );
}
