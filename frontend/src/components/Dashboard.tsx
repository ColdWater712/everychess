"use client";

import { Chess } from "chess.js";
import { BookOpen, Database, EyeOff, LoaderCircle, LogIn, Puzzle, Swords, SquarePlus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { MiniBoard } from "./MiniBoard";
import { useOpenGame } from "./ProGames";
import { Topbar } from "./Topbar";
import { api, type NewsItem, type PlayOptions, type ProGame, type PuzzleData } from "@/lib/api";
import { DICTS, type Dict } from "@/lib/i18n";
import { loadRepertoire, numbered, type Opening } from "@/lib/openings";
import { themeLabel } from "@/lib/puzzleThemes";
import { useSharedSettings } from "@/lib/settings";
import { useUser } from "@/lib/user";

type Last = { id: string; title: string; fen: string; result: string | null } | null;

/** One variation per day, the same for everyone, from the named lines that are at least six plies deep. */
function openingOfTheDay(all: Opening[]): Opening {
  const pool = all.filter((o) => o.san.length >= 6 && o.variation);
  const day = Math.floor(Date.now() / 86_400_000);
  return pool[(day * 7919) % pool.length];
}

function fenOf(pgn: string): string {
  const c = new Chess();
  try {
    c.loadPgn(pgn);
  } catch {}
  return c.fen();
}

function when(iso: string | null, t: Dict): string {
  if (!iso) return "";
  const d = new Date(iso);
  const hours = (Date.now() - d.getTime()) / 3_600_000;
  const rtf = new Intl.RelativeTimeFormat(t.locale, { numeric: "auto" });
  if (hours < 1) return rtf.format(-Math.max(1, Math.round(hours * 60)), "minute");
  if (hours < 24) return rtf.format(-Math.round(hours), "hour");
  if (hours < 24 * 7) return rtf.format(-Math.round(hours / 24), "day");
  return d.toLocaleDateString(t.locale, { day: "numeric", month: "short" });
}

/** Part of the day on this device; null while rendering on the server. */
const noSubscribe = () => () => {};
function useDayPart(): "morning" | "noon" | "afternoon" | "night" | null {
  return useSyncExternalStore(
    noSubscribe,
    () => {
      const h = new Date().getHours();
      return h >= 4 && h < 11 ? "morning" : h < 15 ? "noon" : h < 18 ? "afternoon" : "night";
    },
    () => null,
  );
}

function NewsThumb({ image, source, sourceName }: { image: string | null; source: string; sourceName: string }) {
  const [failed, setFailed] = useState(false);
  if (image && !failed) {
    return (
      <span className="news-thumb">
        {/* eslint-disable-next-line @next/next/no-img-element -- external RSS thumbnails from arbitrary publisher hosts */}
        <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      </span>
    );
  }
  const badge = source === "chessbase" ? "CB" : sourceName.slice(0, 4).toUpperCase();
  return (
    <span className="news-thumb news-thumb-fallback" data-source={source} aria-hidden="true">
      <span className="news-thumb-code mono">{badge}</span>
    </span>
  );
}

function Tile({ title, fen, flip, children, action }: { title: string; fen: string | null; flip?: boolean; children: React.ReactNode; action: React.ReactNode }) {
  return (
    <section className="tile" aria-label={title}>
      <h2 className="tile-title">{title}</h2>
      <div className="tile-board">{fen ? <MiniBoard fen={fen} flip={flip} /> : <div className="tile-board-empty" />}</div>
      <div className="tile-body">{children}</div>
      {action}
    </section>
  );
}

export function Dashboard() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const h = t.home;
  const { status, user } = useUser();
  const openGame = useOpenGame();

  const [puzzle, setPuzzle] = useState<PuzzleData | null | "none">(null);
  const [opening, setOpening] = useState<Opening | null>(null);
  const [last, setLast] = useState<Last | undefined>(undefined);
  const [pro, setPro] = useState<ProGame[] | null>(null);
  const [novel, setNovel] = useState<ProGame[] | null>(null);
  const [news, setNews] = useState<NewsItem[] | "error" | null>(null);
  const [ratings, setRatings] = useState<PlayOptions["ratings"] | null>(null);
  const part = useDayPart();

  useEffect(() => {
    loadRepertoire().then((r) => setOpening(openingOfTheDay(r.all)), () => {});
    api.news(8).then(setNews, () => setNews("error"));
    api.proGames({ sort: "recent", boards: true, limit: 4 }).then((r) => setPro(r.games), () => setPro([]));
    api.proGames({ sort: "novelty", boards: true, limit: 4 }).then((r) => setNovel(r.games), () => setNovel([]));
  }, []);

  // The puzzle tile and the last game depend on who is signed in
  useEffect(() => {
    if (status !== "ready") return;
    const rating = user?.puzzle_rating ?? (Number(localStorage.getItem("ec:puzzle-rating")) || 1500);
    api.nextPuzzle({ rating }).then(setPuzzle, () => setPuzzle("none"));
    if (!user) return;
    api.playOptions().then((o) => setRatings(o.ratings), () => {});
    api.games().then(
      async (games) => {
        if (!games.length) return setLast(null);
        const g = await api.game(games[0].id);
        setLast({ id: g.id, title: g.title, fen: fenOf(g.pgn), result: g.result });
      },
      () => setLast(null),
    );
  }, [status, user]);

  // The puzzle board shows the position the solver faces, after the opponent's first move
  const puzzleFen = (() => {
    if (!puzzle || puzzle === "none") return null;
    const c = new Chess(puzzle.fen);
    const u = puzzle.moves[0];
    try {
      c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    } catch {}
    return c.fen();
  })();
  const openingFen = (() => {
    if (!opening) return null;
    const c = new Chess();
    opening.san.forEach((m) => c.move(m));
    return c.fen();
  })();
  const latestPro = pro?.[0];
  // Signed out: there is no saved game to show
  const shownLast = user ? last : null;

  return (
    <>
      <Topbar t={t} current="dashboard" lang={settings.lang} onLang={(l) => update({ lang: l })} skipTo="#home" skipLabel={t.skip} />
      <main className="page page-wide" id="home" tabIndex={-1}>
        <header className="home-greeting">
          {user ? (
            <>
              <h1 className="home-hello">
                {part ? `${h.greet[part]}, ` : ""}
                <span className="home-name">{user.display_name}</span>
              </h1>
              <p className="home-sub">
                {ratings && (
                  <>
                    {(["bullet", "blitz", "rapid"] as const).map((c) => (
                      <span key={c}>
                        {t.play.categories[c]} <span className="mono">{ratings[c]}</span>
                      </span>
                    ))}
                  </>
                )}
                <span>
                  {t.dashboard.puzzleRating} <span className="mono">{user.puzzle_rating}</span>
                </span>
              </p>
            </>
          ) : status === "ready" ? (
            <>
              <h1 className="home-hello">{h.welcome}</h1>
              <p className="home-sub">{h.welcomeNote}</p>
              <div className="bf-row">
                <Link className="btn btn-primary" href="/register?next=/dashboard">
                  <UserPlus size={16} aria-hidden="true" /> {t.account.signUp}
                </Link>
                <Link className="btn btn-quiet" href="/login?next=/dashboard">
                  <LogIn size={16} aria-hidden="true" /> {t.account.signIn}
                </Link>
              </div>
            </>
          ) : (
            <h1 className="home-hello">{h.title}</h1>
          )}
        </header>

        <div className="home-top">
          <nav className="home-actions" aria-label={h.start}>
            <h2 className="tile-title">{h.start}</h2>
            <Link className="btn btn-primary home-main" href="/play">
              <Swords size={18} aria-hidden="true" /> {h.play}
            </Link>
            <Link className="home-action" href="/analysis">
              <SquarePlus size={18} aria-hidden="true" /> {h.analyse}
            </Link>
            <Link className="home-action" href="/puzzles">
              <Puzzle size={18} aria-hidden="true" /> {t.navPuzzles}
            </Link>
            <Link className="home-action" href="/blindfold">
              <EyeOff size={18} aria-hidden="true" /> {h.blindfold}
            </Link>
            <Link className="home-action" href="/openings">
              <BookOpen size={18} aria-hidden="true" /> {h.repertoire}
            </Link>
            <Link className="home-action" href="/games">
              <Database size={18} aria-hidden="true" /> {h.database}
            </Link>
          </nav>

          <div className="home-tiles">
            <Tile
              title={h.puzzle}
              fen={puzzleFen}
              flip={puzzleFen?.split(" ")[1] === "b"}
              action={
                <Link className="btn btn-quiet tile-btn" href={puzzle && puzzle !== "none" ? `/puzzles?id=${puzzle.id}` : "/puzzles"}>
                  {h.solve}
                </Link>
              }
            >
              {puzzle === null && <LoaderCircle className="spin" size={16} aria-hidden="true" />}
              {puzzle && puzzle !== "none" && (
                <>
                  <p className="tile-main mono">{h.puzzleRated(puzzle.rating)}</p>
                  <p className="tile-note">
                    {puzzle.themes
                      .filter((x) => !["short", "long", "veryLong", "oneMove", "crushing", "advantage"].includes(x))
                      .slice(0, 2)
                      .map((x) => themeLabel(x, settings.lang))
                      .join(" · ")}
                  </p>
                </>
              )}
            </Tile>

            <Tile
              title={h.opening}
              fen={openingFen}
              action={
                <Link className="btn btn-quiet tile-btn" href={opening ? `/openings/guide?o=${opening.slug}` : "/openings/guide"}>
                  {h.learn}
                </Link>
              }
            >
              {opening ? (
                <>
                  <p className="tile-main">
                    <span className="eco-chip">{opening.eco}</span> {opening.family}
                  </p>
                  <p className="tile-note">{opening.variation}</p>
                  <p className="tile-note mono">{numbered(opening.san.slice(0, 8))}</p>
                </>
              ) : (
                <LoaderCircle className="spin" size={16} aria-hidden="true" />
              )}
            </Tile>

            {shownLast ? (
              <Tile
                title={h.lastGame}
                fen={shownLast.fen}
                action={
                  <Link className="btn btn-quiet tile-btn" href={`/analysis?game=${shownLast.id}`}>
                    {h.review}
                  </Link>
                }
              >
                <p className="tile-main">{shownLast.title}</p>
                {shownLast.result && <p className="tile-note mono">{shownLast.result.replaceAll("1/2", "½")}</p>}
              </Tile>
            ) : (
              <Tile
                title={latestPro ? h.proGame : h.lastGame}
                fen={latestPro?.fen ?? null}
                action={
                  latestPro ? (
                    <button type="button" className="btn btn-quiet tile-btn" onClick={() => openGame(latestPro.id)}>
                      {h.openGame}
                    </button>
                  ) : (
                    <Link className="btn btn-quiet tile-btn" href="/analysis">
                      {h.importGame}
                    </Link>
                  )
                }
              >
                {latestPro ? (
                  <>
                    <p className="tile-main">
                      {latestPro.white} – {latestPro.black}
                    </p>
                    <p className="tile-note">
                      <span className="mono">{latestPro.result.replaceAll("1/2", "½")}</span> · {latestPro.event}
                    </p>
                  </>
                ) : status !== "ready" || (user && last === undefined) ? (
                  <LoaderCircle className="spin" size={16} aria-hidden="true" />
                ) : (
                  <p className="tile-note">{h.noGame}</p>
                )}
              </Tile>
            )}
          </div>
        </div>

        <div className="home-bottom">
          <section className="panel news" aria-labelledby="news-title">
            <div className="row-head">
              <h2 id="news-title" className="panel-title">
                {h.news}
              </h2>
              <p className="verdict-note">{h.newsSource}</p>
            </div>
            {news === null && <LoaderCircle className="spin" size={16} aria-hidden="true" />}
            {news === "error" && <p className="verdict-note">{h.newsFailed}</p>}
            {Array.isArray(news) && !news.length && <p className="verdict-note">{h.newsEmpty}</p>}
            {Array.isArray(news) && news.length > 0 && (
              <ul className="news-list">
                {news.map((n) => (
                  <li key={n.url}>
                    <a className="news-item" href={n.url} target="_blank" rel="noopener noreferrer">
                      <NewsThumb image={n.image} source={n.source} sourceName={n.source_name} />
                      <span className="news-body">
                        <span className="news-meta">
                          <span className="news-source" data-source={n.source}>
                            {n.source_name}
                          </span>
                          <time dateTime={n.published ?? undefined}>{when(n.published, t)}</time>
                        </span>
                        <span className="news-title">{n.title}</span>
                        {n.excerpt && <span className="news-excerpt">{n.excerpt}</span>}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="home-novelties">
            <div className="row-head">
              <h2 id="home-novelties" className="panel-title">
                {h.novelties}
              </h2>
              <Link className="crumbs-link" href="/games">
                {h.seeAll}
              </Link>
            </div>
            {!novel && <LoaderCircle className="spin" size={16} aria-hidden="true" />}
            {novel && !novel.length && <p className="verdict-note">{t.games.noNovelties}</p>}
            {novel && novel.length > 0 && (
              <ul className="home-novelties">
                {novel.map((g) => (
                  <li key={g.id}>
                    <button type="button" className="home-novelty" onClick={() => openGame(g.id)}>
                      {g.novelty_fen && <MiniBoard fen={g.novelty_fen} />}
                      <span className="game-card-body">
                        <span className="pg-name">{g.white}</span>
                        <span className="pg-name">{g.black}</span>
                        {g.novelty_ply && g.novelty_san && (
                          <span className="game-card-note mono">
                            {t.games.novelty(`${Math.ceil(g.novelty_ply / 2)}${g.novelty_ply % 2 ? "." : "..."} ${g.novelty_san}`)}
                          </span>
                        )}
                        <span className="tile-note">{g.event}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
