"use client";

import { Chess, type Move } from "chess.js";
import { Eye, EyeOff, Flag, LoaderCircle, Play, RotateCcw, Search, SquareArrowOutUpRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Board } from "./Board";
import { Topbar } from "./Topbar";
import { Engine } from "@/lib/engine";
import { DICTS, type Dict, type Lang } from "@/lib/i18n";
import { useSharedSettings } from "@/lib/settings";

type View = "hidden" | "empty" | "pieces";
type Side = "white" | "black";
type Strength = { id: string; label: string; elo?: number; skill?: number };

const STRENGTHS: Strength[] = [
  { id: "s0", label: "~1000", skill: 0 },
  { id: "1320", label: "1320", elo: 1320 },
  { id: "1600", label: "1600", elo: 1600 },
  { id: "1900", label: "1900", elo: 1900 },
  { id: "2200", label: "2200", elo: 2200 },
  { id: "2600", label: "2600", elo: 2600 },
  { id: "full", label: "" },
];

const EMPTY_FEN = "8/8/8/8/8/8/8/8 w - - 0 1";
const PEEK_MS = 4000;

type Setup = { color: Side | "random"; strength: string; view: View; showMoves: boolean; speak: boolean };
type Game = { pgn: string; side: Side; strength: Strength; peeks: number; resigned: boolean };

/** Reads a typed move leniently: SAN in any case for pieces, 0-0 for castling, or coordinates. */
export function parseMove(chess: Chess, raw: string): { move: Move } | { error: "illegal" | "ambiguous" } {
  let s = raw.trim().replace(/\s+/g, "");
  if (!s) return { error: "illegal" };
  if (/^[0o]-?[0o](-?[0o])?[+#]?$/i.test(s)) s = s.replace(/[+#]/g, "").length > 3 ? "O-O-O" : "O-O";
  const tries = [s];
  const coord = s.match(/^([a-h][1-8])-?([a-h][1-8])=?([qrbn])?$/i);
  if (coord) {
    try {
      return { move: chess.move({ from: coord[1].toLowerCase(), to: coord[2].toLowerCase(), promotion: coord[3]?.toLowerCase() }) };
    } catch {
      return { error: "illegal" };
    }
  }
  if (/^[nrqk]/.test(s)) tries.push(s[0].toUpperCase() + s.slice(1));
  if (/^b[a-h]?[1-8]?x?[a-h][1-8]/.test(s)) tries.push("B" + s.slice(1));
  for (const t of tries) {
    try {
      return { move: chess.move(t) };
    } catch {}
  }
  // A piece move without the needed disambiguation
  const m = s.match(/^([NBRQK])x?([a-h][1-8])/i);
  if (m) {
    const piece = m[1].toLowerCase();
    const to = m[2].toLowerCase();
    if (chess.moves({ verbose: true }).filter((x) => x.piece === piece && x.to === to).length > 1) return { error: "ambiguous" };
  }
  return { error: "illegal" };
}

function spoken(m: Move, t: Dict): string {
  const b = t.blindfold;
  const words = [];
  if (m.san.startsWith("O-O-O")) words.push(t.locale.startsWith("id") ? "rokade panjang" : "castles queenside");
  else if (m.san.startsWith("O-O")) words.push(t.locale.startsWith("id") ? "rokade pendek" : "castles kingside");
  else {
    words.push(b.pieces[m.piece as keyof typeof b.pieces]);
    if (m.captured) words.push(t.locale.startsWith("id") ? "makan" : "takes");
    words.push(m.to.split("").join(" "));
    if (m.promotion) words.push(t.locale.startsWith("id") ? "promosi" : "promotes to", b.pieces[m.promotion as keyof typeof b.pieces]);
  }
  if (m.san.endsWith("#")) words.push(t.locale.startsWith("id") ? "skakmat" : "checkmate");
  else if (m.san.endsWith("+")) words.push(t.locale.startsWith("id") ? "skak" : "check");
  return words.join(" ");
}

function say(text: string, lang: Lang) {
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang === "id" ? "id-ID" : "en-US";
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function outcome(c: Chess, game: Game, t: Dict): { text: string; result: string } | null {
  const b = t.blindfold;
  const mySide = game.side === "white" ? "w" : "b";
  if (game.resigned) return { text: `${b.over.resigned}. ${b.youLose}`, result: mySide === "w" ? "0-1" : "1-0" };
  if (c.isCheckmate()) {
    const iWon = c.turn() !== mySide;
    return { text: `${b.over.checkmate}. ${iWon ? b.youWin : b.youLose}`, result: c.turn() === "w" ? "0-1" : "1-0" };
  }
  if (!c.isGameOver()) return null;
  const why = c.isStalemate() ? b.over.stalemate : c.isThreefoldRepetition() ? b.over.repetition : c.isInsufficientMaterial() ? b.over.insufficient : b.over.fifty;
  return { text: `${why}.`, result: "1/2-1/2" };
}

export function Blindfold() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const b = t.blindfold;
  const router = useRouter();

  const [setup, setSetup] = useState<Setup>({ color: "white", strength: "1600", view: "hidden", showMoves: true, speak: false });
  const [game, setGame] = useState<Game | null>(null);
  const [thinking, setThinking] = useState(false);
  const [engineError, setEngineError] = useState(false);
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [peeking, setPeeking] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [square, setSquare] = useState("");
  const [squareAnswer, setSquareAnswer] = useState<string | null>(null);
  const engine = useRef<Engine | null>(null);
  const moveInput = useRef<HTMLInputElement>(null);
  const gameId = useRef(0);

  useEffect(() => () => engine.current?.dispose(), []);

  useEffect(() => {
    if (!peeking) return;
    const id = setTimeout(() => setPeeking(false), PEEK_MS);
    return () => clearTimeout(id);
  }, [peeking]);

  const chess = new Chess();
  if (game) chess.loadPgn(game.pgn);
  const history = chess.history();
  const over = game ? outcome(chess, game, t) : null;
  const myTurn = !!game && !over && chess.turn() === (game.side === "white" ? "w" : "b");

  async function engineMove(pgn: string, g: Game, id: number) {
    const c = new Chess();
    c.loadPgn(pgn);
    if (c.isGameOver()) return;
    setThinking(true);
    try {
      engine.current ??= new Engine();
      const uci = await engine.current.play(c.fen(), { elo: g.strength.elo, skill: g.strength.skill, movetimeMs: 800 });
      if (id !== gameId.current || !uci) return;
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      setGame({ ...g, pgn: c.pgn() });
      setStatus(b.engineMoved(m.san) + (c.inCheck() && !c.isCheckmate() ? `. ${b.check}` : ""));
      if (setup.speak) say(spoken(m, t), settings.lang);
    } catch {
      setEngineError(true);
    } finally {
      if (id === gameId.current) setThinking(false);
      moveInput.current?.focus();
    }
  }

  function start() {
    const side: Side = setup.color === "random" ? (Math.random() < 0.5 ? "white" : "black") : setup.color;
    const strength = STRENGTHS.find((s) => s.id === setup.strength)!;
    const g: Game = { pgn: "", side, strength, peeks: 0, resigned: false };
    const id = ++gameId.current;
    setGame(g);
    setRevealed(false);
    setPeeking(false);
    setInput("");
    setInputError(null);
    setSquareAnswer(null);
    setStatus(side === "white" ? b.yourTurn : b.thinking);
    if (side === "black") engineMove("", g, id);
    else requestAnimationFrame(() => moveInput.current?.focus());
  }

  function submitMove(e: React.FormEvent) {
    e.preventDefault();
    if (!game || !myTurn || thinking) return;
    const c = new Chess();
    c.loadPgn(game.pgn);
    const r = parseMove(c, input);
    if ("error" in r) {
      setInputError(r.error === "ambiguous" ? b.ambiguous(input.trim()) : b.illegal(input.trim()));
      return;
    }
    setInput("");
    setInputError(null);
    const g = { ...game, pgn: c.pgn() };
    setGame(g);
    setStatus(b.youMoved(r.move.san));
    engineMove(g.pgn, g, gameId.current);
  }

  function boardMove(m: { from: string; to: string; promotion?: string }) {
    if (!game || !myTurn || thinking) return;
    const c = new Chess();
    c.loadPgn(game.pgn);
    try {
      const mv = c.move(m);
      const g = { ...game, pgn: c.pgn() };
      setGame(g);
      setStatus(b.youMoved(mv.san));
      engineMove(g.pgn, g, gameId.current);
    } catch {}
  }

  function askSquare(e: React.FormEvent) {
    e.preventDefault();
    if (!game) return;
    const sq = square.trim().toLowerCase();
    if (!/^[a-h][1-8]$/.test(sq)) {
      setSquareAnswer(b.askInvalid);
      return;
    }
    const p = chess.get(sq as Parameters<Chess["get"]>[0]);
    setSquareAnswer(p ? b.askPiece(sq, b.pieces[p.type], p.color === "w" ? b.sideWhite : b.sideBlack) : b.askEmpty(sq));
    setGame({ ...game, peeks: game.peeks + 1 });
    setSquare("");
  }

  function peek() {
    if (!game) return;
    if (peeking) {
      setPeeking(false);
      return;
    }
    setPeeking(true);
    setGame({ ...game, peeks: game.peeks + 1 });
  }

  function resign() {
    if (!game || over) return;
    gameId.current++;
    engine.current?.stop();
    setThinking(false);
    setGame({ ...game, resigned: true });
  }

  function analyse() {
    if (!game || !over) return;
    const c = new Chess();
    c.loadPgn(game.pgn);
    const engineName = `Stockfish${game.strength.label ? ` ${game.strength.label}` : ""}`;
    const me = settings.lang === "id" ? "Anda" : "You";
    c.setHeader("Event", b.title);
    c.setHeader("White", game.side === "white" ? me : engineName);
    c.setHeader("Black", game.side === "black" ? me : engineName);
    c.setHeader("Result", over.result);
    localStorage.setItem("ec:pgn", c.pgn());
    localStorage.removeItem("ec:saved");
    router.push("/");
  }

  const view = game ? setup.view : "pieces";
  const showPieces = !game || view === "pieces" || peeking || revealed;
  const last = chess.history({ verbose: true }).at(-1);
  const lastUci = last ? last.from + last.to : null;

  return (
    <>
      <Topbar
        t={t}
        current="blindfold"
        lang={settings.lang}
        level={settings.level}
        onLang={(l) => update({ lang: l })}
        onLevel={(l) => update({ level: l })}
        skipTo="#play"
        skipLabel={t.skip}
      />
      <main className="workspace" id="play" tabIndex={-1}>
        <h1 className="sr-only">{b.title}</h1>
        <div className="stage stage-solo">
          <div className="board-col">
            {view === "hidden" && !showPieces ? (
              <div className="blind-stage" aria-hidden="true">
                <p className="blind-last">{last ? last.san : "·"}</p>
                <p className="blind-turn">{over ? over.text : thinking ? b.thinking : myTurn ? b.yourTurn : ""}</p>
              </div>
            ) : (
              <Board
                fen={showPieces ? chess.fen() : EMPTY_FEN}
                orientation={game?.side ?? (setup.color === "black" ? "black" : "white")}
                lastMove={lastUci}
                arrows={[]}
                onMove={boardMove}
                t={t}
              />
            )}
          </div>
        </div>

        <div className="side side-scroll">
          {!game && (
            <section className="panel" aria-labelledby="bf-setup">
              <h2 id="bf-setup" className="panel-title">
                {b.title}
              </h2>
              <p className="verdict-note">{b.intro}</p>
              <fieldset className="field-group">
                <legend className="panel-label">{b.color}</legend>
                <div className="segmented">
                  {(["white", "black", "random"] as const).map((c) => (
                    <label key={c}>
                      <input type="radio" name="bf-color" checked={setup.color === c} onChange={() => setSetup({ ...setup, color: c })} />
                      <span>{b[c]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="field-group">
                <legend className="panel-label">{b.strength}</legend>
                <div className="segmented segmented-wrap">
                  {STRENGTHS.map((s) => (
                    <label key={s.id}>
                      <input type="radio" name="bf-strength" checked={setup.strength === s.id} onChange={() => setSetup({ ...setup, strength: s.id })} />
                      <span className={s.label ? "mono" : undefined}>{s.label || b.full}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="field-group">
                <legend className="panel-label">{b.view}</legend>
                <div className="segmented">
                  {(["hidden", "empty", "pieces"] as const).map((v) => (
                    <label key={v}>
                      <input type="radio" name="bf-view" checked={setup.view === v} onChange={() => setSetup({ ...setup, view: v })} />
                      <span>{b.views[v]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="check">
                <input type="checkbox" checked={setup.showMoves} onChange={(e) => setSetup({ ...setup, showMoves: e.target.checked })} />
                {b.showMoves}
              </label>
              <label className="check">
                <input type="checkbox" checked={setup.speak} onChange={(e) => setSetup({ ...setup, speak: e.target.checked })} />
                {b.speak}
              </label>
              <button type="button" className="btn btn-primary" onClick={start}>
                <Play size={16} aria-hidden="true" /> {b.start}
              </button>
            </section>
          )}

          {game && (
            <section className="panel" aria-labelledby="bf-move-label">
              <p className="bf-status" role="status" aria-live="polite">
                {thinking && <LoaderCircle className="spin" size={16} aria-hidden="true" />}
                {over ? over.text : status}
              </p>
              {engineError && <p className="field-error">{b.engineFailed}</p>}
              {!over && (
                <form className="bf-form" onSubmit={submitMove}>
                  <label id="bf-move-label" className="panel-label" htmlFor="bf-move">
                    {b.yourMove}
                  </label>
                  <div className="bf-row">
                    <input
                      id="bf-move"
                      ref={moveInput}
                      className="input mono"
                      value={input}
                      onChange={(e) => {
                        setInput(e.target.value);
                        setInputError(null);
                      }}
                      placeholder={b.movePlaceholder}
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      aria-invalid={inputError ? true : undefined}
                      aria-describedby={inputError ? "bf-move-error" : undefined}
                      disabled={!myTurn || thinking}
                    />
                    <button type="submit" className="btn btn-primary" disabled={!myTurn || thinking || !input.trim()}>
                      {b.play}
                    </button>
                  </div>
                  {inputError && (
                    <p id="bf-move-error" className="field-error" role="alert">
                      {inputError}
                    </p>
                  )}
                </form>
              )}
              {over ? (
                <div className="bf-actions">
                  <button type="button" className="btn btn-primary" onClick={analyse}>
                    <SquareArrowOutUpRight size={16} aria-hidden="true" /> {b.analyse}
                  </button>
                  {view !== "pieces" && (
                    <button type="button" className="btn btn-quiet" onClick={() => setRevealed(true)} disabled={revealed}>
                      <Eye size={16} aria-hidden="true" /> {b.reveal}
                    </button>
                  )}
                  <button type="button" className="btn btn-quiet" onClick={() => setGame(null)}>
                    <RotateCcw size={16} aria-hidden="true" /> {b.newGame}
                  </button>
                  <p className="verdict-note">{b.stats(Math.ceil(history.length / 2), game.peeks)}</p>
                </div>
              ) : (
                <>
                  {view !== "pieces" && (
                    <div className="bf-row bf-tools">
                      <button type="button" className="btn btn-quiet btn-sm" onClick={peek} aria-pressed={peeking}>
                        {peeking ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        {peeking ? b.peekHide : b.peek}
                      </button>
                      <span className="verdict-note">{b.peeks(game.peeks)}</span>
                    </div>
                  )}
                  <form className="bf-row" onSubmit={askSquare}>
                    <label className="sr-only" htmlFor="bf-square">
                      {b.ask}
                    </label>
                    <input
                      id="bf-square"
                      className="input mono bf-square"
                      value={square}
                      onChange={(e) => setSquare(e.target.value)}
                      placeholder={b.askPlaceholder}
                      maxLength={2}
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                    />
                    <button type="submit" className="btn btn-quiet btn-sm">
                      <Search size={14} aria-hidden="true" /> {b.ask}
                    </button>
                  </form>
                  {squareAnswer && (
                    <p className="verdict-note" role="status">
                      {squareAnswer}
                    </p>
                  )}
                  <div className="bf-row">
                    <button type="button" className="btn btn-quiet btn-sm" onClick={resign}>
                      <Flag size={14} aria-hidden="true" /> {b.resign}
                    </button>
                  </div>
                </>
              )}
            </section>
          )}

          {game && (setup.showMoves || over) && (
            <section className="panel" aria-labelledby="bf-moves">
              <h2 id="bf-moves" className="panel-label">
                {b.moves}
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
                <p className="verdict-note">{b.noMoves}</p>
              )}
            </section>
          )}
        </div>
      </main>
    </>
  );
}
