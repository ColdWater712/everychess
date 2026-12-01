"use client";

import { Chess } from "chess.js";
import { LoaderCircle, MessageSquareText, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Board } from "./Board";
import { Topbar } from "./Topbar";
import { SectionCoach } from "./CoachPicker";
import { ApiError, api, type OpeningGuide as Guide } from "@/lib/api";
import { DICTS, type Dict } from "@/lib/i18n";
import { loadRepertoire, numbered, search, type Repertoire } from "@/lib/openings";
import { useSharedSettings } from "@/lib/settings";

/** Repertoire and guide are two sub-sections of Openings. */
export function OpeningTabs({ current, slug, t }: { current: "repertoire" | "guide"; slug: string | null; t: Dict }) {
  const q = slug ? `?o=${slug}` : "";
  return (
    <nav className="subtabs" aria-label={t.navOpenings}>
      <Link href={`/openings${q}`} aria-current={current === "repertoire" ? "page" : undefined}>
        {t.openings.tabs.repertoire}
      </Link>
      <Link href={`/openings/guide${q}`} aria-current={current === "guide" ? "page" : undefined}>
        {t.openings.tabs.guide}
      </Link>
    </nav>
  );
}

export function OpeningGuide() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const o = t.openings;
  const gd = o.guide;
  const params = useSearchParams();
  const router = useRouter();
  const slug = params.get("o");

  const [rep, setRep] = useState<Repertoire | null>(null);
  const [side, setSide] = useState<"white" | "black">("white");
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [guides, setGuides] = useState<Record<string, Guide | "error">>({});
  const [signedIn, setSignedIn] = useState(false);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  useEffect(() => {
    loadRepertoire().then(setRep, () => {});
    api.me().then(
      () => setSignedIn(true),
      () => {},
    );
  }, []);

  const opening = slug && rep ? rep.bySlug.get(slug) ?? null : null;
  const fen = useMemo(() => {
    const c = new Chess();
    opening?.san.forEach((m) => c.move(m));
    return c.fen();
  }, [opening]);
  const results = useMemo(() => (rep ? search(rep, deferred) : []), [rep, deferred]);

  const key = opening ? `${opening.slug}:${settings.lang}:${settings.level}` : "";
  const guide = key ? guides[key] : undefined;
  useEffect(() => {
    if (!opening || guides[key]) return;
    let live = true;
    api.openingGuide(opening.slug, settings.lang, settings.level).then(
      (g) => live && setGuides((m) => ({ ...m, [key]: g })),
      () => live && setGuides((m) => ({ ...m, [key]: "error" })),
    );
    return () => {
      live = false;
    };
  }, [opening, key, guides, settings.lang, settings.level]);

  async function askAi() {
    if (!opening) return;
    setAsking(true);
    setAskError(null);
    try {
      const g = await api.generateOpeningGuide(opening.slug, settings.lang, settings.level);
      setGuides((m) => ({ ...m, [key]: g }));
      if (g.source !== "ai") setAskError(t.account.errors.error);
    } catch (e) {
      setAskError(t.account.errors[e instanceof ApiError ? e.code : "error"] ?? t.account.errors.error);
    } finally {
      setAsking(false);
    }
  }

  const sections = [
    ["plan", gd.plan],
    ["attack", gd.attack],
    ["defence", gd.defence],
    ["development", gd.development],
    ["pawn_structure", gd.pawns],
  ] as const;

  return (
    <>
      <Topbar t={t} current="openings" lang={settings.lang} onLang={(l) => update({ lang: l })} skipTo="#guide" skipLabel={t.skip} />
      <OpeningTabs current="guide" slug={slug} t={t} />
      <main className="workspace" id="guide" tabIndex={-1}>
        <h1 className="sr-only">{gd.title}</h1>
        <div className="stage stage-solo">
          <div className="board-col">
            <div className="opening-head">
              {opening ? (
                <>
                  <span className="eco-chip">{opening.eco}</span>
                  <h2 className="opening-name">{opening.name}</h2>
                </>
              ) : (
                <h2 className="opening-name">{gd.title}</h2>
              )}
            </div>
            <Board fen={fen} orientation={side} lastMove={null} arrows={[]} onMove={() => {}} t={t} />
            {opening && <p className="opening-moves guide-moves">{numbered(opening.san)}</p>}
          </div>
        </div>

        <div className="side side-scroll">
          <section className="panel opening-search" aria-label={o.search}>
            <label className="search-field">
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">{o.search}</span>
              <input type="search" placeholder={o.search} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" spellCheck={false} />
            </label>
            {deferred.trim() && (
              <ul className="opening-results">
                {results.map((r) => (
                  <li key={r.slug}>
                    <button
                      type="button"
                      className="opening-row"
                      onClick={() => {
                        setQuery("");
                        setAskError(null);
                        router.replace(`/openings/guide?o=${r.slug}`, { scroll: false });
                      }}
                    >
                      <span className="eco-chip">{r.eco}</span>
                      <span className="opening-row-name">{r.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {!opening && (
            <section className="panel">
              <p className="panel-title">{gd.title}</p>
              <p className="verdict-note">{gd.intro}</p>
              <p className="verdict-note">{gd.pick}</p>
            </section>
          )}

          {opening && (
            <section className="panel guide" aria-labelledby="guide-title" aria-live="polite">
              <div className="pz-rating-row">
                <h2 id="guide-title" className="panel-title">
                  {gd.title}
                </h2>
                <fieldset className="segmented">
                  <legend className="sr-only">{gd.playAs}</legend>
                  {(["white", "black"] as const).map((s) => (
                    <label key={s}>
                      <input type="radio" name="guide-side" checked={side === s} onChange={() => setSide(s)} />
                      <span>{s === "white" ? t.puzzles.white : t.puzzles.black}</span>
                    </label>
                  ))}
                </fieldset>
              </div>
              <SectionCoach id="opening" lang={settings.lang} label={t.coach.fixed} />
              {!guide && (
                <p className="engine-note">
                  <LoaderCircle className="spin" size={16} aria-hidden="true" /> {t.explain.asking}
                </p>
              )}
              {guide === "error" && <p className="verdict-note">{o.explainFailed}</p>}
              {guide && guide !== "error" && (
                <>
                  <div className="guide-block">
                    <h3 className="panel-label">{gd.overview}</h3>
                    <p>{guide.overview}</p>
                  </div>
                  {sections.map(([k, label]) => (
                    <div className="guide-block" key={k}>
                      <h3 className="panel-label">{label}</h3>
                      <p>{guide[side][k]}</p>
                    </div>
                  ))}
                  <div className="guide-block">
                    <h3 className="panel-label">{gd.typical}</h3>
                    <p>{guide.typical_play}</p>
                  </div>
                  <p className="verdict-note">
                    {guide.source === "ai" ? t.explain.byAi : t.explain.byTemplate} {gd.basedOn(guide.games)}
                  </p>
                  {guide.can_generate &&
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
                  <Link className="crumbs-link" href={`/openings?o=${opening.slug}`}>
                    {gd.openRepertoire}
                  </Link>
                </>
              )}
            </section>
          )}
        </div>
      </main>
    </>
  );
}
