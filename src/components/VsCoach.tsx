"use client";

import { Chess } from "chess.js";
import { Flag, Lightbulb, LoaderCircle, Play, RotateCcw, SquareArrowOutUpRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Board, type Arrow } from "./Board";
import { GameEnd } from "./GameEnd";
import { CoachAvatar, CoachPicker, CoachSelect } from "./CoachPicker";
import { chooseMove, coachById, coachTip, reasonText, say, type CoachId } from "@/lib/coaches";
import { Engine, type EngineUpdate } from "@/lib/engine";
import type { Dict, Lang } from "@/lib/i18n";
import { continuations, loadRepertoire, type Repertoire } from "@/lib/openings";
import { usePrefs } from "@/lib/prefs";
import { reviewMove, type Classification, type PositionEval } from "@/lib/review";
import { uciToSan } from "@/lib/tree";

/** Strength: search depth, and how much worse than the best a move may be (cp) on top of the coach's own margin. */
const STRENGTHS = [
  { id: "1000", label: "~1000", depth: 3, extra: 160 },
  { id: "1400", label: "~1400", depth: 6, extra: 90 },
  { id: "1800", label: "~1800", depth: 9, extra: 50 },
  { id: "2200", label: "~2200", depth: 12, extra: 20 },
  { id: "full", label: "", depth: 16, extra: 0 },
];

type Side = "white" | "black";
type Line = { who: "coach" | "you"; text: string };
type Over = { text: string; result: "1-0" | "0-1" | "1/2-1/2"; reason: string; checkmate: boolean };
type Game = { side: Side; moves: string[]; lines: Line[]; over: Over | null; marks: Classification[] };

function evalOf(u: EngineUpdate & { bestmove: string | null }): PositionEval {
  const l = u.lines[0];
  return { score: l?.score ?? { type: "cp", value: 0 }, best: u.bestmove ?? l?.pv[0] ?? null, pv: l?.pv ?? [], depth: u.depth };
}

export function VsCoach({ t, lang }: { t: Dict; lang: Lang }) {
  const k = t.coach;
  const router = useRouter();
  const [prefs, setPrefs] = usePrefs();
  const [strength, setStrength] = useState("1400");
  const [color, setColor] = useState<Side | "random">("white");
  const [game, setGame] = useState<Game | null>(null);
  const [thinking, setThinking] = useState(false);
  const [hint, setHint] = useState<Arrow | null>(null);
  const engine = useRef<Engine | null>(null);
  const rep = useRef<Repertoire | null>(null);
  const beforeEval = useRef<PositionEval | null>(null);
  const gameId = useRef(0);

  useEffect(() => {
    loadRepertoire().then((r) => (rep.current = r), () => {});
    return () => engine.current?.dispose();
  }, []);

  const coach = coachById(prefs.coach);
  const name = say(coach.name, lang);
  const st = STRENGTHS.find((s) => s.id === strength)!;

  function board(moves: string[]) {
    const c = new Chess();
    moves.forEach((u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }));
    return c;
  }

  function ending(c: Chess, side: Side): Over | null {
    if (c.isCheckmate()) {
      const whiteWon = c.turn() === "b";
      return { text: whiteWon === (side === "white") ? t.play.win : t.play.loss, result: whiteWon ? "1-0" : "0-1", reason: t.play.reasons.checkmate, checkmate: true };
    }
    if (c.isDraw() || c.isStalemate()) {
      const why = c.isStalemate() ? "stalemate" : c.isInsufficientMaterial() ? "insufficient" : c.isThreefoldRepetition() ? "repetition" : "fifty";
      return { text: t.play.draw, result: "1/2-1/2", reason: t.play.reasons[why], checkmate: false };
    }
    return null;
  }

  /** The coach's reply: Stockfish's best few lines, then the move that fits its style. */
  async function coachMove(moves: string[], side: Side, id: number, lines: Line[]) {
    const c = board(moves);
    if (c.isGameOver()) return;
    setThinking(true);
    engine.current ??= new Engine();
    const u = await engine.current.analyse(c.fen(), { multipv: 5, depth: st.depth });
    if (id !== gameId.current) return;
    const white = c.turn() === "w";
    const cands = u.lines
      .filter((l) => l.pv[0])
      .map((l) => {
        const raw = l.score.type === "mate" ? (l.score.value > 0 ? 100000 - l.score.value : -100000 - l.score.value) : l.score.value;
        return { uci: l.pv[0], score: white ? raw : -raw };
      });
    const sanLine = c.history();
    const book =
      rep.current && (coach.id === "opening" || coach.id === "theory") && sanLine.length < 24
        ? new Set(continuations(rep.current, sanLine).map((x) => x.move))
        : undefined;
    const pick = chooseMove(c.fen(), cands, coach, st.extra, book) ?? (u.bestmove ? { uci: u.bestmove, reason: null } : null);
    if (!pick) return;
    const san = uciToSan(c.fen(), pick.uci);
    const next = [...moves, pick.uci];
    const why = reasonText(pick.reason, lang);
    const after = board(next);
    setGame((g) => ({ side, moves: next, lines: [...lines, { who: "coach", text: `${k.played(name, san)}${why ? ` (${why})` : ""}` }], over: ending(after, side), marks: g?.marks ?? [] }));
    setThinking(false);
    // Measure the position the player now faces, for comments on their move
    if (!after.isGameOver()) {
      const before = await engine.current.analyse(after.fen(), { multipv: 1, depth: 12 });
      if (id === gameId.current) beforeEval.current = evalOf(before);
    }
  }

  function start() {
    const side: Side = color === "random" ? (Math.random() < 0.5 ? "white" : "black") : color;
    const id = ++gameId.current;
    const lines: Line[] = [{ who: "coach", text: k.hello(name, say(coach.style, lang)) }];
    beforeEval.current = null;
    setHint(null);
    setGame({ side, moves: [], lines, over: null, marks: [] });
    if (side === "black") coachMove([], side, id, lines);
    else {
      engine.current ??= new Engine();
      engine.current.analyse(new Chess().fen(), { multipv: 1, depth: 12 }).then((u) => {
        if (id === gameId.current) beforeEval.current = evalOf(u);
      });
    }
  }

  async function onMove(m: { from: string; to: string; promotion?: string }) {
    if (!game || game.over || thinking) return;
    const c = board(game.moves);
    if ((c.turn() === "w") !== (game.side === "white")) return;
    let mv;
    try {
      mv = c.move(m);
    } catch {
      return;
    }
    const uci = mv.from + mv.to + (mv.promotion ?? "");
    const moves = [...game.moves, uci];
    const id = gameId.current;
    setHint(null);
    let lines = [...game.lines, { who: "you" as const, text: mv.san }];
    const over = ending(c, game.side);
    setGame({ ...game, moves, lines, over });
    if (over) return;
    // Comment on the move: how much it lost against the engine, in the coach's voice
    const before = beforeEval.current;
    if (before) {
      setThinking(true);
      engine.current ??= new Engine();
      const after = evalOf(await engine.current.analyse(c.fen(), { multipv: 1, depth: 12 }));
      if (id !== gameId.current) return;
      const r = reviewMove(before, after, uci, game.side === "white");
      const quality = r.classification === "best" || r.classification === "excellent" ? "good" : r.classification === "good" || r.classification === "inaccuracy" ? "ok" : "bad";
      const bestSan = before.best && quality !== "good" ? uciToSan(board(game.moves).fen(), before.best) : null;
      const text = `${t.classes[r.classification]}. ${coachTip(coach, quality, lang, moves.length)}${bestSan ? ` ${k.best(bestSan)}` : ""}`;
      lines = [...lines, { who: "coach", text }];
      setGame({ side: game.side, moves, lines, over: null, marks: [...game.marks, r.classification] });
    }
    coachMove(moves, game.side, id, lines);
  }

  async function askHint() {
    if (!game || thinking) return;
    const c = board(game.moves);
    engine.current ??= new Engine();
    setThinking(true);
    const u = await engine.current.analyse(c.fen(), { multipv: 4, depth: 12 });
    setThinking(false);
    const white = c.turn() === "w";
    const pick = chooseMove(
      c.fen(),
      u.lines.filter((l) => l.pv[0]).map((l) => ({ uci: l.pv[0], score: (white ? 1 : -1) * (l.score.type === "mate" ? (l.score.value > 0 ? 100000 : -100000) : l.score.value) })),
      coach,
    );
    if (!pick) return;
    const why = reasonText(pick.reason, lang);
    setHint({ from: pick.uci.slice(0, 2), to: pick.uci.slice(2, 4), weight: 1 });
    setGame({ ...game, lines: [...game.lines, { who: "coach", text: `${k.suggests(name, uciToSan(c.fen(), pick.uci))}${why ? ` ${k.because(why)}` : "."}` }] });
  }

  function analyse() {
    if (!game) return;
    const c = board(game.moves);
    c.setHeader("Event", `${k.vs}: ${name}`);
    c.setHeader("White", game.side === "white" ? t.play.you : name);
    c.setHeader("Black", game.side === "black" ? t.play.you : name);
    localStorage.setItem("ec:pgn", c.pgn());
    localStorage.removeItem("ec:saved");
    router.push("/");
  }

  // ---------- setup ----------
  if (!game) {
    return (
      <section className="panel" aria-labelledby="vs-title">
        <h2 id="vs-title" className="panel-title">
          {k.vs}
        </h2>
        <p className="verdict-note">{k.vsIntro}</p>
        <CoachPicker value={prefs.coach} onChange={(id: CoachId) => setPrefs({ coach: id })} lang={lang} name="vs-coach" compact />
        <fieldset className="field-group">
          <legend className="panel-label">{k.strength}</legend>
          <div className="segmented segmented-wrap">
            {STRENGTHS.map((s) => (
              <label key={s.id}>
                <input type="radio" name="vs-strength" checked={strength === s.id} onChange={() => setStrength(s.id)} />
                <span className={s.label ? "mono" : undefined}>{s.label || t.blindfold.full}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="field-group">
          <legend className="panel-label">{k.color}</legend>
          <div className="segmented">
            {(["white", "black", "random"] as const).map((c) => (
              <label key={c}>
                <input type="radio" name="vs-color" checked={color === c} onChange={() => setColor(c)} />
                <span>{t.blindfold[c]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <button type="button" className="btn btn-primary" onClick={start}>
          <Play size={16} aria-hidden="true" /> {k.start}
        </button>
      </section>
    );
  }

  // ---------- the game ----------
  const c = board(game.moves);
  const last = game.moves.at(-1) ?? null;
  return (
    <div className="workspace play-game vs-coach">
      <div className="stage stage-solo">
        <div className="board-col">
          <div className="play-player">
            <CoachAvatar id={coach.id} size={28} />
            <span className="player-name">{name}</span>
            <span className="player-rating">{st.label || t.blindfold.full}</span>
            {thinking && <LoaderCircle className="spin" size={16} aria-hidden="true" />}
          </div>
          <div className="end-host">
            <Board fen={c.fen()} orientation={game.side} lastMove={last} arrows={hint ? [hint] : []} onMove={onMove} t={t} />
            {game.over && (
              <GameEnd
                key={game.moves.length + game.over.result}
                fen={c.fen()}
                orientation={game.side}
                result={game.over.result}
                checkmate={game.over.checkmate}
                title={game.over.text}
                reason={game.over.reason}
                coach={{
                  id: coach.id,
                  text: game.over.result === "1/2-1/2" ? t.end.coach.draw : (game.over.result === "1-0") === (game.side === "white") ? t.end.coach.win : t.end.coach.loss,
                }}
                stats={(["best", "excellent", "good", "inaccuracy", "mistake", "blunder"] as const)
                  .map((cls) => ({ cls, label: t.end.classes[cls], count: game.marks.filter((m) => m === cls).length }))
                  .filter((x) => x.count > 0)
                  .slice(0, 3)}
                actions={
                  <>
                    <button type="button" className="btn btn-primary" onClick={analyse}>
                      <SquareArrowOutUpRight size={16} aria-hidden="true" /> {t.end.review}
                    </button>
                    <button type="button" className="btn btn-quiet" onClick={start}>
                      {t.end.rematch}
                    </button>
                    <button type="button" className="btn btn-quiet" onClick={() => setGame(null)}>
                      {k.newGame}
                    </button>
                  </>
                }
                t={t}
              />
            )}
          </div>
          <div className="play-player">
            <span className="player-name">{t.play.you}</span>
          </div>
        </div>
      </div>
      <div className="side side-scroll">
        <section className="panel">
          <CoachSelect value={prefs.coach} onChange={(id) => setPrefs({ coach: id })} lang={lang} label={k.change} />
          <ol className="coach-log" aria-live="polite">
            {game.lines.map((l, i) => (
              <li key={i} data-who={l.who}>
                {l.who === "coach" ? <CoachAvatar id={coach.id} size={24} /> : null}
                <span className={l.who === "coach" ? "coach-bubble-text" : "mono you-move"}>{l.text}</span>
              </li>
            ))}
          </ol>
          {thinking && <p className="verdict-note">{k.thinking(name)}</p>}
          {game.over ? (
            <div className="bf-actions">
              <p className="bf-status">{game.over.text}</p>
              <button type="button" className="btn btn-primary" onClick={analyse}>
                <SquareArrowOutUpRight size={16} aria-hidden="true" /> {t.play.analyse}
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => setGame(null)}>
                <RotateCcw size={16} aria-hidden="true" /> {k.newGame}
              </button>
            </div>
          ) : (
            <div className="bf-row">
              <button type="button" className="btn btn-quiet btn-sm" onClick={askHint} disabled={thinking}>
                <Lightbulb size={14} aria-hidden="true" /> {k.hint}
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => setGame({ ...game, over: { text: t.play.loss, result: game.side === "white" ? "0-1" : "1-0", reason: t.play.reasons.resign, checkmate: false } })}
              >
                <Flag size={14} aria-hidden="true" /> {k.resign}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
