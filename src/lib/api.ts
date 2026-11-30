/** Client for the EveryChess API. Next.js proxies /api to the backend, so the session cookie stays first-party. */

import type { Level } from "./accounts";
import type { Lang } from "./i18n";

export type User = {
  id: string;
  email: string;
  display_name: string;
  level: Level;
  lang: Lang;
  lichess_username: string | null;
  chesscom_username: string | null;
};

export type AnalysisStatus = "queued" | "running" | "done" | "failed";

export type AnalysisSummary = { id: string; status: AnalysisStatus; progress: number; total: number; depth: number; created_at: string };

export type SavedGame = {
  id: string;
  title: string;
  white: string | null;
  black: string | null;
  result: string | null;
  ply_count: number;
  source: string;
  created_at: string;
  updated_at: string;
  latest_analysis: AnalysisSummary | null;
};

export type SavedGameDetail = SavedGame & { pgn: string };

export type ServerEval = {
  ply: number;
  fen: string;
  move_uci: string | null;
  score_type: "cp" | "mate";
  score_value: number;
  best_uci: string | null;
  pv: string[];
  depth: number;
  classification: string | null;
  loss: number | null;
  accuracy: number | null;
};

export type ServerAnalysis = AnalysisSummary & { game_id: string; engine_version: string | null; error: string | null; evals: ServerEval[] };

export type MoveExplanation = {
  key: string;
  summary: string;
  explanation: string;
  better_move: string | null;
  lesson: string;
  source: "ai" | "template";
  model: string | null;
  cached: boolean;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: {
        "x-requested-with": "everychess",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const detail = (data as { detail?: unknown } | null)?.detail;
    // 5xx from the proxy when the backend is down
    const code = typeof detail === "string" ? detail : res.status >= 500 ? "unavailable" : res.status === 422 ? "invalid" : "error";
    throw new ApiError(res.status, code);
  }
  return data as T;
}

export const api = {
  me: () => call<User>("GET", "/api/auth/me"),
  register: (b: { email: string; password: string; display_name: string; level: Level; lang: Lang }) => call<User>("POST", "/api/auth/register", b),
  login: (b: { email: string; password: string }) => call<User>("POST", "/api/auth/login", b),
  logout: () => call<void>("POST", "/api/auth/logout"),
  updateMe: (b: Partial<Pick<User, "display_name" | "level" | "lang" | "lichess_username" | "chesscom_username">>) =>
    call<User>("PATCH", "/api/auth/me", b),
  deleteMe: () => call<void>("DELETE", "/api/auth/me"),
  games: () => call<SavedGame[]>("GET", "/api/games"),
  game: (id: string) => call<SavedGameDetail>("GET", `/api/games/${id}`),
  saveGame: (b: { pgn: string; source: string }) => call<SavedGameDetail>("POST", "/api/games", b),
  updateGame: (id: string, b: { pgn?: string; title?: string }) => call<SavedGameDetail>("PATCH", `/api/games/${id}`, b),
  deleteGame: (id: string) => call<void>("DELETE", `/api/games/${id}`),
  requestAnalysis: (gameId: string, depth?: number) => call<ServerAnalysis>("POST", `/api/games/${gameId}/analyses`, depth ? { depth } : {}),
  analysis: (id: string) => call<ServerAnalysis>("GET", `/api/analyses/${id}`),
  explain: (b: { analysis_id: string; ply: number; lang: Lang; level: Level }) => call<MoveExplanation>("POST", "/api/explanations", b),
  feedback: (key: string, value: 1 | -1) => call<void>("POST", `/api/explanations/${key}/feedback`, { value }),
  openingExplanation: (slug: string, lang: Lang, level: Level) =>
    call<OpeningExplanation>("GET", `/api/openings/${encodeURIComponent(slug)}/explanation?lang=${lang}&level=${level}`),
  generateOpeningExplanation: (slug: string, lang: Lang, level: Level) =>
    call<OpeningExplanation>("POST", `/api/openings/${encodeURIComponent(slug)}/explanation?lang=${lang}&level=${level}`),
};

export type OpeningExplanation = {
  key: string;
  summary: string;
  explanation: string;
  lesson: string;
  source: "ai" | "template";
  model: string | null;
  engine: { verdict: string; best_line: string[]; depth: number } | null;
  can_generate: boolean;
};
