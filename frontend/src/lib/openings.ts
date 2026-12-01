/** The opening repertoire: every named variation (lichess-org/chess-openings, CC0), loaded once from /data/openings.json. */

export type Opening = {
  index: number;
  slug: string;
  eco: string;
  name: string;
  family: string;
  variation: string;
  san: string[];
  parent: number;
  children: number[];
  /** Stockfish at the final position, from White's side */
  score: { type: "cp" | "mate"; value: number } | null;
};

export type Repertoire = {
  all: Opening[];
  bySlug: Map<string, Opening>;
  /** Space-joined SAN line -> variations with exactly that line */
  byLine: Map<string, Opening[]>;
  families: { name: string; eco: string; count: number; root: Opening }[];
};

type Row = [string, string, string, string, number, string | null];

let loading: Promise<Repertoire> | null = null;

export function loadRepertoire(): Promise<Repertoire> {
  loading ??= fetch("/data/openings.json")
    .then((r) => {
      if (!r.ok) throw new Error(`openings: ${r.status}`);
      return r.json() as Promise<{ rows: Row[] }>;
    })
    .then(({ rows }) => build(rows))
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}

function build(rows: Row[]): Repertoire {
  const all: Opening[] = rows.map(([slug, eco, name, moves, parent, score], index) => {
    const [family, ...rest] = name.split(":");
    const [type, value] = score ? score.split(":") : [];
    return {
      index,
      slug,
      eco,
      name,
      family: family.trim(),
      variation: rest.join(":").trim(),
      san: moves.split(" "),
      parent,
      children: [],
      score: score ? { type: type as "cp" | "mate", value: Number(value) } : null,
    };
  });
  const bySlug = new Map<string, Opening>();
  const byLine = new Map<string, Opening[]>();
  const fam = new Map<string, { name: string; eco: string; count: number; root: Opening }>();
  for (const o of all) {
    bySlug.set(o.slug, o);
    const key = o.san.join(" ");
    byLine.set(key, [...(byLine.get(key) ?? []), o]);
    if (o.parent >= 0) all[o.parent].children.push(o.index);
    const f = fam.get(o.family);
    if (!f) fam.set(o.family, { name: o.family, eco: o.eco, count: 1, root: o });
    else {
      f.count++;
      if (o.san.length < f.root.san.length) f.root = o;
      if (o.eco < f.eco) f.eco = o.eco;
    }
  }
  const families = [...fam.values()].sort((a, b) => a.eco.localeCompare(b.eco) || a.name.localeCompare(b.name));
  return { all, bySlug, byLine, families };
}

/** The deepest named variation whose moves start the given line. */
export function identify(rep: Repertoire, san: string[]): { opening: Opening; exact: boolean } | null {
  for (let n = san.length; n > 0; n--) {
    const hit = rep.byLine.get(san.slice(0, n).join(" "));
    if (hit) return { opening: hit[0], exact: n === san.length };
  }
  return null;
}

/** Named continuations from a line: the next move, and the variations it leads into. */
export function continuations(rep: Repertoire, san: string[]): { move: string; openings: Opening[]; named: Opening | null }[] {
  const prefix = san.join(" ");
  const depth = san.length;
  const groups = new Map<string, Opening[]>();
  for (const o of rep.all) {
    if (o.san.length <= depth) continue;
    if (depth && o.san.slice(0, depth).join(" ") !== prefix) continue;
    const m = o.san[depth];
    groups.set(m, [...(groups.get(m) ?? []), o]);
  }
  // Shortest line first, so openings[0] names the branch when the move itself has no name
  for (const list of groups.values()) list.sort((a, b) => a.san.length - b.san.length);
  return [...groups.entries()]
    .map(([move, openings]) => ({
      move,
      openings,
      named: rep.byLine.get([...san, move].join(" "))?.[0] ?? null,
    }))
    .sort((a, b) => b.openings.length - a.openings.length || a.move.localeCompare(b.move));
}

/** Path from the root variation down to this one. */
export function ancestry(rep: Repertoire, o: Opening): Opening[] {
  const chain: Opening[] = [];
  for (let cur: Opening | undefined = o; cur; cur = cur.parent >= 0 ? rep.all[cur.parent] : undefined) chain.unshift(cur);
  return chain;
}

const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function search(rep: Repertoire, query: string, limit = 60): Opening[] {
  const q = fold(query.trim());
  if (!q) return [];
  if (/^[a-e]\d{0,2}$/.test(q)) return rep.all.filter((o) => o.eco.toLowerCase().startsWith(q)).slice(0, limit);
  const words = q.split(/\s+/);
  const scored: { o: Opening; rank: number }[] = [];
  for (const o of rep.all) {
    const name = fold(o.name);
    if (words.every((w) => name.includes(w))) scored.push({ o, rank: (name.startsWith(words[0]) ? 0 : 1) * 1000 + o.san.length });
  }
  return scored
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((s) => s.o);
}

export function numbered(san: string[], firstPly = 1): string {
  return san
    .map((s, i) => {
      const ply = firstPly + i;
      if (ply % 2 === 1) return `${(ply + 1) / 2}. ${s}`;
      return i === 0 ? `${ply / 2}... ${s}` : s;
    })
    .join(" ");
}
