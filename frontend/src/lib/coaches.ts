import { Chess, type Move, type Square } from "chess.js";
import type { Lang } from "./i18n";

/**
 * Coaches: playing styles on top of Stockfish. A coach never plays a move Stockfish thinks is
 * much worse than its best; among the moves within a small margin it picks the one that fits
 * its style, and it explains things through that style.
 */
export type CoachId = "attacker" | "defender" | "positional" | "theory" | "opening" | "endgame" | "tactician";

type Text = { id: string; en: string };

export type Coach = {
  id: CoachId;
  name: Text;
  style: Text;
  about: Text;
  initials: string;
  /** Style bonus in centipawns for each move feature */
  weights: Partial<Record<Feature, number>>;
  /** How far below the best move (cp) this coach will go for its style */
  margin: number;
  tips: Record<"good" | "ok" | "bad", Text[]>;
};

type Feature =
  | "capture"
  | "check"
  | "nearKing"
  | "pawnStorm"
  | "quiet"
  | "trade"
  | "queenTrade"
  | "kingSafety"
  | "defend"
  | "develop"
  | "centre"
  | "kingActive"
  | "passedPush"
  | "book";

export const COACHES: Coach[] = [
  {
    id: "attacker",
    name: { id: "Rafa", en: "Rafa" },
    style: { id: "Penyerang agresif", en: "Aggressive attacker" },
    about: { id: "Mencari inisiatif, skak, dan serangan ke raja. Rela mengambil risiko demi permainan tajam.", en: "Goes for the initiative, checks and attacks on the king. Takes risks for sharp play." },
    initials: "RA",
    weights: { check: 35, capture: 15, nearKing: 25, pawnStorm: 20, queenTrade: -40, trade: -10 },
    margin: 45,
    tips: {
      good: [
        { id: "Bagus. Bawa satu buah lagi ke arah raja lawan.", en: "Good. Bring one more piece toward the enemy king." },
        { id: "Inisiatif ada di tangan Anda. Jangan beri lawan waktu bernapas.", en: "You have the initiative. Do not give your opponent time to breathe." },
      ],
      ok: [
        { id: "Lumayan, tetapi ada langkah yang lebih memaksa. Cari skak dan makan dulu.", en: "Fine, but there was something more forcing. Look at checks and captures first." },
      ],
      bad: [
        { id: "Serangan butuh buah yang aman. Periksa apa yang bisa diambil lawan sebelum maju.", en: "An attack needs safe pieces. Check what your opponent can take before you push." },
      ],
    },
  },
  {
    id: "defender",
    name: { id: "Bima", en: "Bima" },
    style: { id: "Bertahan solid", en: "Solid defender" },
    about: { id: "Menjaga raja dan buah, mencegah ide lawan lebih dulu, lalu menang perlahan.", en: "Keeps the king and pieces safe, stops the opponent's ideas first, then wins slowly." },
    initials: "BI",
    weights: { kingSafety: 30, defend: 20, trade: 10, pawnStorm: -25, quiet: 10 },
    margin: 35,
    tips: {
      good: [
        { id: "Rapi. Posisi aman dulu, peluang akan datang sendiri.", en: "Tidy. Safety first; chances will come." },
        { id: "Langkah yang tenang. Sekarang tanyakan: apa rencana lawan?", en: "A calm move. Now ask: what is your opponent planning?" },
      ],
      ok: [{ id: "Tidak salah, tetapi periksa lagi ancaman lawan sebelum melangkah.", en: "Not wrong, but check your opponent's threats once more before moving." }],
      bad: [{ id: "Ada ancaman yang terlewat. Sebelum melangkah, lihat skak, makan, dan ancaman lawan.", en: "A threat slipped through. Before moving, look at your opponent's checks, captures and threats." }],
    },
  },
  {
    id: "positional",
    name: { id: "Sari", en: "Sari" },
    style: { id: "Master posisional", en: "Positional master" },
    about: { id: "Struktur bidak, petak lemah, dan buah terbaik di petak terbaiknya.", en: "Pawn structure, weak squares, and every piece on its best square." },
    initials: "SA",
    weights: { quiet: 15, centre: 15, develop: 15, trade: 0, pawnStorm: -10, check: -5 },
    margin: 30,
    tips: {
      good: [
        { id: "Buah Anda membaik. Cari buah yang paling pasif dan aktifkan.", en: "Your pieces improve. Find your most passive piece and activate it." },
        { id: "Struktur bidak Anda sehat. Pertahankan itu sebelum membuka posisi.", en: "Your pawn structure is healthy. Keep it that way before opening the position." },
      ],
      ok: [{ id: "Bisa diterima. Bandingkan dengan langkah yang menempatkan buah di petak lebih kuat.", en: "Acceptable. Compare it with a move that puts a piece on a stronger square." }],
      bad: [{ id: "Langkah ini memberi lawan petak atau buah yang lebih baik. Tanyakan apa yang melemah.", en: "This gives your opponent a better square or piece. Ask what just got weaker." }],
    },
  },
  {
    id: "theory",
    name: { id: "Prof. Hadi", en: "Prof. Hadi" },
    style: { id: "Ahli teori", en: "Heavy theory" },
    about: { id: "Mengikuti teori selama mungkin dan menjelaskan ide di balik setiap langkah buku.", en: "Follows theory as long as possible and explains the ideas behind book moves." },
    initials: "PH",
    weights: { book: 80, develop: 15, centre: 10 },
    margin: 35,
    tips: {
      good: [{ id: "Sesuai teori. Ingat ide di balik langkah ini, bukan hanya urutannya.", en: "That is theory. Remember the idea behind it, not just the order." }],
      ok: [{ id: "Keluar dari jalur utama. Tidak apa, asalkan Anda tahu rencananya.", en: "Off the main line. That is fine if you know the plan." }],
      bad: [{ id: "Teori menolak langkah ini karena alasan konkret. Pelajari jalur utamanya.", en: "Theory rejects this move for a concrete reason. Study the main line." }],
    },
  },
  {
    id: "opening",
    name: { id: "Dewi", en: "Dewi" },
    style: { id: "Master opening", en: "Opening master" },
    about: { id: "Perkembangan cepat, pusat, dan keamanan raja di awal partai, serta repertoire yang rapi.", en: "Fast development, the centre and king safety early on, and a tidy repertoire." },
    initials: "DE",
    weights: { book: 60, develop: 30, centre: 20, kingSafety: 15, capture: -5 },
    margin: 35,
    tips: {
      good: [{ id: "Prinsip opening terpenuhi: kembangkan, kuasai pusat, rokade.", en: "Opening principles met: develop, take the centre, castle." }],
      ok: [{ id: "Jangan gerakkan buah yang sama dua kali sebelum semua buah keluar.", en: "Do not move the same piece twice before every piece is out." }],
      bad: [{ id: "Di opening, waktu sangat berharga. Langkah ini membuang tempo atau melemahkan raja.", en: "Time matters in the opening. This move loses a tempo or weakens the king." }],
    },
  },
  {
    id: "endgame",
    name: { id: "Pak Tono", en: "Mr. Tono" },
    style: { id: "Master endgame", en: "Endgame master" },
    about: { id: "Menyederhanakan ke endgame yang menang, mengaktifkan raja, dan mendorong bidak bebas.", en: "Simplifies into winning endgames, activates the king and pushes passed pawns." },
    initials: "PT",
    weights: { trade: 15, queenTrade: 25, kingActive: 30, passedPush: 35 },
    margin: 35,
    tips: {
      good: [{ id: "Teknik yang baik. Raja adalah buah penyerang di endgame.", en: "Good technique. The king is an attacking piece in the endgame." }],
      ok: [{ id: "Hitung lagi: bidak mana yang paling cepat menjadi menteri?", en: "Count again: which pawn queens fastest?" }],
      bad: [{ id: "Di endgame satu tempo menentukan. Periksa kembali perlombaan bidak.", en: "In the endgame one tempo decides. Recheck the pawn race." }],
    },
  },
  {
    id: "tactician",
    name: { id: "Kilat", en: "Kilat" },
    style: { id: "Ahli taktik", en: "Tactician" },
    about: { id: "Garpu, ikatan, pengorbanan, dan kombinasi. Selalu menghitung langkah paksa lebih dulu.", en: "Forks, pins, sacrifices and combinations. Always calculates forcing moves first." },
    initials: "KI",
    weights: { check: 30, capture: 25, nearKing: 10 },
    margin: 25,
    tips: {
      good: [{ id: "Tepat. Langkah paksa memang harus dihitung lebih dulu.", en: "Precise. Forcing moves come first." }],
      ok: [{ id: "Ada kombinasi yang lebih tajam. Cari skak, makan, dan ancaman.", en: "There was a sharper combination. Look for checks, captures and threats." }],
      bad: [{ id: "Taktik lawan terlewat. Sebelum melangkah, tanyakan: buah mana yang tidak terjaga?", en: "Your opponent's tactic slipped through. Before moving, ask: which piece is undefended?" }],
    },
  },
];

export const coachById = (id: string | undefined): Coach => COACHES.find((c) => c.id === id) ?? COACHES[2];
export const say = (t: Text, lang: Lang) => (lang === "id" ? t.id : t.en);

// ---------- style-based move choice ----------

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function kingSquare(c: Chess, color: "w" | "b"): Square | null {
  for (const row of c.board()) for (const p of row) if (p && p.type === "k" && p.color === color) return p.square;
  return null;
}

function dist(a: string, b: string) {
  return Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(Number(a[1]) - Number(b[1])));
}

function material(c: Chess) {
  let n = 0;
  for (const row of c.board()) for (const p of row) if (p && p.type !== "k" && p.type !== "p") n += VALUE[p.type];
  return n;
}

function isPassed(c: Chess, sq: string, color: "w" | "b") {
  const f = sq.charCodeAt(0);
  const r = Number(sq[1]);
  for (const row of c.board())
    for (const p of row) {
      if (!p || p.type !== "p" || p.color === color) continue;
      const pf = p.square.charCodeAt(0);
      const pr = Number(p.square[1]);
      if (Math.abs(pf - f) <= 1 && (color === "w" ? pr > r : pr < r)) return false;
    }
  return true;
}

export function features(c: Chess, m: Move, book?: Set<string>): Record<Feature, number> {
  const me = m.color;
  const enemyKing = kingSquare(c, me === "w" ? "b" : "w");
  const endgame = material(c) <= 14;
  const after = new Chess(c.fen());
  after.move(m.san);
  const f = {} as Record<Feature, number>;
  f.capture = m.captured ? 1 : 0;
  f.check = after.inCheck() ? 1 : 0;
  f.nearKing = enemyKing && dist(m.to, enemyKing) <= 2 && m.piece !== "k" ? 1 : 0;
  // A pawn storm: the enemy king has castled to a wing, and this pawn advances past its third rank on that wing
  const kingOnWing = !!enemyKing && "abcgh".includes(enemyKing[0]);
  const advanced = me === "w" ? Number(m.to[1]) >= 4 : Number(m.to[1]) <= 5;
  f.pawnStorm = m.piece === "p" && kingOnWing && advanced && Math.abs(m.to.charCodeAt(0) - enemyKing!.charCodeAt(0)) <= 1 && !endgame ? 1 : 0;
  f.quiet = !m.captured && !after.inCheck() ? 1 : 0;
  f.trade = m.captured && VALUE[m.captured] === VALUE[m.piece] ? 1 : 0;
  f.queenTrade = m.captured === "q" && m.piece === "q" ? 1 : 0;
  f.kingSafety = m.san.startsWith("O-O") ? 1 : m.piece === "p" && "fgh".includes(m.from[0]) && !endgame ? -1 : 0;
  f.defend = 0;
  f.develop = (m.piece === "n" || m.piece === "b") && (m.from[1] === "1" || m.from[1] === "8") ? 1 : 0;
  f.centre = ["d4", "e4", "d5", "e5", "c4", "c5", "f4", "f5"].includes(m.to) && !endgame ? 1 : 0;
  f.kingActive = endgame && m.piece === "k" && dist(m.to, "e4") < dist(m.from, "e4") ? 1 : 0;
  f.passedPush = m.piece === "p" && endgame && isPassed(c, m.from, me) ? 1 : 0;
  f.book = book?.has(m.san) ? 1 : 0;
  // A move that guards a square next to the own king, or retreats a piece toward it, counts as defensive
  const myKing = kingSquare(c, me);
  if (myKing && m.piece !== "k" && dist(m.to, myKing) <= 2 && !m.captured) f.defend = 1;
  return f;
}

export type Candidate = { uci: string; score: number }; // score in cp for the side to move (mate as ±100000)

function styleBonus(c: Chess, m: Move, coach: Coach, book?: Set<string>): { bonus: number; top: Feature | null } {
  const f = features(c, m, book);
  let bonus = 0;
  let top: Feature | null = null;
  let topVal = 0;
  for (const [k, w] of Object.entries(coach.weights) as [Feature, number][]) {
    const v = (f[k] ?? 0) * w;
    bonus += v;
    if (v > topVal) {
      topVal = v;
      top = k;
    }
  }
  return { bonus, top };
}

function toMove(fen: string, uci: string): Move | null {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
}

/**
 * Picks a move for this coach at full strength: only moves within `margin` (widened by
 * `extraMargin`) of the best are considered, then the style bonus decides.
 */
export function chooseMove(fen: string, candidates: Candidate[], coach: Coach, extraMargin = 0, book?: Set<string>): { uci: string; reason: Feature | null } | null {
  if (!candidates.length) return null;
  const c = new Chess(fen);
  const best = Math.max(...candidates.map((x) => x.score));
  if (best >= 90000) return { uci: candidates.find((x) => x.score === best)!.uci, reason: null };
  let pick: { uci: string; value: number; reason: Feature | null } | null = null;
  for (const cand of candidates) {
    if (best - cand.score > coach.margin + extraMargin) continue;
    const m = toMove(fen, cand.uci);
    if (!m) continue;
    const { bonus, top } = styleBonus(c, m, coach, book);
    const value = cand.score + bonus;
    if (!pick || value > pick.value) pick = { uci: cand.uci, value, reason: top };
  }
  return pick ? { uci: pick.uci, reason: pick.reason } : { uci: candidates[0].uci, reason: null };
}

/**
 * How strongly the coach plays. Weaker levels search less deeply, sample among more moves
 * (softmax over the evaluation with `temperature` in cp), accept bigger losses, and now and then
 * blunder or miss a mate, so a ~1000 coach really plays like a ~1000 player.
 */
export type PlayLevel = {
  id: string;
  label: string;
  depth: number;
  multipv: number;
  /** 0 = always the best move for the coach's style */
  temperature: number;
  /** Largest loss (cp) a normal move may have */
  maxLoss: number;
  /** Chance per move of a careless move, losing up to `blunderLoss` cp */
  blunder: number;
  blunderLoss: number;
  /** Chance of not seeing a forced mate */
  missMate: number;
};

export const PLAY_LEVELS: PlayLevel[] = [
  { id: "1000", label: "~1000", depth: 4, multipv: 8, temperature: 110, maxLoss: 350, blunder: 0.18, blunderLoss: 900, missMate: 0.4 },
  { id: "1400", label: "~1400", depth: 6, multipv: 7, temperature: 60, maxLoss: 220, blunder: 0.09, blunderLoss: 500, missMate: 0.2 },
  { id: "1800", label: "~1800", depth: 9, multipv: 6, temperature: 30, maxLoss: 120, blunder: 0.03, blunderLoss: 300, missMate: 0.05 },
  { id: "2200", label: "~2200", depth: 12, multipv: 5, temperature: 12, maxLoss: 60, blunder: 0, blunderLoss: 0, missMate: 0 },
  { id: "full", label: "", depth: 16, multipv: 5, temperature: 0, maxLoss: 0, blunder: 0, blunderLoss: 0, missMate: 0 },
];

const CLAMP = 2000;

export function playMove(
  fen: string,
  candidates: Candidate[],
  coach: Coach,
  level: PlayLevel,
  book?: Set<string>,
  rand: () => number = Math.random,
): { uci: string; reason: Feature | null } | null {
  if (!candidates.length) return null;
  if (level.temperature <= 0) return chooseMove(fen, candidates, coach, 0, book);
  const c = new Chess(fen);
  const best = Math.max(...candidates.map((x) => x.score));
  if (best >= 90000 && rand() >= level.missMate) return { uci: candidates.find((x) => x.score === best)!.uci, reason: null };
  const clamp = (v: number) => Math.max(-CLAMP, Math.min(CLAMP, v));
  // A missed mate still plays a decent move, just not the mating one
  const pool = candidates.filter((x) => !(best >= 90000 && x.score >= 90000) || candidates.every((y) => y.score >= 90000));
  const top = Math.max(...pool.map((x) => clamp(x.score)));
  const moves = pool
    .map((x) => ({ ...x, loss: top - clamp(x.score), m: toMove(fen, x.uci) }))
    .filter((x): x is typeof x & { m: Move } => x.m !== null);
  if (!moves.length) return { uci: candidates[0].uci, reason: null };

  if (level.blunder > 0 && rand() < level.blunder) {
    const careless = moves.filter((x) => x.loss > 0 && x.loss <= level.blunderLoss);
    if (careless.length) return { uci: careless[Math.floor(rand() * careless.length)].uci, reason: null };
  }

  const ok = moves.filter((x) => x.loss <= level.maxLoss);
  const scored = (ok.length ? ok : moves).map((x) => {
    const { bonus, top: reason } = styleBonus(c, x.m, coach, book);
    return { uci: x.uci, value: clamp(x.score) + bonus, reason };
  });
  const hi = Math.max(...scored.map((x) => x.value));
  const weights = scored.map((x) => Math.exp((x.value - hi) / level.temperature));
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < scored.length; i++) {
    r -= weights[i];
    if (r <= 0) return { uci: scored[i].uci, reason: scored[i].reason };
  }
  return { uci: scored[0].uci, reason: scored[0].reason };
}

const REASONS: Record<Feature, Text> = {
  capture: { id: "mengambil materi", en: "it wins material" },
  check: { id: "memberi skak dan memaksa lawan", en: "it gives check and forces the opponent" },
  nearKing: { id: "membawa buah ke dekat raja lawan", en: "it brings a piece near the enemy king" },
  pawnStorm: { id: "memajukan bidak ke arah raja lawan", en: "it storms the pawns toward the enemy king" },
  quiet: { id: "memperbaiki posisi tanpa memberi lawan sasaran", en: "it improves the position without giving targets" },
  trade: { id: "menukar buah dan menyederhanakan posisi", en: "it trades and simplifies" },
  queenTrade: { id: "menukar menteri", en: "it trades queens" },
  kingSafety: { id: "mengamankan raja", en: "it makes the king safe" },
  defend: { id: "memperkuat pertahanan di sekitar raja", en: "it reinforces the defence around the king" },
  develop: { id: "mengembangkan buah", en: "it develops a piece" },
  centre: { id: "memperkuat pusat", en: "it strengthens the centre" },
  kingActive: { id: "mengaktifkan raja", en: "it activates the king" },
  passedPush: { id: "mendorong bidak bebas", en: "it pushes a passed pawn" },
  book: { id: "mengikuti teori", en: "it follows theory" },
};

export function reasonText(reason: Feature | null, lang: Lang): string | null {
  return reason ? say(REASONS[reason], lang) : null;
}

/** A line of advice in the coach's voice after the player's move. */
export function coachTip(coach: Coach, quality: "good" | "ok" | "bad", lang: Lang, seed: number): string {
  const list = coach.tips[quality];
  return say(list[seed % list.length], lang);
}

/** Section defaults: some screens always use the coach that fits them. */
export const SECTION_COACH: Partial<Record<string, CoachId>> = { openings: "opening", puzzles: "tactician" };
