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
  puzzle_rating: number;
  avatar_url: string | null;
  created_at: string | null;
};

export type Dashboard = {
  display_name: string;
  level: Level;
  games: number;
  analysed: number;
  recent_games: { id: string; title: string; white: string | null; black: string | null; result: string | null; ply_count: number; updated_at: string; analysis_status: string | null; my_side: "white" | "black" | null; my_accuracy: number | null }[];
  moves: { games: number; accuracy: number | null; counts: Record<"best" | "excellent" | "good" | "inaccuracy" | "mistake" | "blunder", number> };
  puzzles: { rating: number; best: number; attempts: number; solved: number; last_30_days: number; history: { at: string; rating: number }[] };
  explanations_today: number;
  explanation_quota: number;
  results: { win: number; draw: number; loss: number };
  accuracy_history: { at: string; accuracy: number }[];
  activity: { day: string; count: number }[];
  openings: { name: string; eco: string | null; slug: string | null; games: number; score: number | null }[];
  online: { category: string; rating: number; games: number; win: number; draw: number; loss: number }[];
  linked_syncing: boolean;
  analysing: number;
};

export type PlayOptions = { time_controls: [number, number][]; ranges: (number | null)[]; ratings: Record<string, number>; active_game: string | null };
export type SeekState = { status: "waiting" | "matched" | "cancelled"; seek_id: string | null; game_id: string | null; waited_seconds: number };
export type OnlinePlayer = { id: string; name: string; rating: number; delta: number | null; avatar_url?: string | null };
export type OnlineGame = {
  id: string;
  white: OnlinePlayer;
  black: OnlinePlayer;
  you: "white" | "black" | null;
  base_seconds: number;
  increment: number;
  category: string;
  rated: boolean;
  moves: string[];
  fen: string;
  clocks: { white: number; black: number };
  running: boolean;
  turn: "white" | "black";
  status: "active" | "finished" | "aborted";
  result: string | null;
  reason: string | null;
  draw_offer: "white" | "black" | null;
  version: number;
  server_now: number;
};

export type NewsItem = { source: string; source_name: string; title: string; url: string; published: string | null; excerpt: string; image: string | null };

export type ExplorerData = { white: number; draws: number; black: number; moves: { uci: string; san: string; white: number; draws: number; black: number }[] };
export type ProGame = {
  id: number;
  white: string;
  black: string;
  white_elo: number | null;
  black_elo: number | null;
  white_title: string | null;
  black_title: string | null;
  event: string;
  date: string;
  result: string;
  eco: string | null;
  opening_slug: string | null;
  ply_count: number;
  novelty_ply?: number | null;
  fen?: string | null;
  novelty_fen?: string | null;
  novelty_san?: string | null;
};
export type FamousGame = { slug: string; name: string; white: string; black: string; event: string; site: string; date: string; result: string; ply_count: number; fen: string; pgn: string };
export type ProGameDetail = ProGame & { site: string; round: string; pgn: string };

export type PuzzleData = { id: string; fen: string; moves: string[]; rating: number; themes: string[]; opening: string | null; game_url: string | null };
export type PuzzleAttempt = { rating_before: number; rating_after: number; counted: boolean };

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
  register: (b: {
    email: string;
    password: string;
    display_name: string;
    level: Level;
    lang: Lang;
    lichess_username?: string | null;
    chesscom_username?: string | null;
  }) => call<User>("POST", "/api/auth/register", b),
  login: (b: { email: string; password: string }) => call<User>("POST", "/api/auth/login", b),
  logout: () => call<void>("POST", "/api/auth/logout"),
  updateMe: (b: Partial<Pick<User, "display_name" | "level" | "lang" | "lichess_username" | "chesscom_username">>) =>
    call<User>("PATCH", "/api/auth/me", b),
  deleteMe: () => call<void>("DELETE", "/api/auth/me"),
  /** `data` is the base64 of a PNG, JPEG or WebP already cropped to a small square */
  setAvatar: (data: string) => call<User>("PUT", "/api/auth/me/avatar", { data }),
  removeAvatar: () => call<User>("DELETE", "/api/auth/me/avatar"),
  games: () => call<SavedGame[]>("GET", "/api/games"),
  game: (id: string) => call<SavedGameDetail>("GET", `/api/games/${id}`),
  saveGame: (b: { pgn: string; title?: string; source: string }) => call<SavedGameDetail>("POST", "/api/games", b),
  updateGame: (id: string, b: { pgn?: string; title?: string }) => call<SavedGameDetail>("PATCH", `/api/games/${id}`, b),
  deleteGame: (id: string) => call<void>("DELETE", `/api/games/${id}`),
  requestAnalysis: (gameId: string, depth?: number) => call<ServerAnalysis>("POST", `/api/games/${gameId}/analyses`, depth ? { depth } : {}),
  analysis: (id: string) => call<ServerAnalysis>("GET", `/api/analyses/${id}`),
  explain: (b: { analysis_id: string; ply: number; lang: Lang; level: Level; coach?: string }) => call<MoveExplanation>("POST", "/api/explanations", b),
  feedback: (key: string, value: 1 | -1) => call<void>("POST", `/api/explanations/${key}/feedback`, { value }),
  dashboard: () => call<Dashboard>("GET", "/api/me/dashboard"),
  playOptions: () => call<PlayOptions>("GET", "/api/play/options"),
  seek: (b: { base_minutes: number; increment: number; rating_range: number | null }) => call<SeekState>("POST", "/api/play/seek", b),
  waitSeek: (id: string) => call<SeekState>("GET", `/api/play/seek/${id}`),
  cancelSeek: (id: string) => call<void>("DELETE", `/api/play/seek/${id}`),
  onlineGame: (id: string, after?: number) => call<OnlineGame>("GET", `/api/play/games/${id}${after !== undefined ? `?after=${after}` : ""}`),
  onlineMove: (id: string, uci: string, version: number) => call<OnlineGame>("POST", `/api/play/games/${id}/move`, { uci, version }),
  onlineResign: (id: string) => call<OnlineGame>("POST", `/api/play/games/${id}/resign`),
  onlineAbort: (id: string) => call<OnlineGame>("POST", `/api/play/games/${id}/abort`),
  onlineDraw: (id: string, action: "offer" | "accept" | "decline") => call<OnlineGame>("POST", `/api/play/games/${id}/draw`, { action }),
  news: (limit = 8) => call<NewsItem[]>("GET", `/api/news?limit=${limit}`),
  explorer: (fen: string) => call<ExplorerData>("GET", `/api/explorer?fen=${encodeURIComponent(fen)}`),
  famousGames: (lang: Lang) => call<FamousGame[]>("GET", `/api/pro-games/famous?lang=${lang}`),
  proGames: (q: { opening?: string; player?: string; event?: string; year_from?: number; year_to?: number; limit?: number; offset?: number; sort?: "strength" | "recent" | "novelty"; boards?: boolean }) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v));
    return call<{ games: ProGame[]; has_more: boolean }>("GET", `/api/pro-games?${p}`);
  },
  proGame: (id: number) => call<ProGameDetail>("GET", `/api/pro-games/${id}`),
  nextPuzzle: (q: { rating?: number; theme?: string; exclude?: string }) => {
    const p = new URLSearchParams();
    if (q.rating) p.set("rating", String(q.rating));
    if (q.theme) p.set("theme", q.theme);
    if (q.exclude) p.set("exclude", q.exclude);
    return call<PuzzleData>("GET", `/api/puzzles/next?${p}`);
  },
  puzzle: (id: string) => call<PuzzleData>("GET", `/api/puzzles/${encodeURIComponent(id)}`),
  puzzleAttempt: (id: string, solved: boolean) => call<PuzzleAttempt>("POST", `/api/puzzles/${encodeURIComponent(id)}/attempt`, { solved }),
  openingGuide: (slug: string, lang: Lang, level: Level) =>
    call<OpeningGuide>("GET", `/api/openings/${encodeURIComponent(slug)}/guide?lang=${lang}&level=${level}`),
  generateOpeningGuide: (slug: string, lang: Lang, level: Level) =>
    call<OpeningGuide>("POST", `/api/openings/${encodeURIComponent(slug)}/guide?lang=${lang}&level=${level}`),
  openingExplanation: (slug: string, lang: Lang, level: Level) =>
    call<OpeningExplanation>("GET", `/api/openings/${encodeURIComponent(slug)}/explanation?lang=${lang}&level=${level}`),
  generateOpeningExplanation: (slug: string, lang: Lang, level: Level) =>
    call<OpeningExplanation>("POST", `/api/openings/${encodeURIComponent(slug)}/explanation?lang=${lang}&level=${level}`),
  studies: (q: { scope?: "public" | "mine"; q?: string; tag?: string; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (q.scope) p.set("scope", q.scope);
    if (q.q) p.set("q", q.q);
    if (q.tag) p.set("tag", q.tag);
    if (q.limit) p.set("limit", String(q.limit));
    return call<StudySummary[]>("GET", `/api/studies?${p}`);
  },
  study: (id: string) => call<StudyDetail>("GET", `/api/studies/${encodeURIComponent(id)}`),
  createStudy: (b: {
    title: string;
    description?: string;
    visibility: "public" | "private";
    tag?: string;
    initial_chapter_title?: string;
    initial_pgn?: string;
    initial_notes?: string;
  }) => call<StudyDetail>("POST", "/api/studies", b),
  updateStudy: (id: string, b: { title?: string; description?: string; visibility?: "public" | "private"; tag?: string }) =>
    call<StudyDetail>("PATCH", `/api/studies/${encodeURIComponent(id)}`, b),
  deleteStudy: (id: string) => call<void>("DELETE", `/api/studies/${encodeURIComponent(id)}`),
  createChapter: (studyId: string, b: { title: string; pgn?: string; notes?: string; orientation?: "white" | "black" }) =>
    call<StudyChapter>("POST", `/api/studies/${encodeURIComponent(studyId)}/chapters`, b),
  updateChapter: (
    studyId: string,
    chapterId: string,
    b: { title?: string; pgn?: string; notes?: string; orientation?: "white" | "black" },
  ) => call<StudyChapter>("PATCH", `/api/studies/${encodeURIComponent(studyId)}/chapters/${encodeURIComponent(chapterId)}`, b),
  deleteChapter: (studyId: string, chapterId: string) =>
    call<void>("DELETE", `/api/studies/${encodeURIComponent(studyId)}/chapters/${encodeURIComponent(chapterId)}`),
};

export type StudyChapter = {
  id: string;
  title: string;
  pgn: string;
  fen: string;
  notes: string;
  orientation: "white" | "black";
  order_index: number;
  created_at: string;
  updated_at: string;
};

export type StudySummary = {
  id: string;
  title: string;
  description: string;
  visibility: "public" | "private";
  tag: string;
  author_name: string;
  is_owner: boolean;
  chapters_count: number;
  preview_fen: string;
  created_at: string;
  updated_at: string;
};

export type StudyDetail = StudySummary & { chapters: StudyChapter[] };

export type SideGuide = { plan: string; attack: string; defence: string; development: string; pawn_structure: string };
export type OpeningGuide = {
  key: string;
  overview: string;
  white: SideGuide;
  black: SideGuide;
  typical_play: string;
  source: "ai" | "template";
  model: string | null;
  games: number;
  can_generate: boolean;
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
