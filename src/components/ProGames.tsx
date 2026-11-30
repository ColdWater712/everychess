"use client";

import { LoaderCircle, Search, SquareArrowOutUpRight } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Topbar } from "./Topbar";
import { MiniBoard } from "./MiniBoard";
import { api, type ExplorerData, type FamousGame, type ProGame } from "@/lib/api";
import { DICTS, type Dict } from "@/lib/i18n";
import { useSharedSettings } from "@/lib/settings";

/** White wins, draws and Black wins as one bar, with the shares written out for screen readers. */
export function ScoreBar({ white, draws, black, t }: { white: number; draws: number; black: number; t: Dict }) {
  const n = white + draws + black || 1;
  const pct = (x: number) => Math.round((x / n) * 100);
  const label = `${t.games.score}: ${pct(white)}% / ${pct(draws)}% / ${pct(black)}%`;
  return (
    <span className="scorebar" role="img" aria-label={label} title={label}>
      <span className="scorebar-w" style={{ flexGrow: white }}>{pct(white) >= 18 ? `${pct(white)}%` : ""}</span>
      <span className="scorebar-d" style={{ flexGrow: draws }}>{pct(draws) >= 18 ? `${pct(draws)}%` : ""}</span>
      <span className="scorebar-b" style={{ flexGrow: black }}>{pct(black) >= 18 ? `${pct(black)}%` : ""}</span>
    </span>
  );
}

function player(name: string, title: string | null, elo: number | null) {
  return (
    <>
      {title && <span className="title-chip">{title}</span>}
      <span className="pg-name">{name}</span>
      {elo && <span className="player-rating">{elo}</span>}
    </>
  );
}

/** Loads a game into the analysis board through the same storage key the board restores from. */
export function useOpenGame() {
  const router = useRouter();
  return async (id: number) => {
    const g = await api.proGame(id);
    localStorage.setItem("ec:pgn", g.pgn);
    localStorage.removeItem("ec:saved");
    router.push("/");
  };
}

export function GameList({ games, t }: { games: ProGame[]; t: Dict }) {
  const open = useOpenGame();
  const [busy, setBusy] = useState<number | null>(null);
  return (
    <ul className="pg-list">
      {games.map((g) => (
        <li key={g.id}>
          <button
            type="button"
            className="pg-row"
            onClick={async () => {
              setBusy(g.id);
              try {
                await open(g.id);
              } finally {
                setBusy(null);
              }
            }}
            aria-label={`${g.white} – ${g.black}, ${g.result}, ${g.event} ${g.date.slice(0, 4)}. ${t.games.open}`}
          >
            <span className="pg-players">
              <span className="pg-side">{player(g.white, g.white_title, g.white_elo)}</span>
              <span className="pg-side">{player(g.black, g.black_title, g.black_elo)}</span>
            </span>
            <span className="pg-result mono">{g.result.replaceAll("1/2", "½")}</span>
            <span className="pg-meta">
              <span>{g.event}</span>
              <span className="mono">
                {g.date.slice(0, 4)} · {g.eco ?? ""} · {t.games.moves(g.ply_count)}
              </span>
            </span>
            {busy === g.id ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : <SquareArrowOutUpRight size={16} aria-hidden="true" className="pg-open" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The explorer for one position: moves played by professionals and how they scored. */
export function ExplorerPanel({ fen, onPlay, t }: { fen: string; onPlay: (san: string) => void; t: Dict }) {
  const [data, setData] = useState<Record<string, ExplorerData | "error">>({});
  const d = data[fen];
  useEffect(() => {
    if (data[fen]) return;
    let live = true;
    api.explorer(fen).then(
      (r) => live && setData((m) => ({ ...m, [fen]: r })),
      () => live && setData((m) => ({ ...m, [fen]: "error" })),
    );
    return () => {
      live = false;
    };
  }, [fen, data]);
  const total = d && d !== "error" ? d.white + d.draws + d.black : 0;
  return (
    <section className="panel" aria-labelledby="explorer-title">
      <div className="pz-rating-row">
        <h3 id="explorer-title" className="panel-label">
          {t.games.explorer}
        </h3>
        {total > 0 && <span className="opening-count">{t.games.games(total)}</span>}
      </div>
      {!d && (
        <p className="engine-note">
          <LoaderCircle className="spin" size={16} aria-hidden="true" />
        </p>
      )}
      {d === "error" && <p className="verdict-note">{t.games.failed}</p>}
      {d && d !== "error" && !d.moves.length && <p className="verdict-note">{t.games.explorerEmpty}</p>}
      {d && d !== "error" && d.moves.length > 0 && (
        <ul className="opening-next">
          {d.moves.slice(0, 12).map((m) => (
            <li key={m.uci}>
              <button type="button" className="opening-row explorer-row" onClick={() => onPlay(m.san)}>
                <span className="opening-next-move">{m.san}</span>
                <span className="opening-count">{(m.white + m.draws + m.black).toLocaleString(t.locale)}</span>
                <ScoreBar white={m.white} draws={m.draws} black={m.black} t={t} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One game as a card: a small board, the players, the result and the event. */
function GameCard(props: {
  fen: string;
  highlight?: string[];
  title?: string;
  white: string;
  black: string;
  result: string;
  event: string;
  year: string;
  note?: string;
  onOpen: () => Promise<void> | void;
  t: Dict;
}) {
  const { fen, highlight, title, white, black, result, event, year, note, onOpen, t } = props;
  const [busy, setBusy] = useState(false);
  return (
    <li>
      <button
        type="button"
        className="game-card"
        onClick={async () => {
          setBusy(true);
          try {
            await onOpen();
          } finally {
            setBusy(false);
          }
        }}
        aria-label={`${title ? `${title}. ` : ""}${white} – ${black}, ${result}, ${event} ${year}. ${note ?? ""} ${t.games.open}`}
      >
        <MiniBoard fen={fen} highlight={highlight} />
        <span className="game-card-body">
          {title && <span className="game-card-title">{title}</span>}
          <span className="game-card-players">
            <span className="pg-name">{white}</span>
            <span className="pg-name">{black}</span>
          </span>
          <span className="game-card-meta">
            <span className="mono game-card-result">{result.replaceAll("1/2", "½")}</span>
            <span className="game-card-event">
              {event} · {year}
            </span>
          </span>
          {note && <span className="game-card-note mono">{note}</span>}
        </span>
        {busy && <LoaderCircle className="spin game-card-busy" size={16} aria-hidden="true" />}
      </button>
    </li>
  );
}

const moveLabel = (ply: number, san: string) => `${Math.ceil(ply / 2)}${ply % 2 === 1 ? "." : "..."} ${san}`;

/** The destination square of a move, highlighted on the board before it is played. */
function target(fen: string, san: string): string[] | undefined {
  if (san.startsWith("O-O")) {
    const white = fen.split(" ")[1] === "w";
    const long = san.startsWith("O-O-O");
    return [(long ? "c" : "g") + (white ? "1" : "8")];
  }
  const m = san.match(/([a-h][1-8])(=[QRBN])?[+#]?$/);
  return m ? [m[1]] : undefined;
}

function Landing({ t, lang }: { t: Dict; lang: "id" | "en" }) {
  const g = t.games;
  const router = useRouter();
  const open = useOpenGame();
  const [famous, setFamous] = useState<FamousGame[] | null>(null);
  const [recent, setRecent] = useState<ProGame[] | "error" | null>(null);
  const [novel, setNovel] = useState<ProGame[] | "error" | null>(null);

  useEffect(() => {
    let live = true;
    api.famousGames(lang).then(
      (r) => live && setFamous(r),
      () => live && setFamous([]),
    );
    return () => {
      live = false;
    };
  }, [lang]);

  useEffect(() => {
    let live = true;
    api.proGames({ sort: "recent", boards: true, limit: 6 }).then(
      (r) => live && setRecent(r.games),
      () => live && setRecent("error"),
    );
    api.proGames({ sort: "novelty", boards: true, limit: 6 }).then(
      (r) => live && setNovel(r.games),
      () => live && setNovel("error"),
    );
    return () => {
      live = false;
    };
  }, []);

  const proCard = (x: ProGame, novelty: boolean) => (
    <GameCard
      key={x.id}
      fen={(novelty ? x.novelty_fen : x.fen) ?? "8/8/8/8/8/8/8/8 w - - 0 1"}
      highlight={novelty && x.novelty_fen && x.novelty_san ? target(x.novelty_fen, x.novelty_san) : undefined}
      white={x.white}
      black={x.black}
      result={x.result}
      event={x.event}
      year={x.date.slice(0, 4)}
      note={novelty && x.novelty_ply && x.novelty_san ? g.novelty(moveLabel(x.novelty_ply, x.novelty_san)) : undefined}
      onOpen={() => open(x.id)}
      t={t}
    />
  );

  const list = (rows: ProGame[] | "error" | null, novelty: boolean, empty: string) =>
    rows === "error" ? (
      <p className="verdict-note">{g.failed}</p>
    ) : !rows ? (
      <LoaderCircle className="spin" size={16} aria-hidden="true" />
    ) : rows.length ? (
      <ul className="game-cards">{rows.map((x) => proCard(x, novelty))}</ul>
    ) : (
      <p className="verdict-note">{empty}</p>
    );

  return (
    <>
      <section className="games-section" aria-labelledby="famous-title">
        <h2 id="famous-title" className="section-title">
          {g.famous}
        </h2>
        {!famous ? (
          <LoaderCircle className="spin" size={16} aria-hidden="true" />
        ) : (
          <ul className="game-cards">
            {famous.map((x) => (
              <GameCard
                key={x.slug}
                fen={x.fen}
                title={x.name}
                white={x.white}
                black={x.black}
                result={x.result}
                event={x.event}
                year={x.date.slice(0, 4)}
                onOpen={() => {
                  localStorage.setItem("ec:pgn", x.pgn);
                  localStorage.removeItem("ec:saved");
                  router.push("/");
                }}
                t={t}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="games-section" aria-labelledby="novelty-title">
        <div className="section-head">
          <h2 id="novelty-title" className="section-title">
            {g.novelties}
          </h2>
          <p className="verdict-note">{g.noveltyHint}</p>
        </div>
        {list(novel, true, g.noNovelties)}
      </section>

      <section className="games-section" aria-labelledby="recent-title">
        <h2 id="recent-title" className="section-title">
          {g.recent}
        </h2>
        {list(recent, false, g.noRecent)}
      </section>
    </>
  );
}

export function ProGamesPage() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const g = t.games;
  const params = useSearchParams();
  const opening = params.get("opening") ?? undefined;

  const [form, setForm] = useState({ player: "", event: "", year_from: "", year_to: "" });
  const [query, setQuery] = useState<typeof form>(form);
  const [games, setGames] = useState<ProGame[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const q = (offset: number) => ({
    opening,
    player: query.player.trim() || undefined,
    event: query.event.trim() || undefined,
    year_from: Number(query.year_from) || undefined,
    year_to: Number(query.year_to) || undefined,
    limit: 30,
    offset,
  });

  useEffect(() => {
    let live = true;
    api.proGames(q(0)).then(
      (r) => {
        if (!live) return;
        setGames(r.games);
        setHasMore(r.has_more);
        setError(false);
      },
      () => live && setError(true),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- q is rebuilt from query and opening
  }, [query, opening]);

  async function more() {
    if (!games) return;
    setLoadingMore(true);
    try {
      const r = await api.proGames(q(games.length));
      setGames([...games, ...r.games]);
      setHasMore(r.has_more);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <>
      <Topbar
        t={t}
        current="games"
        lang={settings.lang}
        onLang={(l) => update({ lang: l })}
        skipTo="#games"
        skipLabel={t.skip}
      />
      <main className="page" id="games" tabIndex={-1}>
        <header className="page-head">
          <h1 className="families-title">{g.title}</h1>
          <p className="verdict-note">{g.intro}</p>
        </header>
        {!opening && <Landing t={t} lang={settings.lang} />}
        <h2 className="section-title">{g.browse}</h2>
        <form
          className="panel pg-filters"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setGames(null);
            setQuery(form);
          }}
        >
          <label className="field-group">
            <span className="panel-label">{g.player}</span>
            <input className="input" value={form.player} onChange={(e) => setForm({ ...form, player: e.target.value })} autoComplete="off" />
          </label>
          <label className="field-group">
            <span className="panel-label">{g.event}</span>
            <input className="input" value={form.event} onChange={(e) => setForm({ ...form, event: e.target.value })} autoComplete="off" />
          </label>
          <label className="field-group pg-year">
            <span className="panel-label">{g.yearFrom}</span>
            <input className="input mono" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={form.year_from} onChange={(e) => setForm({ ...form, year_from: e.target.value })} />
          </label>
          <label className="field-group pg-year">
            <span className="panel-label">{g.yearTo}</span>
            <input className="input mono" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={form.year_to} onChange={(e) => setForm({ ...form, year_to: e.target.value })} />
          </label>
          <button type="submit" className="btn btn-primary">
            <Search size={16} aria-hidden="true" /> {g.search}
          </button>
        </form>
        <section className="panel" aria-live="polite">
          {error && <p className="field-error">{g.failed}</p>}
          {!error && !games && (
            <p className="engine-note">
              <LoaderCircle className="spin" size={16} aria-hidden="true" />
            </p>
          )}
          {games && !games.length && <p className="verdict-note">{g.empty}</p>}
          {games && games.length > 0 && <GameList games={games} t={t} />}
          {hasMore && (
            <button type="button" className="btn btn-quiet" onClick={more} disabled={loadingMore}>
              {loadingMore && <LoaderCircle className="spin" size={16} aria-hidden="true" />} {g.more}
            </button>
          )}
        </section>
      </main>
    </>
  );
}
