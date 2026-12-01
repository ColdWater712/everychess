"use client";

import { Chess } from "chess.js";
import { ArrowUpDown, Check, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Copy, CornerUpLeft, Download, Save, SquarePlus, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Board, type Arrow } from "./Board";
import { EvalBar } from "./EvalBar";
import { EnginePanel } from "./EnginePanel";
import { AccountDialog, type AccountMode } from "./AccountDialog";
import { Explain } from "./Explain";
import { ImportDialog } from "./ImportDialog";
import { MoveList } from "./MoveList";
import { Review } from "./Review";
import { Topbar } from "./Topbar";
import { CoachPanel } from "./CoachPanel";
import { usePrefs } from "@/lib/prefs";
import { setUser as shareUser } from "@/lib/user";
import Link from "next/link";
import { identify, loadRepertoire, type Repertoire } from "@/lib/openings";
import { Engine, type EngineUpdate } from "@/lib/engine";
import { DICTS, type Lang } from "@/lib/i18n";
import { ApiError, api, type MoveExplanation, type ServerAnalysis, type User } from "@/lib/api";
import type { Level } from "@/lib/accounts";
import { GLYPH, formatScore, reviewMove, type Classification, type MoveReview, type PositionEval } from "@/lib/review";
import {
  addMove,
  deleteFrom,
  emptyTree,
  isOnMainline,
  loadInput,
  mainline,
  pathTo,
  promoteVariation,
  pvToSan,
  toPgn,
  uciToSan,
  type GameTree,
} from "@/lib/tree";

const LIVE_DEPTH: Record<Level, number> = { beginner: 16, advanced: 20, master: 24 };
const LIVE_PV: Record<Level, number> = { beginner: 1, advanced: 3, master: 5 };
const REVIEW_DEPTH: Record<Level, number> = { beginner: 12, advanced: 13, master: 15 };
const SERVER_DEPTH: Record<Level, number> = { beginner: 16, advanced: 18, master: 22 };

type ReviewState = {
  status: "idle" | "running" | "done";
  progress: { done: number; total: number };
  evals: Record<string, PositionEval>;
  reviews: Record<string, MoveReview>;
  key: string;
  source: "browser" | "server";
  analysisId?: string;
  engine?: string;
  depth?: number;
};

const EMPTY_REVIEW: ReviewState = { status: "idle", progress: { done: 0, total: 0 }, evals: {}, reviews: {}, key: "", source: "browser" };

const keyOf = (t: GameTree) => mainline(t).map((n) => n.uci ?? n.fen).join(" ");

/** Maps a server analysis onto the main line of a tree, or null when the moves differ. */
function fromServer(t: GameTree, a: ServerAnalysis): ReviewState | null {
  const ml = mainline(t);
  if (a.evals.length !== ml.length || a.evals.some((e, i) => (ml[i].uci ?? null) !== e.move_uci)) return null;
  const evals: Record<string, PositionEval> = {};
  const reviews: Record<string, MoveReview> = {};
  a.evals.forEach((e, i) => {
    const n = ml[i];
    evals[n.id] = { score: { type: e.score_type, value: e.score_value }, best: e.best_uci, pv: e.pv, depth: e.depth };
    if (i > 0 && e.classification) {
      const prev = a.evals[i - 1];
      reviews[n.id] = {
        classification: e.classification as Classification,
        loss: e.loss ?? 0,
        accuracy: e.accuracy ?? 0,
        before: { type: prev.score_type, value: prev.score_value },
        after: { type: e.score_type, value: e.score_value },
        bestUci: prev.best_uci,
        bestPv: prev.pv,
      };
    }
  });
  return {
    status: "done",
    progress: { done: ml.length - 1, total: ml.length - 1 },
    evals,
    reviews,
    key: keyOf(t),
    source: "server",
    analysisId: a.id,
    engine: a.engine_version ?? "Stockfish",
    depth: a.depth,
  };
}

type Settings = { lang: Lang; level: Level; engineOn: boolean };

function terminalEval(fen: string): PositionEval | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { score: { type: "cp", value: c.turn() === "w" ? -10000 : 10000 }, best: null, pv: [], depth: 0 };
  if (c.isDraw() || c.isStalemate()) return { score: { type: "cp", value: 0 }, best: null, pv: [], depth: 0 };
  return null;
}

export function Analysis() {
  const [settings, setSettings] = useState<Settings>({ lang: "id", level: "advanced", engineOn: true });
  const [prefs, setPrefs] = usePrefs();
  const [tree, setTree] = useState<GameTree>(() => emptyTree());
  const [currentId, setCurrentId] = useState<string>(tree.rootId);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [importOpen, setImportOpen] = useState(false);
  const [live, setLive] = useState<{ fen: string; update: EngineUpdate } | null>(null);
  const [engineStatus, setEngineStatus] = useState<"idle" | "loading" | "running" | "failed">("idle");
  const [review, setReview] = useState<ReviewState>(EMPTY_REVIEW);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [account, setAccount] = useState<{ open: boolean; mode: AccountMode }>({ open: false, mode: "signin" });
  const [saved, setSaved] = useState<{ id: string; pgn: string } | null>(null);
  const [gamesVersion, setGamesVersion] = useState(0);
  const [server, setServer] = useState<{ status: "idle" | "queued" | "running"; done: number; total: number }>({ status: "idle", done: 0, total: 0 });
  const serverToken = useRef(0);
  const [explanations, setExplanations] = useState<Record<string, MoveExplanation>>({});
  const [loaded, setLoaded] = useState(false);

  const t = DICTS[settings.lang];
  const liveEngine = useRef<Engine | null>(null);
  const reviewEngine = useRef<Engine | null>(null);
  const reviewToken = useRef(0);

  const node = tree.nodes[currentId] ?? tree.nodes[tree.rootId];
  const line = useMemo(() => mainline(tree), [tree]);
  const lineKey = line.map((n) => n.uci ?? n.fen).join(" ");
  const chess = useMemo(() => new Chess(node.fen), [node.fen]);

  // Restore settings and the last game after hydration
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("ec:settings") ?? "null");
      const browserLang: Lang = navigator.language.toLowerCase().startsWith("id") ? "id" : "en";
      const next: Settings = { lang: browserLang, level: "advanced", engineOn: true, ...(s ?? {}) };
      const pgn = localStorage.getItem("ec:pgn");
      /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from storage after hydration */
      setSettings(next);
      if (pgn) {
        const restored = loadInput(pgn);
        setTree(restored);
        const ml = mainline(restored);
        setCurrentId(ml[ml.length - 1].id);
        const savedRef = JSON.parse(localStorage.getItem("ec:saved") ?? "null");
        if (savedRef?.pgn === pgn) setSaved(savedRef);
      }
    } catch {}
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!loaded) return;
    localStorage.setItem("ec:settings", JSON.stringify(settings));
    document.documentElement.lang = settings.lang;
  }, [settings, loaded]);

  useEffect(() => {
    if (!loaded) return;
    if (tree.nodes[tree.rootId].children.length || tree.headers.FEN) localStorage.setItem("ec:pgn", toPgn(tree));
    else localStorage.removeItem("ec:pgn");
  }, [tree, loaded]);

  // A saved game opened from the profile page arrives as ?game=<id>
  useEffect(() => {
    if (!loaded) return;
    const id = new URLSearchParams(window.location.search).get("game");
    if (!id) return;
    history.replaceState(null, "", "/analysis");
    openSavedGame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, after the restore
  }, [loaded]);

  // Who is signed in; the account's level and language win over this browser's
  useEffect(() => {
    let live = true;
    api
      .me()
      .then((u) => {
        if (!live) return;
        setUser(u);
        setSettings((s) => ({ ...s, level: u.level, lang: u.lang }));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!user || (user.level === settings.level && user.lang === settings.lang)) return;
    const id = setTimeout(() => {
      api
        .updateMe({ level: settings.level, lang: settings.lang })
        .then(setUser)
        .catch(() => {});
    }, 600);
    return () => clearTimeout(id);
  }, [settings.level, settings.lang, user]);

  useEffect(() => {
    if (!loaded) return;
    if (saved) localStorage.setItem("ec:saved", JSON.stringify(saved));
    else localStorage.removeItem("ec:saved");
  }, [saved, loaded]);

  useEffect(() => {
    return () => {
      liveEngine.current?.dispose();
      reviewEngine.current?.dispose();
    };
  }, []);

  // Live analysis of the shown position
  const gameOver = chess.isCheckmate() ? t.checkmate : chess.isStalemate() ? t.stalemate : chess.isDraw() ? t.draw : null;

  useEffect(() => {
    if (!loaded) return;
    if (!settings.engineOn || gameOver) {
      liveEngine.current?.stop();
      return;
    }
    if (!liveEngine.current) liveEngine.current = new Engine();
    const fen = node.fen;
    let cancelled = false;
    liveEngine.current
      .analyse(fen, {
        multipv: LIVE_PV[settings.level],
        depth: LIVE_DEPTH[settings.level],
        onUpdate: (u) => {
          if (cancelled) return;
          setEngineStatus("running");
          setLive({ fen, update: u });
        },
      })
      .catch(() => !cancelled && setEngineStatus("failed"));
    return () => {
      cancelled = true;
    };
  }, [node.fen, settings.engineOn, settings.level, gameOver, loaded]);

  const liveUpdate = live && live.fen === node.fen && settings.engineOn ? live.update : null;

  // Navigation
  const go = useCallback(
    (dir: "first" | "prev" | "next" | "last") => {
      const n = tree.nodes[currentId];
      if (dir === "prev" && n.parent) setCurrentId(n.parent);
      if (dir === "next" && n.children[0]) setCurrentId(n.children[0]);
      if (dir === "first") setCurrentId(tree.rootId);
      if (dir === "last") {
        let cur = n;
        while (cur.children[0]) cur = tree.nodes[cur.children[0]];
        setCurrentId(cur.id);
      }
    },
    [tree, currentId],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || importOpen) return;
      const target = e.composedPath()[0] as HTMLElement;
      if (target?.matches?.(':read-write, select, input, [role="grid"] *, [role="tab"]')) return;
      const map: Record<string, "first" | "prev" | "next" | "last"> = { ArrowLeft: "prev", ArrowRight: "next", Home: "first", End: "last" };
      const dir = map[e.key];
      if (!dir) return;
      e.preventDefault();
      go(dir);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, importOpen]);

  function play(m: { from: string; to: string; promotion?: string } | string) {
    const r = addMove(tree, currentId, m);
    if (!r) return;
    setTree(r.tree);
    setCurrentId(r.id);
  }

  function playUci(uci: string) {
    play({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }

  function loadTree(next: GameTree, savedRef: { id: string } | null = null) {
    cancelReview();
    serverToken.current++;
    setServer({ status: "idle", done: 0, total: 0 });
    setTree(next);
    setSaved(savedRef ? { id: savedRef.id, pgn: toPgn(next) } : null);
    setReview(EMPTY_REVIEW);
    const ml = mainline(next);
    setCurrentId(ml[0].id);
    const nameMatch = (s?: string) => (s ?? "").toLowerCase();
    let saved: Record<string, string> = {};
    try {
      saved = JSON.parse(localStorage.getItem("ec:usernames") ?? "{}");
    } catch {}
    const mine = Object.values(saved).map(nameMatch).filter(Boolean);
    setOrientation(mine.includes(nameMatch(next.headers.Black)) && !mine.includes(nameMatch(next.headers.White)) ? "black" : "white");
  }

  // Whole-game review
  function cancelReview() {
    reviewToken.current++;
    reviewEngine.current?.stop();
    setReview((r) => ({ ...r, status: Object.keys(r.reviews).length ? "done" : "idle" }));
  }

  async function runReview() {
    const token = ++reviewToken.current;
    if (!reviewEngine.current) reviewEngine.current = new Engine();
    const nodes = line;
    const evals: Record<string, PositionEval> = {};
    const reviews: Record<string, MoveReview> = {};
    const key = lineKey;
    setReview({ status: "running", progress: { done: 0, total: nodes.length - 1 }, evals, reviews, key, source: "browser" });
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      let ev = terminalEval(n.fen);
      if (!ev) {
        try {
          const res = await reviewEngine.current.analyse(n.fen, { multipv: 1, depth: REVIEW_DEPTH[settings.level] });
          if (token !== reviewToken.current) return;
          const top = res.lines[0];
          if (!top) continue;
          ev = { score: top.score, best: res.bestmove ?? top.pv[0] ?? null, pv: top.pv, depth: top.depth };
        } catch {
          setEngineStatus("failed");
          return;
        }
      }
      if (token !== reviewToken.current) return;
      evals[n.id] = ev;
      if (i > 0 && evals[nodes[i - 1].id] && n.uci) {
        const whiteMoved = nodes[i - 1].fen.split(" ")[1] === "w";
        reviews[n.id] = reviewMove(evals[nodes[i - 1].id], ev, n.uci, whiteMoved);
      }
      setReview({ status: "running", progress: { done: i, total: nodes.length - 1 }, evals: { ...evals }, reviews: { ...reviews }, key, source: "browser" });
    }
    if (token === reviewToken.current)
      setReview({ status: "done", progress: { done: nodes.length - 1, total: nodes.length - 1 }, evals, reviews, key, source: "browser" });
  }

  // Account, saved games and server analysis
  const say = (text: string, tone: "ok" | "error" = "ok") => setToast({ text, tone });
  const apiError = (e: unknown) => t.account.errors[e instanceof ApiError ? e.code : "error"] ?? t.account.errors.error;
  const currentPgn = toPgn(tree);
  const dirty = !saved || saved.pgn !== currentPgn;
  const hasMoves = line.length > 1;

  function openAccount(mode: AccountMode) {
    setAccount({ open: true, mode });
  }

  async function saveGame(): Promise<string | null> {
    if (!user) {
      openAccount("signin");
      return null;
    }
    const site = tree.headers.Site ?? "";
    const source = site.includes("lichess") ? "lichess" : site.includes("chess.com") ? "chesscom" : "manual";
    try {
      const pgn = currentPgn;
      const g = saved ? await api.updateGame(saved.id, { pgn }) : await api.saveGame({ pgn, source });
      setSaved({ id: g.id, pgn });
      setGamesVersion((v) => v + 1);
      say(t.account.saved);
      return g.id;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setSaved(null);
      say(apiError(e), "error");
      return null;
    }
  }

  async function pollServer(analysisId: string, forTree: GameTree, token: number) {
    for (;;) {
      if (token !== serverToken.current) return;
      let a: ServerAnalysis;
      try {
        a = await api.analysis(analysisId);
      } catch (e) {
        setServer({ status: "idle", done: 0, total: 0 });
        say(apiError(e), "error");
        return;
      }
      if (token !== serverToken.current) return;
      if (a.status === "done") {
        setServer({ status: "idle", done: 0, total: 0 });
        const r = fromServer(forTree, a);
        if (r) setReview(r);
        return;
      }
      if (a.status === "failed") {
        setServer({ status: "idle", done: 0, total: 0 });
        say(t.account.status.failed, "error");
        return;
      }
      setServer({ status: a.status, done: a.progress, total: a.total });
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  async function runServerReview() {
    if (!user) {
      openAccount("signin");
      return;
    }
    const id = dirty ? await saveGame() : saved!.id;
    if (!id) return;
    const token = ++serverToken.current;
    cancelReview();
    try {
      const a = await api.requestAnalysis(id, SERVER_DEPTH[settings.level]);
      setServer({ status: a.status === "running" ? "running" : "queued", done: a.progress, total: a.total });
      await pollServer(a.id, tree, token);
    } catch (e) {
      setServer({ status: "idle", done: 0, total: 0 });
      say(apiError(e), "error");
    }
  }

  async function openSavedGame(id: string) {
    try {
      const g = await api.game(id);
      const next = loadInput(g.pgn);
      loadTree(next, { id: g.id });
      setAccount((a) => ({ ...a, open: false }));
      const latest = g.latest_analysis;
      if (latest?.status === "done") {
        const a = await api.analysis(latest.id);
        const r = fromServer(next, a);
        if (r) setReview(r);
      } else if (latest && (latest.status === "queued" || latest.status === "running")) {
        const token = ++serverToken.current;
        setServer({ status: latest.status, done: latest.progress, total: latest.total });
        pollServer(latest.id, next, token);
      }
    } catch (e) {
      say(apiError(e), "error");
    }
  }

  // Name of the opening reached by the shown position (only for games from the starting position)
  const [rep, setRep] = useState<Repertoire | null>(null);
  useEffect(() => {
    loadRepertoire().then(setRep, () => {});
  }, []);
  const openingHere = useMemo(() => {
    if (!rep || tree.headers.FEN) return null;
    const san = pathTo(tree, currentId)
      .map((n) => n.san)
      .filter((x): x is string => !!x);
    return identify(rep, san)?.opening ?? null;
  }, [rep, tree, currentId]);

  const stale = review.key !== "" && review.key !== lineKey;
  const reviewsShown = stale ? {} : review.reviews;

  // Arrows: the engine's first moves, strongest drawn heaviest
  const arrows: Arrow[] = useMemo(() => {
    if (!liveUpdate || gameOver || !prefs.engineArrows) return [];
    const lines = settings.level === "beginner" ? liveUpdate.lines.slice(0, 1) : liveUpdate.lines.slice(0, 3);
    return lines
      .filter((l) => l.pv[0])
      .map((l, i) => ({ from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), weight: i === 0 ? 1 : 0.45 - i * 0.1 }));
  }, [liveUpdate, gameOver, settings.level, prefs.engineArrows]);

  const reviewOfCurrent = reviewsShown[node.id];
  const parent = node.parent ? tree.nodes[node.parent] : null;
  const evalForBar = liveUpdate?.lines[0]?.score ?? (stale ? null : review.evals[node.id]?.score) ?? terminalEval(node.fen)?.score ?? null;

  async function copyText(text: string, okMsg: string) {
    try {
      await navigator.clipboard.writeText(text);
      say(okMsg);
    } catch {
      say(t.copyFailed, "error");
    }
  }

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.tone === "error" ? 5000 : 2000);
    return () => clearTimeout(id);
  }, [toast]);

  function downloadPgn() {
    const blob = new Blob([toPgn(tree)], { type: "application/x-chess-pgn" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const w = tree.headers.White && tree.headers.White !== "?" ? tree.headers.White : "white";
    const b = tree.headers.Black && tree.headers.Black !== "?" ? tree.headers.Black : "black";
    a.download = `everychess-${w}-${b}.pgn`.replace(/[^\w.-]+/g, "_");
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const players = {
    white: { name: tree.headers.White && tree.headers.White !== "?" ? tree.headers.White : t.white, rating: tree.headers.WhiteElo },
    black: { name: tree.headers.Black && tree.headers.Black !== "?" ? tree.headers.Black : t.black, rating: tree.headers.BlackElo },
  };
  const top = orientation === "white" ? "black" : "white";
  const bottom = orientation === "white" ? "white" : "black";
  const onMain = isOnMainline(tree, currentId);
  const moveLabel = (n: { ply: number; san: string | null }) => {
    const before = n.ply - 1;
    return `${Math.floor(before / 2) + 1}${before % 2 === 0 ? "." : "..."} ${n.san}`;
  };

  return (
    <>
      <Topbar
        t={t}
        current="analysis"
        lang={settings.lang}
        onLang={(l) => setSettings({ ...settings, lang: l })}
        skipTo="#board"
        skipLabel={t.skip}
      >
        <button type="button" className="btn btn-primary" onClick={() => setImportOpen(true)} aria-label={t.importGame} title={t.importGame}>
          <Upload size={16} aria-hidden="true" />
          <span className="btn-label-wide">{t.importGame}</span>
        </button>
      </Topbar>

      <main className="workspace" id="board" tabIndex={-1}>
        <div className="stage">
          <EvalBar score={evalForBar} orientation={orientation} locale={t.locale} label={t.engine} />
          <div className="board-col">
            <div className="player">
              <span className="side-chip" data-side={top === "white" ? "w" : "b"} aria-hidden="true" />
              <span className="player-name">{players[top].name}</span>
              {players[top].rating && <span className="player-rating">{players[top].rating}</span>}
            </div>
            <Board fen={node.fen} orientation={orientation} lastMove={node.uci} arrows={arrows} onMove={play} t={t} />
            <div className="player">
              <span className="side-chip" data-side={bottom === "white" ? "w" : "b"} aria-hidden="true" />
              <span className="player-name">{players[bottom].name}</span>
              {players[bottom].rating && <span className="player-rating">{players[bottom].rating}</span>}
              {tree.headers.Result && tree.headers.Result !== "*" && <span className="player-result">{tree.headers.Result}</span>}
            </div>
            <div className="controls" role="toolbar" aria-label={t.moves}>
              <button type="button" className="icon-btn" aria-label={t.flip} title={t.flip} onClick={() => setOrientation(orientation === "white" ? "black" : "white")}>
                <ArrowUpDown size={18} aria-hidden="true" />
              </button>
              <span className="controls-gap" />
              <button type="button" className="icon-btn" aria-label={t.first} title={t.first} onClick={() => go("first")} disabled={!node.parent}>
                <ChevronFirst size={18} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn icon-btn-wide" aria-label={t.prev} title={t.prev} onClick={() => go("prev")} disabled={!node.parent}>
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn icon-btn-wide" aria-label={t.next} title={t.next} onClick={() => go("next")} disabled={!node.children.length}>
                <ChevronRight size={20} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn" aria-label={t.last} title={t.last} onClick={() => go("last")} disabled={!node.children.length}>
                <ChevronLast size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <aside className="side">
          <EnginePanel
            on={settings.engineOn}
            status={engineStatus === "failed" ? "failed" : liveUpdate ? "running" : "loading"}
            update={liveUpdate}
            fen={node.fen}
            level={settings.level}
            gameOver={gameOver}
            onToggle={() => setSettings({ ...settings, engineOn: !settings.engineOn })}
            onPlay={playUci}
            t={t}
          />

          {settings.engineOn && !gameOver && (
            <CoachPanel fen={node.fen} update={liveUpdate} coach={prefs.coach} onCoach={(id) => setPrefs({ coach: id })} onPlay={playUci} lang={settings.lang} t={t} />
          )}

          {reviewOfCurrent && parent && node.uci && (
            <section className="verdict" data-class={reviewOfCurrent.classification} aria-live="polite">
              <p className="verdict-head">
                <span className="glyph glyph-lg" data-class={reviewOfCurrent.classification} aria-hidden="true">
                  {GLYPH[reviewOfCurrent.classification] || <Check size={15} strokeWidth={2.5} />}
                </span>
                <span className="verdict-move">{moveLabel(node)}</span>
                <span className="verdict-class">{t.classes[reviewOfCurrent.classification]}</span>
              </p>
              {!explanations[`${review.analysisId}:${node.id}:${settings.lang}:${settings.level}:${prefs.coach}`] && (
              <p className="verdict-text">
                {reviewOfCurrent.classification === "best"
                  ? t.explain.best(node.san!)
                  : reviewOfCurrent.classification === "excellent" || reviewOfCurrent.classification === "good"
                    ? t.explain.close(node.san!, uciToSan(parent.fen, reviewOfCurrent.bestUci ?? ""))
                    : t.explain.worse(
                        node.san!,
                        uciToSan(parent.fen, reviewOfCurrent.bestUci ?? ""),
                        formatScore(reviewOfCurrent.before, t.locale),
                        formatScore(reviewOfCurrent.after, t.locale),
                      )}
              </p>
              )}
              {reviewOfCurrent.classification !== "best" && reviewOfCurrent.bestPv.length > 0 && (
                <p className="verdict-line">
                  <span className="verdict-line-label">{t.explain.line}</span>
                  <button type="button" className="line-moves" onClick={() => setCurrentId(parent.id) /* back to the moment of choice */}>
                    {pvToSan(parent.fen, reviewOfCurrent.bestPv, 8).join(" ")}
                  </button>
                </p>
              )}
              {line.some((n) => n.id === node.id) && (
                <Explain
                  coach={prefs.coach}
                  key={node.id}
                  analysisId={!stale && review.source === "server" ? (review.analysisId ?? null) : null}
                  ply={line.findIndex((n) => n.id === node.id)}
                  lang={settings.lang}
                  level={settings.level}
                  cached={explanations[`${review.analysisId}:${node.id}:${settings.lang}:${settings.level}:${prefs.coach}`]}
                  onResult={(e) => setExplanations((m) => ({ ...m, [`${review.analysisId}:${node.id}:${settings.lang}:${settings.level}:${prefs.coach}`]: e }))}
                  onServerRun={runServerReview}
                  serverBusy={server.status !== "idle"}
                  t={t}
                />
              )}
            </section>
          )}

          <section className="movelist" aria-label={t.moves}>
            {openingHere && (
              <Link className="opening-tag" href={`/openings?o=${openingHere.slug}`}>
                <span className="eco-chip">{openingHere.eco}</span>
                <span className="opening-tag-name">{openingHere.name}</span>
              </Link>
            )}
            <MoveList tree={tree} currentId={currentId} reviews={reviewsShown} onSelect={setCurrentId} t={t} />
            {!onMain && (
              <div className="var-tools" role="group" aria-label={t.variationTools}>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setTree(promoteVariation(tree, pathTo(tree, currentId).find((n, i, arr) => i > 0 && tree.nodes[arr[i - 1].id].children[0] !== n.id)!.id))}>
                  <CornerUpLeft size={14} aria-hidden="true" /> {t.promoteVar}
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => {
                    const p = tree.nodes[currentId].parent!;
                    setTree(deleteFrom(tree, currentId));
                    setCurrentId(p);
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" /> {t.deleteFrom}
                </button>
              </div>
            )}
            <div className="movelist-tools">
              {hasMoves && (
                <button type="button" className="btn btn-quiet btn-sm" onClick={saveGame} disabled={!!saved && !dirty}>
                  <Save size={14} aria-hidden="true" /> {saved && !dirty ? t.account.saved : saved ? t.account.saveChanges : t.account.save}
                </button>
              )}
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => copyText(toPgn(tree), t.copied)}>
                <Copy size={14} aria-hidden="true" /> {t.exportPgn}
              </button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={downloadPgn}>
                <Download size={14} aria-hidden="true" /> {t.downloadPgn}
              </button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => copyText(node.fen, t.fenCopied)}>
                <Copy size={14} aria-hidden="true" /> {t.copyFen}
              </button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => loadTree(emptyTree())}>
                <SquarePlus size={14} aria-hidden="true" /> {t.newBoard}
              </button>
              <span className="toast" role="status" data-tone={toast?.tone}>
                {toast && (
                  <>
                    {toast.tone === "ok" && <Check size={14} aria-hidden="true" />} {toast.text}
                  </>
                )}
              </span>
            </div>
          </section>
        </aside>

        <div className="below">
          <Review
            line={line}
            evals={stale ? {} : review.evals}
            reviews={reviewsShown}
            currentId={currentId}
            status={review.status}
            progress={review.progress}
            stale={stale}
            onRun={runReview}
            onCancel={cancelReview}
            source={!stale && review.status === "done" && review.source === "server" ? { engine: review.engine ?? "Stockfish", depth: review.depth ?? 0 } : undefined}
            server={{ status: server.status, done: server.done, total: server.total, depth: SERVER_DEPTH[settings.level] }}
            onServerRun={runServerReview}
            onSelect={setCurrentId}
            t={t}
          />
        </div>
      </main>

      <footer className="footer">
        <p>
          {t.footer}{" "}
          <a href="https://github.com/ColdWater712/everychess">{t.source}</a>
        </p>
      </footer>

      <AccountDialog
        open={account.open}
        mode={account.mode}
        onMode={(mode) => setAccount((a) => ({ ...a, mode }))}
        onClose={() => setAccount((a) => ({ ...a, open: false }))}
        user={user}
        onUser={(u) => {
          setUser(u);
          shareUser(u);
          if (u) setSettings((s) => ({ ...s, level: u.level, lang: u.lang }));
          else setSaved(null);
        }}
        onOpenGame={openSavedGame}
        gamesVersion={gamesVersion}
        level={settings.level}
        lang={settings.lang}
        t={t}
      />

      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onLoad={loadTree}
        level={settings.level}
        onLevel={(l) => setSettings({ ...settings, level: l })}
        t={t}
      />
    </>
  );
}
