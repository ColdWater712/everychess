"use client";

import { Chess } from "chess.js";
import { ArrowUpDown, Check, Eye, LoaderCircle, RotateCcw, SkipForward, SquareArrowOutUpRight, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Board } from "./Board";
import { Topbar } from "./Topbar";
import { SectionCoach } from "./CoachPicker";
import { ApiError, api, type PuzzleData, type User } from "@/lib/api";
import { DICTS } from "@/lib/i18n";
import { THEME_GROUPS, localRating, themeHint, themeLabel } from "@/lib/puzzleThemes";
import { useSharedSettings } from "@/lib/settings";

type Status = "loading" | "intro" | "playing" | "wrong" | "solved" | "revealed" | "none" | "error";

const LOCAL_KEY = "ec:puzzle-rating";
const REPLY_MS = 450;

function position(p: PuzzleData, ply: number) {
  const c = new Chess(p.fen);
  for (const u of p.moves.slice(0, ply)) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  return c;
}

export function Puzzles() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const z = t.puzzles;
  const router = useRouter();

  const [user, setUser] = useState<User | null>(null);
  const [rating, setRating] = useState(1500);
  const [delta, setDelta] = useState<number | null>(null);
  const [theme, setTheme] = useState("");
  const [puzzle, setPuzzle] = useState<PuzzleData | null>(null);
  const [ply, setPly] = useState(0);
  const [status, setStatus] = useState<Status>("loading");
  const [wrongMove, setWrongMove] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const recorded = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const later = (fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const load = useCallback(
    async (opts: { theme: string; rating: number; exclude?: string; id?: string }) => {
      setStatus("loading");
      setDelta(null);
      setWrongMove(null);
      recorded.current = false;
      try {
        const p = opts.id ? await api.puzzle(opts.id) : await api.nextPuzzle({ rating: opts.rating, theme: opts.theme || undefined, exclude: opts.exclude });
        setPuzzle(p);
        setPly(0);
        // The solver plays the side that moves after the opponent's first move
        setOrientation(new Chess(p.fen).turn() === "w" ? "black" : "white");
        setStatus("intro");
        later(() => {
          setPly(1);
          setStatus("playing");
        }, 600);
      } catch (e) {
        setPuzzle(null);
        setStatus(e instanceof ApiError && e.status === 404 ? "none" : "error");
      }
    },
    [],
  );

  // Who is playing, and their rating, then the first puzzle
  useEffect(() => {
    let live = true;
    const local = Number(localStorage.getItem(LOCAL_KEY)) || 1500;
    const first = new URLSearchParams(window.location.search).get("id") ?? undefined;
    api.me().then(
      (u) => {
        if (!live) return;
        setUser(u);
        setRating(u.puzzle_rating);
        load({ theme: "", rating: u.puzzle_rating, id: first });
      },
      () => {
        if (!live) return;
        setRating(local);
        load({ theme: "", rating: local, id: first });
      },
    );
    return () => {
      live = false;
    };
  }, [load]);

  async function record(solved: boolean) {
    if (!puzzle || recorded.current) return;
    recorded.current = true;
    if (user) {
      try {
        const r = await api.puzzleAttempt(puzzle.id, solved);
        if (r.counted) {
          setRating(r.rating_after);
          setDelta(r.rating_after - r.rating_before);
        }
      } catch {}
    } else {
      const next = localRating(rating, puzzle.rating, solved);
      localStorage.setItem(LOCAL_KEY, String(next));
      setDelta(next - rating);
      setRating(next);
    }
  }

  function onMove(m: { from: string; to: string; promotion?: string }) {
    if (!puzzle || status !== "playing") return;
    const c = position(puzzle, ply);
    let mv;
    try {
      mv = c.move(m);
    } catch {
      return;
    }
    const uci = mv.from + mv.to + (mv.promotion ?? "");
    const expected = puzzle.moves[ply];
    // Any mate counts, as on Lichess
    if (uci === expected || c.isCheckmate()) {
      const nextPly = ply + 1;
      if (c.isCheckmate() || nextPly >= puzzle.moves.length) {
        setPly(nextPly);
        if (uci !== expected) {
          // Keep the board on the player's own mating move
          setPuzzle({ ...puzzle, moves: [...puzzle.moves.slice(0, ply), uci] });
        }
        setStatus("solved");
        record(true);
        return;
      }
      setPly(nextPly);
      later(() => setPly(nextPly + 1), REPLY_MS);
      return;
    }
    setWrongMove(mv.san);
    setStatus("wrong");
    record(false);
  }

  function reveal() {
    if (!puzzle) return;
    record(false);
    setStatus("revealed");
    setWrongMove(null);
    let p = ply;
    const step = () => {
      if (p >= puzzle.moves.length) return;
      p += 1;
      setPly(p);
      later(step, 700);
    };
    step();
  }

  function analyse() {
    if (!puzzle) return;
    const c = position(puzzle, 0);
    const start = c.fen();
    const g = new Chess(start);
    for (const u of puzzle.moves) g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    g.setHeader("Event", `${z.title} ${puzzle.id}`);
    g.setHeader("SetUp", "1");
    g.setHeader("FEN", start);
    localStorage.setItem("ec:pgn", g.pgn());
    localStorage.removeItem("ec:saved");
    router.push("/analysis");
  }

  const board = puzzle ? position(puzzle, Math.min(ply, puzzle.moves.length)) : new Chess();
  const lastUci = puzzle && ply > 0 ? puzzle.moves[ply - 1] : null;
  const solverSide = orientation === "white" ? z.white : z.black;
  const done = status === "solved" || status === "revealed";
  const shownThemes = puzzle?.themes.filter((th) => !["short", "long", "veryLong", "oneMove", "crushing", "advantage", "middlegame", "endgame", "opening"].includes(th)) ?? [];

  return (
    <>
      <Topbar
        t={t}
        current="puzzles"
        lang={settings.lang}
        onLang={(l) => update({ lang: l })}
        skipTo="#board"
        skipLabel={t.skip}
      />
      <main className="workspace" id="board" tabIndex={-1}>
        <h1 className="sr-only">{z.title}</h1>
        <div className="stage stage-solo">
          <div className="board-col">
            <div className="opening-head">
              <h2 className="opening-name">{puzzle && !done ? z.findMove(solverSide) : puzzle ? z.puzzleRating(puzzle.rating) : z.title}</h2>
            </div>
            <Board fen={board.fen()} orientation={orientation} lastMove={lastUci} arrows={[]} onMove={onMove} t={t} />
            <div className="controls" role="toolbar" aria-label={z.title}>
              <button type="button" className="icon-btn" aria-label={t.flip} title={t.flip} onClick={() => setOrientation(orientation === "white" ? "black" : "white")}>
                <ArrowUpDown size={18} aria-hidden="true" />
              </button>
              <span className="controls-gap" />
              {puzzle?.game_url && done && (
                <a className="btn btn-quiet btn-sm" href={puzzle.game_url} target="_blank" rel="noreferrer">
                  {z.source}
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="side side-scroll">
          <section className="panel" aria-labelledby="pz-rating">
            <div className="pz-rating-row">
              <h2 id="pz-rating" className="panel-label">
                {z.rating}
              </h2>
              <span className="pz-rating mono">
                {rating}
                {delta !== null && delta !== 0 && (
                  <span className="pz-delta" data-up={delta > 0 || undefined}>
                    {z.delta(delta)}
                  </span>
                )}
              </span>
            </div>
            {!user && <p className="verdict-note">{z.ratingLocal}</p>}
            <SectionCoach id="tactician" lang={settings.lang} label={t.coach.fixed} />
            <label className="field-group">
              <span className="panel-label">{z.theme}</span>
              <select
                className="input"
                value={theme}
                onChange={(e) => {
                  setTheme(e.target.value);
                  load({ theme: e.target.value, rating });
                }}
              >
                <option value="">{z.anyTheme}</option>
                {THEME_GROUPS.map((g) => (
                  <optgroup key={g.en} label={settings.lang === "id" ? g.id : g.en}>
                    {g.themes.map((th) => (
                      <option key={th} value={th}>
                        {themeLabel(th, settings.lang)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          </section>

          <section className="panel" aria-live="polite">
            {status === "loading" && (
              <p className="engine-note">
                <LoaderCircle className="spin" size={16} aria-hidden="true" /> {z.loading}
              </p>
            )}
            {status === "none" && <p className="verdict-note">{z.none}</p>}
            {status === "error" && <p className="field-error">{z.failed}</p>}
            {(status === "intro" || status === "playing") && puzzle && (
              <p className="bf-status">{ply > 1 ? z.correct : z.findMove(solverSide)}</p>
            )}
            {status === "wrong" && (
              <>
                <p className="bf-status pz-wrong">
                  <X size={18} aria-hidden="true" /> {z.wrong} {wrongMove && <span className="mono">{wrongMove}</span>}
                </p>
                <div className="bf-row">
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() => {
                      setWrongMove(null);
                      setStatus("playing");
                    }}
                  >
                    <RotateCcw size={14} aria-hidden="true" /> {z.retry}
                  </button>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={reveal}>
                    <Eye size={14} aria-hidden="true" /> {z.showSolution}
                  </button>
                </div>
              </>
            )}
            {status === "playing" && ply > 0 && (
              <div className="bf-row">
                <button type="button" className="btn btn-quiet btn-sm" onClick={reveal}>
                  <Eye size={14} aria-hidden="true" /> {z.showSolution}
                </button>
              </div>
            )}
            {done && puzzle && (
              <>
                <p className="bf-status" data-tone={status === "solved" ? "good" : undefined}>
                  {status === "solved" && <Check size={18} aria-hidden="true" />}
                  {status === "solved" ? z.solved : z.revealed}
                </p>
                <div className="bf-row">
                  <button type="button" className="btn btn-primary" onClick={() => load({ theme, rating, exclude: puzzle.id })}>
                    <SkipForward size={16} aria-hidden="true" /> {z.next}
                  </button>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={analyse}>
                    <SquareArrowOutUpRight size={14} aria-hidden="true" /> {z.analyse}
                  </button>
                </div>
              </>
            )}
          </section>

          {done && puzzle && shownThemes.length > 0 && (
            <section className="panel" aria-labelledby="pz-why">
              <h2 id="pz-why" className="panel-label">
                {z.why}
              </h2>
              <ul className="pz-themes">
                {shownThemes.map((th) => (
                  <li key={th}>
                    <span className="pz-theme">{themeLabel(th, settings.lang)}</span>
                    {themeHint(th, settings.lang) && <span className="verdict-note">{themeHint(th, settings.lang)}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="verdict-note pz-credit">{z.credit}</p>
        </div>
      </main>
    </>
  );
}
