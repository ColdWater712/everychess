"use client";

/**
 * A small UCI client around the Stockfish WebAssembly worker.
 * Jobs run one at a time: a new job stops the running one and waits for its
 * `bestmove` before the next `position` is sent, so output never mixes.
 */

export type Score = { type: "cp" | "mate"; value: number };

export type EngineLine = {
  multipv: number;
  depth: number;
  /** Score from White's point of view. */
  score: Score;
  pv: string[];
};

export type EngineUpdate = {
  depth: number;
  nodes: number;
  nps: number;
  lines: EngineLine[];
};

type Job = {
  fen: string;
  multipv: number;
  /** The `go` command arguments, e.g. "depth 18" or "movetime 1000" */
  go: string;
  /** UCI options to set before the search */
  options: Record<string, string>;
  onUpdate?: (u: EngineUpdate) => void;
  resolve: (u: EngineUpdate & { bestmove: string | null }) => void;
  reject: (e: Error) => void;
};

const ENGINE_URL = "/stockfish/stockfish-19-lite-single.js";
/** Analysis always runs at full strength */
const ANALYSE_OPTIONS = { UCI_LimitStrength: "false", "Skill Level": "20" };

export class Engine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private current: Job | null = null;
  private pending: Job | null = null;
  private lines = new Map<number, EngineLine>();
  private stats = { depth: 0, nodes: 0, nps: 0 };
  private whiteToMove = true;
  private waitingForBestmove = false;
  private configured = new Map<string, string>();

  private boot(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      try {
        this.worker = new Worker(ENGINE_URL);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
        return;
      }
      const onBoot = (ev: MessageEvent) => {
        const line = String(ev.data);
        if (line === "uciok") this.send("isready");
        if (line === "readyok") {
          this.worker?.removeEventListener("message", onBoot);
          this.worker?.addEventListener("message", (e) => this.onLine(String(e.data)));
          resolve();
        }
      };
      this.worker.addEventListener("message", onBoot);
      this.worker.addEventListener("error", () => reject(new Error("engine-load-failed")));
      this.send("uci");
    });
    return this.ready;
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  /** Analyse a position. Any running analysis is stopped and its promise resolves early. */
  analyse(
    fen: string,
    opts: { multipv: number; depth: number; onUpdate?: (u: EngineUpdate) => void },
  ): Promise<EngineUpdate & { bestmove: string | null }> {
    return this.run({ fen, multipv: opts.multipv, go: `depth ${opts.depth}`, options: ANALYSE_OPTIONS, onUpdate: opts.onUpdate });
  }

  /**
   * Choose a move to play. `elo` limits strength (Stockfish accepts 1320 to 3190);
   * `skill` 0-20 goes weaker than that; neither means full strength.
   */
  async play(fen: string, opts: { elo?: number; skill?: number; movetimeMs: number }): Promise<string | null> {
    const options: Record<string, string> = {
      UCI_LimitStrength: opts.elo ? "true" : "false",
      "Skill Level": String(opts.skill ?? 20),
    };
    if (opts.elo) options.UCI_Elo = String(opts.elo);
    const r = await this.run({ fen, multipv: 1, go: `movetime ${opts.movetimeMs}`, options });
    return r.bestmove;
  }

  private run(spec: Omit<Job, "resolve" | "reject">): Promise<EngineUpdate & { bestmove: string | null }> {
    return new Promise((resolve, reject) => {
      const job: Job = { ...spec, resolve, reject };
      if (this.pending) this.pending.resolve({ ...this.snapshot(), bestmove: null });
      this.pending = job;
      this.boot()
        .then(() => this.pump())
        .catch((e) => {
          this.pending = null;
          reject(e);
        });
    });
  }

  stop() {
    if (this.pending) {
      this.pending.resolve({ ...this.snapshot(), bestmove: null });
      this.pending = null;
    }
    if (this.current && !this.waitingForBestmove) {
      this.waitingForBestmove = true;
      this.send("stop");
    }
  }

  private pump() {
    if (this.current) {
      if (!this.waitingForBestmove) {
        this.waitingForBestmove = true;
        this.send("stop");
      }
      return;
    }
    const job = this.pending;
    if (!job) return;
    this.pending = null;
    this.current = job;
    this.lines.clear();
    this.stats = { depth: 0, nodes: 0, nps: 0 };
    this.whiteToMove = job.fen.split(" ")[1] !== "b";
    for (const [name, value] of Object.entries({ ...job.options, MultiPV: String(job.multipv) })) {
      if (this.configured.get(name) === value) continue;
      this.send(`setoption name ${name} value ${value}`);
      this.configured.set(name, value);
    }
    this.send(`position fen ${job.fen}`);
    this.send(`go ${job.go}`);
  }

  private snapshot(): EngineUpdate {
    const lines = [...this.lines.values()].sort((a, b) => a.multipv - b.multipv);
    return { ...this.stats, lines };
  }

  private onLine(line: string) {
    const job = this.current;
    if (!job) return;
    if (line.startsWith("info") && line.includes(" pv ")) {
      const t = line.split(" ");
      const get = (k: string) => {
        const i = t.indexOf(k);
        return i >= 0 ? t[i + 1] : undefined;
      };
      const depth = Number(get("depth") ?? 0);
      const multipv = Number(get("multipv") ?? 1);
      const si = t.indexOf("score");
      if (si < 0) return;
      const type = t[si + 1] === "mate" ? "mate" : "cp";
      let value = Number(t[si + 2]);
      if (!this.whiteToMove) value = -value;
      const pv = t.slice(t.indexOf("pv") + 1);
      this.lines.set(multipv, { multipv, depth, score: { type, value }, pv });
      this.stats = {
        depth: Math.max(this.stats.depth, depth),
        nodes: Number(get("nodes") ?? this.stats.nodes),
        nps: Number(get("nps") ?? this.stats.nps),
      };
      if (multipv === job.multipv || job.multipv === 1) job.onUpdate?.(this.snapshot());
    } else if (line.startsWith("bestmove")) {
      const best = line.split(" ")[1];
      this.current = null;
      this.waitingForBestmove = false;
      job.resolve({ ...this.snapshot(), bestmove: best && best !== "(none)" ? best : null });
      this.pump();
    }
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.ready = null;
  }
}
