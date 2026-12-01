/** Reads recent games and ratings from the public Lichess and Chess.com APIs. No login needed. */

export type Site = "lichess" | "chesscom";
export type Level = "beginner" | "advanced" | "master";

export type RemoteGame = {
  id: string;
  site: Site;
  white: string;
  black: string;
  whiteRating?: number;
  blackRating?: number;
  result: string;
  speed: string;
  playedAt: number;
  pgn: string;
};

export type AccountInfo = { username: string; rating: number | null; games: RemoteGame[] };

export class AccountError extends Error {
  constructor(public code: "not-found" | "no-games" | "network") {
    super(code);
  }
}

async function getJson(url: string, init?: RequestInit) {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new AccountError("network");
  }
  if (res.status === 404) throw new AccountError("not-found");
  if (!res.ok) throw new AccountError("network");
  return res;
}

const resultOf = (winner?: string, status?: string) =>
  winner === "white" ? "1-0" : winner === "black" ? "0-1" : status === "started" ? "*" : "½-½";

async function lichess(username: string, max: number): Promise<AccountInfo> {
  const u = encodeURIComponent(username.trim());
  const profile = await (await getJson(`https://lichess.org/api/user/${u}`)).json();
  const perfs = profile.perfs ?? {};
  const rating =
    perfs.rapid?.rating ?? perfs.blitz?.rating ?? perfs.classical?.rating ?? perfs.bullet?.rating ?? null;
  const res = await getJson(`https://lichess.org/api/games/user/${u}?max=${max}&pgnInJson=true&opening=true`, {
    headers: { Accept: "application/x-ndjson" },
  });
  const text = await res.text();
  const games: RemoteGame[] = text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((g) => g.variant === "standard" && g.pgn)
    .map((g) => ({
      id: g.id,
      site: "lichess" as const,
      white: g.players?.white?.user?.name ?? "Anonymous",
      black: g.players?.black?.user?.name ?? "Anonymous",
      whiteRating: g.players?.white?.rating,
      blackRating: g.players?.black?.rating,
      result: resultOf(g.winner, g.status),
      speed: g.speed,
      playedAt: g.createdAt,
      pgn: g.pgn,
    }));
  return { username: profile.username ?? username, rating, games };
}

async function chesscom(username: string, max: number): Promise<AccountInfo> {
  const u = encodeURIComponent(username.trim().toLowerCase());
  const [statsRes, archivesRes] = await Promise.all([
    getJson(`https://api.chess.com/pub/player/${u}/stats`),
    getJson(`https://api.chess.com/pub/player/${u}/games/archives`),
  ]);
  const stats = await statsRes.json();
  const rating =
    stats.chess_rapid?.last?.rating ?? stats.chess_blitz?.last?.rating ?? stats.chess_bullet?.last?.rating ?? null;
  const archives: string[] = (await archivesRes.json()).archives ?? [];
  const games: RemoteGame[] = [];
  for (const url of archives.slice().reverse()) {
    const month = await (await getJson(url)).json();
    const list = (month.games ?? [])
      .filter((g: { rules?: string; pgn?: string }) => g.rules === "chess" && g.pgn)
      .reverse();
    for (const g of list) {
      games.push({
        id: g.uuid ?? g.url,
        site: "chesscom",
        white: g.white?.username ?? "?",
        black: g.black?.username ?? "?",
        whiteRating: g.white?.rating,
        blackRating: g.black?.rating,
        result: g.white?.result === "win" ? "1-0" : g.black?.result === "win" ? "0-1" : "½-½",
        speed: g.time_class,
        playedAt: (g.end_time ?? 0) * 1000,
        pgn: g.pgn,
      });
      if (games.length >= max) break;
    }
    if (games.length >= max) break;
  }
  return { username, rating, games };
}

export async function fetchAccount(site: Site, username: string, max = 12): Promise<AccountInfo> {
  const info = site === "lichess" ? await lichess(username, max) : await chesscom(username, max);
  if (!info.games.length) throw new AccountError("no-games");
  return info;
}

/** Suggests a level from a rating. The cut-offs are a starting point. */
export function levelForRating(rating: number | null): Level | null {
  if (rating == null) return null;
  if (rating < 1300) return "beginner";
  if (rating < 2000) return "advanced";
  return "master";
}
