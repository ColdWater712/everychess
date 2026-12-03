import { Chess, DEFAULT_POSITION } from "chess.js";

export type GameNode = {
  id: string;
  /** Position after this move (the root holds the start position). */
  fen: string;
  san: string | null;
  uci: string | null;
  /** Half-move number: 0 for the root, 1 after White's first move. */
  ply: number;
  parent: string | null;
  /** First child is the main line; the rest are variations. */
  children: string[];
};

export type GameTree = {
  rootId: string;
  nodes: Record<string, GameNode>;
  headers: Record<string, string>;
};

let counter = 0;
const newId = () => `n${(counter++).toString(36)}`;

/** Ply of a FEN's side to move, so a tree can start from any position. */
function plyFromFen(fen: string): number {
  const [, turn, , , , full] = fen.split(" ");
  const fm = Number(full) || 1;
  return (fm - 1) * 2 + (turn === "b" ? 1 : 0);
}

export function emptyTree(fen: string = DEFAULT_POSITION, headers: Record<string, string> = {}): GameTree {
  const id = newId();
  return {
    rootId: id,
    nodes: { [id]: { id, fen, san: null, uci: null, ply: plyFromFen(fen), parent: null, children: [] } },
    headers,
  };
}

export function isStandardStart(tree: GameTree) {
  return tree.nodes[tree.rootId].fen === DEFAULT_POSITION;
}

/** Plays a move from a node. Returns the new tree and the id of the resulting node (existing or new). */
export function addMove(
  tree: GameTree,
  fromId: string,
  move: { from: string; to: string; promotion?: string } | string,
): { tree: GameTree; id: string } | null {
  const parent = tree.nodes[fromId];
  const chess = new Chess(parent.fen);
  let played;
  try {
    played = chess.move(move);
  } catch {
    return null;
  }
  const uci = played.from + played.to + (played.promotion ?? "");
  const existing = parent.children.find((c) => tree.nodes[c].uci === uci);
  if (existing) return { tree, id: existing };
  const id = newId();
  const node: GameNode = {
    id,
    fen: chess.fen(),
    san: played.san,
    uci,
    ply: parent.ply + 1,
    parent: fromId,
    children: [],
  };
  return {
    tree: {
      ...tree,
      nodes: { ...tree.nodes, [id]: node, [fromId]: { ...parent, children: [...parent.children, id] } },
    },
    id,
  };
}

/** The main line from the root: root, then each first child. */
export function mainline(tree: GameTree): GameNode[] {
  const out: GameNode[] = [];
  let n: GameNode | undefined = tree.nodes[tree.rootId];
  while (n) {
    out.push(n);
    n = n.children[0] ? tree.nodes[n.children[0]] : undefined;
  }
  return out;
}

/** Root to node. */
export function pathTo(tree: GameTree, id: string): GameNode[] {
  const out: GameNode[] = [];
  let n: GameNode | undefined = tree.nodes[id];
  while (n) {
    out.unshift(n);
    n = n.parent ? tree.nodes[n.parent] : undefined;
  }
  return out;
}

export function isOnMainline(tree: GameTree, id: string) {
  let n = tree.nodes[id];
  while (n.parent) {
    const p = tree.nodes[n.parent];
    if (p.children[0] !== n.id) return false;
    n = p;
  }
  return true;
}

export function deleteFrom(tree: GameTree, id: string): GameTree {
  const node = tree.nodes[id];
  if (!node.parent) return tree;
  const nodes = { ...tree.nodes };
  const drop = (nid: string) => {
    nodes[nid].children.forEach(drop);
    delete nodes[nid];
  };
  drop(id);
  const p = nodes[node.parent];
  nodes[node.parent] = { ...p, children: p.children.filter((c) => c !== id) };
  return { ...tree, nodes };
}

export function promoteVariation(tree: GameTree, id: string): GameTree {
  const node = tree.nodes[id];
  if (!node.parent) return tree;
  const p = tree.nodes[node.parent];
  return {
    ...tree,
    nodes: { ...tree.nodes, [p.id]: { ...p, children: [id, ...p.children.filter((c) => c !== id)] } },
  };
}

/** Loads a PGN (main line only) or a FEN. Throws a short error code on failure. */
export function loadInput(text: string): GameTree {
  const input = text.trim();
  if (!input) throw new Error("empty");
  const looksLikeFen = /^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+\s+[wb]\b/.test(input);
  if (looksLikeFen) {
    try {
      const c = new Chess(input);
      return emptyTree(c.fen(), { SetUp: "1", FEN: c.fen() });
    } catch {
      throw new Error("bad-fen");
    }
  }
  const chess = new Chess();
  try {
    chess.loadPgn(input);
  } catch {
    throw new Error("bad-pgn");
  }
  const headers = { ...chess.getHeaders() };
  const startFen = headers.FEN && headers.SetUp === "1" ? headers.FEN : DEFAULT_POSITION;
  let tree = emptyTree(startFen, headers);
  let at = tree.rootId;
  for (const m of chess.history({ verbose: true })) {
    const r = addMove(tree, at, { from: m.from, to: m.to, promotion: m.promotion });
    if (!r) throw new Error("bad-pgn");
    tree = r.tree;
    at = r.id;
  }
  return tree;
}

/** The main-line move marked as a novelty by the `Novelty` tag (its ply), if any. */
export function noveltyId(tree: GameTree): string | null {
  const ply = Number(tree.headers.Novelty);
  if (!Number.isInteger(ply) || ply < 1) return null;
  return mainline(tree).find((n) => n.ply === ply && n.san)?.id ?? null;
}

function moveNumberPrefix(node: GameNode, force: boolean) {
  // node.ply is the ply after the move; the move was made at ply - 1
  const before = node.ply - 1;
  const num = Math.floor(before / 2) + 1;
  if (before % 2 === 0) return `${num}. `;
  return force ? `${num}... ` : "";
}

/** Serialises the whole tree, variations included, as PGN. */
export function toPgn(tree: GameTree): string {
  const headers: Record<string, string> = { Event: "?", Site: "EveryChess", Date: "????.??.??", Round: "?", White: "?", Black: "?", Result: "*", ...tree.headers };
  const root = tree.nodes[tree.rootId];
  if (root.fen !== DEFAULT_POSITION) {
    headers.SetUp = "1";
    headers.FEN = root.fen;
  }
  const head = Object.entries(headers)
    .map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`)
    .join("\n");

  const parts: string[] = [];
  const novelty = noveltyId(tree);
  const walk = (parentId: string, force: boolean) => {
    const parent = tree.nodes[parentId];
    if (!parent.children.length) return;
    const [main, ...vars] = parent.children.map((c) => tree.nodes[c]);
    parts.push(moveNumberPrefix(main, force) + main.san + (main.id === novelty ? " $146" : ""));
    for (const v of vars) {
      parts.push("(" + moveNumberPrefix(v, true) + v.san);
      walk(v.id, false);
      parts[parts.length - 1] += ")";
    }
    walk(main.id, vars.length > 0);
  };
  walk(tree.rootId, true);
  return `${head}\n\n${parts.join(" ")} ${headers.Result}\n`.replace(/ \)/g, ")");
}

export function uciToSan(fen: string, uci: string): string {
  try {
    const c = new Chess(fen);
    return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return uci;
  }
}

/** Converts a PV in UCI to SAN, stopping at the first illegal move. */
export function pvToSan(fen: string, pv: string[], max = 12): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of pv.slice(0, max)) {
    try {
      out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}
