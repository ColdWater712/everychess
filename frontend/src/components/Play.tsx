"use client";

import { Chess } from "chess.js";
import { Flag, Handshake, LoaderCircle, LogIn, Search, SquareArrowOutUpRight, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Board } from "./Board";
import { Topbar } from "./Topbar";
import { VsCoach } from "./VsCoach";
import { GameEnd } from "./GameEnd";
import { usePrefs } from "@/lib/prefs";
import { ApiError, api, type OnlineGame, type PlayOptions } from "@/lib/api";
import { DICTS, type Dict } from "@/lib/i18n";
import { useSharedSettings } from "@/lib/settings";
import { useUser } from "@/lib/user";
import { PlayerPhoto } from "./Avatar";

const tcLabel = (base: number, inc: number) => `${base}+${inc}`;
const categoryOf = (base: number, inc: number) => {
  const est = base * 60 + 40 * inc;
  return est < 180 ? "bullet" : est < 480 ? "blitz" : est < 1500 ? "rapid" : "classical";
};

function formatClock(ms: number): string {
  const total = Math.max(0, ms);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  if (total < 10000) return `${s}.${Math.floor((total % 1000) / 100)}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const waited = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Re-renders on every animation frame while `on` is true, so the running clock is smooth. */
function useTicker(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    let id = requestAnimationFrame(function tick() {
      setNow(Date.now());
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [on]);
  return now;
}

// ---------- lobby ----------

function Lobby({ t, initialTc }: { t: Dict; initialTc: string | null }) {
  const p = t.play;
  const router = useRouter();
  const [opts, setOpts] = useState<PlayOptions | null>(null);
  const [range, setRange] = useState<number | null>(200);
  const [seeking, setSeeking] = useState<{ id: string; tc: [number, number]; since: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  const now = useTicker(!!seeking);

  // "Find another opponent" arrives with ?tc=3+2 and starts the search once the options are in
  const autoTc = useRef(initialTc);
  useEffect(() => {
    live.current = true;
    api.playOptions().then(
      (o) => {
        setOpts(o);
        const want = autoTc.current?.split("+").map(Number);
        autoTc.current = null;
        if (want && o.time_controls.some(([x, y]) => x === want[0] && y === want[1])) start([want[0], want[1]]);
      },
      () => setError(t.games.failed),
    );
    return () => {
      live.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount
  }, []);

  const wait = useCallback(
    async (id: string) => {
      while (live.current) {
        try {
          const r = await api.waitSeek(id);
          if (r.status === "matched" && r.game_id) {
            router.replace(`/play?game=${r.game_id}`);
            return;
          }
          if (r.status === "cancelled") {
            setSeeking(null);
            return;
          }
        } catch {
          await new Promise((res) => setTimeout(res, 2000));
        }
      }
    },
    [router],
  );

  async function start(tc: [number, number]) {
    setError(null);
    try {
      const r = await api.seek({ base_minutes: tc[0], increment: tc[1], rating_range: range });
      if (r.status === "matched" && r.game_id) {
        router.replace(`/play?game=${r.game_id}`);
        return;
      }
      if (r.seek_id) {
        setSeeking({ id: r.seek_id, tc, since: Date.now() });
        wait(r.seek_id);
      }
    } catch (e) {
      setError(t.account.errors[e instanceof ApiError ? e.code : "error"] ?? t.account.errors.error);
    }
  }

  async function cancel() {
    if (!seeking) return;
    const id = seeking.id;
    setSeeking(null);
    try {
      await api.cancelSeek(id);
    } catch {}
  }

  const rangeLabel = (r: number | null) => (r === null ? p.any : `±${r}`);

  return (
    <div className="play-lobby">
      <header className="page-head">
        <h1 className="families-title">{p.title}</h1>
        <p className="verdict-note">{p.intro}</p>
      </header>

      {opts?.active_game && (
        <section className="panel play-resume">
          <p>{p.resume}</p>
          <Link className="btn btn-primary" href={`/play?game=${opts.active_game}`}>
            {p.resumeBtn}
          </Link>
        </section>
      )}

      {seeking ? (
        <section className="panel play-seeking" aria-live="polite">
          <LoaderCircle className="spin" size={28} aria-hidden="true" />
          <h2 className="panel-title">{p.seeking}</h2>
          <p className="verdict-note">
            {p.seekingDetail(tcLabel(...seeking.tc), p.categories[categoryOf(...seeking.tc)], rangeLabel(range))}
          </p>
          <p className="mono play-waited">{waited(now - seeking.since)}</p>
          <button type="button" className="btn btn-quiet" onClick={cancel}>
            <X size={16} aria-hidden="true" /> {p.cancel}
          </button>
        </section>
      ) : (
        <>
          <section className="panel" aria-labelledby="tc-title">
            <h2 id="tc-title" className="panel-title">
              {p.timeControl}
            </h2>
            <div className="tc-grid">
              {(opts?.time_controls ?? []).map(([b, i]) => (
                <button key={`${b}+${i}`} type="button" className="tc-btn" onClick={() => start([b, i])}>
                  <span className="tc-label mono">{tcLabel(b, i)}</span>
                  <span className="tc-cat">{p.categories[categoryOf(b, i)]}</span>
                </button>
              ))}
              {!opts && <LoaderCircle className="spin" size={18} aria-hidden="true" />}
            </div>
            <fieldset className="field-group">
              <legend className="panel-label">{p.range}</legend>
              <div className="segmented">
                {(opts?.ranges ?? [100, 200, 400, null]).map((r) => (
                  <label key={String(r)}>
                    <input type="radio" name="range" checked={range === r} onChange={() => setRange(r)} />
                    <span className={r === null ? undefined : "mono"}>{rangeLabel(r)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
          </section>

          {opts && (
            <section className="stats" aria-label={p.yourRatings}>
              {Object.entries(opts.ratings).map(([cat, r]) => (
                <div className="stat" key={cat}>
                  <p className="stat-label">{p.categories[cat]}</p>
                  <p className="stat-value mono">{r}</p>
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}

// ---------- the game ----------

function PlayerRow({ name, photo, rating, delta, ms, active, low, you, t }: { name: string; photo?: string | null; rating: number; delta: number | null; ms: number; active: boolean; low: boolean; you: boolean; t: Dict }) {
  return (
    <div className="play-player">
      <PlayerPhoto name={name} url={photo} label={name} />
      <span className="player-name">{you ? `${name} (${t.play.you})` : name}</span>
      <span className="player-rating">{rating}</span>
      {delta !== null && (
        <span className="pz-delta mono" data-up={delta > 0 || undefined}>
          {delta >= 0 ? `+${delta}` : `−${Math.abs(delta)}`}
        </span>
      )}
      <span className="play-clock mono" data-active={active || undefined} data-low={low || undefined} role="timer" aria-live="off">
        {formatClock(ms)}
      </span>
    </div>
  );
}

function LiveGame({ id, t }: { id: string; t: Dict }) {
  const p = t.play;
  const [prefs] = usePrefs();
  const [endSlot, setEndSlot] = useState<HTMLDivElement | null>(null);
  const router = useRouter();
  const [game, setGame] = useState<OnlineGame | null>(null);
  const [received, setReceived] = useState(0);
  const [offline, setOffline] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const version = useRef(-1);
  type Premove = { from: string; to: string; promotion?: string } | null;
  const [premove, setPremoveState] = useState<Premove>(null);
  const premoveRef = useRef<Premove>(null);
  const setPremove = useCallback((m: Premove) => {
    premoveRef.current = m;
    setPremoveState(m);
  }, []);

  // When the opponent has moved, a queued premove is played at once if it is still legal
  const playPremove = useCallback((g: OnlineGame) => {
    const pm = premoveRef.current;
    if (!pm || g.status !== "active" || g.you !== g.turn) return;
    setPremove(null);
    const c = new Chess();
    g.moves.forEach((u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }));
    let mv;
    try {
      mv = c.move(pm);
    } catch {
      return;
    }
    const uci = mv.from + mv.to + (mv.promotion ?? "");
    setGame({ ...g, moves: [...g.moves, uci], fen: c.fen(), turn: g.turn === "white" ? "black" : "white" });
    api.onlineMove(id, uci, g.version).then(
      (r) => {
        version.current = Math.max(version.current, r.version);
        setGame(r);
        setReceived(Date.now());
      },
      () => {},
    );
  }, [id, setPremove]);

  const accept = useCallback(
    (g: OnlineGame) => {
      if (g.version < version.current) return;
      version.current = g.version;
      setGame(g);
      setReceived(Date.now());
      playPremove(g);
    },
    [playPremove],
  );

  // Long-poll for changes while the game is on
  useEffect(() => {
    let live = true;
    (async () => {
      let after: number | undefined = undefined;
      while (live) {
        try {
          const g = await api.onlineGame(id, after);
          if (!live) return;
          setOffline(false);
          accept(g);
          if (g.status !== "active") return;
          after = g.version;
        } catch (e) {
          if (e instanceof ApiError && (e.status === 404 || e.status === 403)) {
            router.replace("/play");
            return;
          }
          setOffline(true);
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [id, accept, router]);

  const now = useTicker(!!game?.running);
  const chess = useMemo(() => {
    const c = new Chess();
    game?.moves.forEach((u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }));
    return c;
  }, [game?.moves]);

  if (!game) {
    return (
      <p className="engine-note">
        <LoaderCircle className="spin" size={16} aria-hidden="true" />
      </p>
    );
  }

  const you = game.you;
  const orientation = you ?? "white";
  const top = orientation === "white" ? "black" : "white";
  const clock = (side: "white" | "black") => (game.running && game.turn === side ? game.clocks[side] - (now - received) : game.clocks[side]);
  const active = game.status === "active";
  const myTurn = active && you === game.turn;
  const plies = game.moves.length;
  const history = chess.history();
  const last = game.moves.at(-1) ?? null;

  async function act(fn: () => Promise<OnlineGame>) {
    setError(null);
    try {
      accept(await fn());
    } catch (e) {
      setError(e instanceof ApiError ? p.moveFailed : p.connection);
      try {
        accept(await api.onlineGame(id));
      } catch {}
    }
  }

  function onMove(m: { from: string; to: string; promotion?: string }) {
    if (!myTurn || !game) return;
    const c = new Chess(chess.fen());
    let mv;
    try {
      mv = c.move(m);
    } catch {
      return;
    }
    const uci = mv.from + mv.to + (mv.promotion ?? "");
    // Show the move at once; the server's answer replaces this
    setGame({ ...game, moves: [...game.moves, uci], fen: c.fen(), turn: game.turn === "white" ? "black" : "white" });
    act(() => api.onlineMove(id, uci, game.version));
  }

  function analyse() {
    const c = new Chess();
    game!.moves.forEach((u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }));
    c.setHeader("Event", `EveryChess ${tcLabel(game!.base_seconds / 60, game!.increment)}`);
    c.setHeader("White", game!.white.name);
    c.setHeader("Black", game!.black.name);
    c.setHeader("WhiteElo", String(game!.white.rating));
    c.setHeader("BlackElo", String(game!.black.rating));
    c.setHeader("Result", game!.result ?? "*");
    localStorage.setItem("ec:pgn", c.pgn());
    localStorage.removeItem("ec:saved");
    router.push("/analysis");
  }

  const verdict =
    game.status === "aborted"
      ? p.aborted
      : game.result === "1/2-1/2"
        ? p.draw
        : you && game.result
          ? (game.result === "1-0") === (you === "white")
            ? p.win
            : p.loss
          : game.result;
  const tc = tcLabel(game.base_seconds / 60, game.increment);

  return (
    <div className="workspace play-game">
      <div className="stage stage-solo">
        <div className="board-col">
          <PlayerRow name={game[top].name} photo={game[top].avatar_url} rating={game[top].rating} delta={game[top].delta} ms={clock(top)} active={game.running && game.turn === top} low={clock(top) < 10000} you={false} t={t} />
          <div className="end-host">
            <Board
              fen={chess.fen()}
              orientation={orientation}
              lastMove={last}
              arrows={[]}
              onMove={onMove}
              t={t}
              premove={you && active ? { color: you === "white" ? "w" : "b", queued: premove, onSet: setPremove } : undefined}
            />
            {game.status === "finished" && game.result && (
              <GameEnd
                key={game.id}
                fen={chess.fen()}
                orientation={orientation}
                result={game.result as "1-0" | "0-1" | "1/2-1/2"}
                checkmate={game.reason === "checkmate"}
                title={verdict ?? ""}
                reason={game.reason ? p.reasons[game.reason] ?? game.reason : null}
                rating={you ? { label: `${t.end.rating} ${p.categories[game.category]}`, value: game[you].rating + (game[you].delta ?? 0), delta: game[you].delta } : null}
                coach={
                  you
                    ? {
                        id: prefs.coach,
                        text: game.result === "1/2-1/2" ? t.end.coach.draw : (game.result === "1-0") === (you === "white") ? t.end.coach.win : t.end.coach.loss,
                      }
                    : null
                }
                actions={
                  <>
                    <button type="button" className="btn btn-primary" onClick={analyse}>
                      <SquareArrowOutUpRight size={16} aria-hidden="true" /> {t.end.review}
                    </button>
                    <Link className="btn btn-quiet" href={`/play?tc=${tc}`}>
                      {t.end.newGame(tc)}
                    </Link>
                    <Link className="btn btn-quiet" href="/play">
                      {p.lobby}
                    </Link>
                  </>
                }
                cardTarget={endSlot}
                t={t}
              />
            )}
          </div>
          <PlayerRow
            name={game[orientation].name}
            photo={game[orientation].avatar_url}
            rating={game[orientation].rating}
            delta={game[orientation].delta}
            ms={clock(orientation)}
            active={game.running && game.turn === orientation}
            low={clock(orientation) < 10000}
            you={you === orientation}
            t={t}
          />
        </div>
      </div>

      <div className="side side-scroll">
        <div ref={setEndSlot} className="end-slot" />
        <section className="panel" aria-live="polite">
          <p className="panel-label">
            {tc} · {p.categories[game.category]} · {game.rated ? p.rated : ""}
          </p>
          {active ? (
            <>
              <p className="bf-status">{myTurn ? p.yourTurn : p.theirTurn}</p>
              {!game.running && <p className="verdict-note">{p.waitingFirst}</p>}
              {offline && <p className="field-error">{p.connection}</p>}
              {error && (
                <p className="field-error" role="alert">
                  {error}
                </p>
              )}
              {game.draw_offer && game.draw_offer !== you && (
                <div className="play-offer">
                  <p>{p.drawFromOpponent}</p>
                  <div className="bf-row">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => act(() => api.onlineDraw(id, "accept"))}>
                      {p.accept}
                    </button>
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => act(() => api.onlineDraw(id, "decline"))}>
                      {p.decline}
                    </button>
                  </div>
                </div>
              )}
              {you && (
                <div className="bf-row">
                  {plies < 2 ? (
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => act(() => api.onlineAbort(id))}>
                      <X size={14} aria-hidden="true" /> {p.abort}
                    </button>
                  ) : (
                    <>
                      <button type="button" className="btn btn-quiet btn-sm" disabled={game.draw_offer === you} onClick={() => act(() => api.onlineDraw(id, "offer"))}>
                        <Handshake size={14} aria-hidden="true" /> {game.draw_offer === you ? p.drawOffered : p.offerDraw}
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        data-danger={confirmResign || undefined}
                        onClick={() => (confirmResign ? act(() => api.onlineResign(id)) : setConfirmResign(true))}
                        onBlur={() => setConfirmResign(false)}
                      >
                        <Flag size={14} aria-hidden="true" /> {confirmResign ? p.resignConfirm : p.resign}
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          ) : game.status === "aborted" ? (
            <>
              <p className="bf-status">{verdict}</p>
              {game.reason && <p className="verdict-note">{p.reasons[game.reason] ?? game.reason}</p>}
              <div className="bf-actions">
                {plies > 0 && (
                  <button type="button" className="btn btn-primary" onClick={analyse}>
                    <SquareArrowOutUpRight size={16} aria-hidden="true" /> {p.analyse}
                  </button>
                )}
                <Link className="btn btn-quiet" href={`/play?tc=${tc}`}>
                  <Search size={16} aria-hidden="true" /> {p.again}
                </Link>
                <Link className="btn btn-quiet btn-sm" href="/play">
                  {p.lobby}
                </Link>
              </div>
            </>
          ) : null}
        </section>

        <section className="panel" aria-labelledby="play-moves">
          <h2 id="play-moves" className="panel-label">
            {p.moves}
          </h2>
          {history.length ? (
            <ol className="bf-moves mono">
              {Array.from({ length: Math.ceil(history.length / 2) }, (_, i) => (
                <li key={i}>
                  <span className="opening-move-no">{i + 1}.</span>
                  <span>{history[i * 2]}</span>
                  <span>{history[i * 2 + 1] ?? ""}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="verdict-note">{t.blindfold.noMoves}</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function Play() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const params = useSearchParams();
  const gameId = params.get("game");
  const mode = params.get("mode");
  const { status, user } = useUser();

  return (
    <>
      <Topbar t={t} current="play" lang={settings.lang} onLang={(l) => update({ lang: l })} skipTo="#play" skipLabel={t.skip} />
      {!gameId && (
        <nav className="subtabs" aria-label={t.play.title}>
          <Link href="/play" aria-current={mode !== "coach" ? "page" : undefined}>
            {t.play.title}
          </Link>
          <Link href="/play?mode=coach" aria-current={mode === "coach" ? "page" : undefined}>
            {t.coach.vs}
          </Link>
        </nav>
      )}
      <main className={gameId ? "" : "page"} id="play" tabIndex={-1}>
        {mode === "coach" && !gameId ? (
          <VsCoach t={t} lang={settings.lang} />
        ) : (
          <>
            {status === "loading" && <LoaderCircle className="spin" size={18} aria-hidden="true" />}
            {status === "ready" && !user && (
              <section className="panel play-signin">
                <h1 className="families-title">{t.play.title}</h1>
                <p>{t.play.signIn}</p>
                <div className="bf-row">
                  <Link className="btn btn-primary" href={`/login?next=${encodeURIComponent(gameId ? `/play?game=${gameId}` : "/play")}`}>
                    <LogIn size={16} aria-hidden="true" /> {t.account.signIn}
                  </Link>
                  <Link className="btn btn-quiet" href="/register?next=/play">
                    {t.account.signUp}
                  </Link>
                  <Link className="btn btn-quiet" href="/play?mode=coach">
                    {t.coach.vs}
                  </Link>
                </div>
              </section>
            )}
            {user && (gameId ? <LiveGame key={gameId} id={gameId} t={t} /> : <Lobby t={t} initialTc={params.get("tc")} />)}
          </>
        )}
      </main>
    </>
  );
}
