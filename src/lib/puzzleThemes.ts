import type { Lang } from "./i18n";

/** Lichess puzzle themes: label and, for tactical ones, a one-line explanation. */
type Theme = { id: string; en: string; hintId?: string; hintEn?: string };

export const THEME_GROUPS: { id: string; en: string; themes: string[] }[] = [
  {
    id: "Taktik",
    en: "Tactics",
    themes: [
      "fork", "pin", "skewer", "discoveredAttack", "doubleCheck", "sacrifice", "deflection", "attraction", "clearance",
      "interference", "intermezzo", "hangingPiece", "trappedPiece", "xRayAttack", "capturingDefender", "quietMove", "defensiveMove", "zugzwang",
    ],
  },
  {
    id: "Mat",
    en: "Mates",
    themes: ["mate", "mateIn1", "mateIn2", "mateIn3", "mateIn4", "backRankMate", "smotheredMate", "anastasiaMate", "arabianMate", "bodenMate", "hookMate", "doubleBishopMate", "dovetailMate"],
  },
  {
    id: "Fase partai",
    en: "Game phase",
    themes: ["opening", "middlegame", "endgame", "pawnEndgame", "rookEndgame", "bishopEndgame", "knightEndgame", "queenEndgame", "queenRookEndgame"],
  },
  { id: "Panjang solusi", en: "Solution length", themes: ["oneMove", "short", "long", "veryLong"] },
  {
    id: "Lainnya",
    en: "Other",
    themes: ["promotion", "underPromotion", "advancedPawn", "kingsideAttack", "queensideAttack", "exposedKing", "attackingF2F7", "castling", "enPassant", "crushing", "advantage", "equality"],
  },
];

const THEMES: Record<string, Theme> = {
  fork: { id: "Garpu", en: "Fork", hintId: "Satu buah menyerang dua sasaran sekaligus, sehingga lawan hanya bisa menyelamatkan satu.", hintEn: "One piece attacks two targets at once, so only one can be saved." },
  pin: { id: "Ikatan", en: "Pin", hintId: "Buah lawan tidak bisa atau tidak boleh pindah karena ada buah lebih berharga di belakangnya.", hintEn: "An enemy piece cannot move, or should not, because a more valuable piece stands behind it." },
  skewer: { id: "Tusuk sate", en: "Skewer", hintId: "Buah berharga diserang dan harus menyingkir, lalu buah di belakangnya jatuh.", hintEn: "A valuable piece is attacked and must move, exposing the piece behind it." },
  discoveredAttack: { id: "Serangan tersingkap", en: "Discovered attack", hintId: "Satu buah menyingkir dan membuka serangan buah lain di belakangnya.", hintEn: "One piece moves away and uncovers an attack by the piece behind it." },
  doubleCheck: { id: "Skak ganda", en: "Double check", hintId: "Dua buah memberi skak sekaligus; raja harus berpindah.", hintEn: "Two pieces give check at once; the king must move." },
  sacrifice: { id: "Pengorbanan", en: "Sacrifice", hintId: "Memberikan materi lebih dulu untuk keuntungan yang lebih besar sesudahnya.", hintEn: "Giving up material first for a bigger gain afterwards." },
  deflection: { id: "Pengalihan", en: "Deflection", hintId: "Memaksa buah pertahanan meninggalkan tugasnya.", hintEn: "Forcing a defender away from its duty." },
  attraction: { id: "Pemancingan", en: "Attraction", hintId: "Memancing buah lawan ke petak yang membuatnya rawan.", hintEn: "Luring an enemy piece onto a square where it becomes a target." },
  clearance: { id: "Pembukaan jalur", en: "Clearance", hintId: "Mengosongkan petak atau jalur untuk buah lain.", hintEn: "Vacating a square or line for another piece." },
  interference: { id: "Interferensi", en: "Interference", hintId: "Menempatkan buah di antara buah lawan dan petak yang dijaganya.", hintEn: "Placing a piece between an enemy piece and the square it guards." },
  intermezzo: { id: "Langkah sela", en: "Intermezzo", hintId: "Menyisipkan ancaman yang lebih kuat sebelum langkah yang diharapkan lawan.", hintEn: "Inserting a stronger threat before the expected move." },
  hangingPiece: { id: "Buah tergantung", en: "Hanging piece", hintId: "Buah lawan tidak terjaga dan bisa diambil.", hintEn: "An enemy piece is undefended and can be taken." },
  trappedPiece: { id: "Buah terjebak", en: "Trapped piece", hintId: "Buah lawan tidak punya petak aman untuk menyelamatkan diri.", hintEn: "An enemy piece has no safe square to escape to." },
  xRayAttack: { id: "Serangan sinar-X", en: "X-ray attack", hintId: "Buah menyerang atau menjaga petak menembus buah lain.", hintEn: "A piece attacks or defends a square through another piece." },
  capturingDefender: { id: "Ambil penjaga", en: "Capture the defender", hintId: "Mengambil buah yang menjaga sasaran utama.", hintEn: "Taking the piece that guards the real target." },
  quietMove: { id: "Langkah tenang", en: "Quiet move", hintId: "Langkah tanpa skak atau makan yang menyiapkan ancaman tak terelakkan.", hintEn: "A move without check or capture that sets up an unstoppable threat." },
  defensiveMove: { id: "Langkah bertahan", en: "Defensive move", hintId: "Satu-satunya langkah yang menahan ancaman lawan.", hintEn: "The only move that holds against the opponent's threat." },
  zugzwang: { id: "Zugzwang", en: "Zugzwang", hintId: "Lawan wajib melangkah, dan setiap langkahnya memperburuk posisi.", hintEn: "The opponent must move, and every move makes things worse." },
  mate: { id: "Mat", en: "Checkmate" },
  mateIn1: { id: "Mat dalam 1", en: "Mate in 1" },
  mateIn2: { id: "Mat dalam 2", en: "Mate in 2" },
  mateIn3: { id: "Mat dalam 3", en: "Mate in 3" },
  mateIn4: { id: "Mat dalam 4", en: "Mate in 4" },
  mateIn5: { id: "Mat dalam 5+", en: "Mate in 5+" },
  backRankMate: { id: "Mat baris belakang", en: "Back-rank mate", hintId: "Raja terkurung bidaknya sendiri di baris belakang.", hintEn: "The king is boxed in on the back rank by its own pawns." },
  smotheredMate: { id: "Mat tercekik", en: "Smothered mate", hintId: "Kuda memberi mat pada raja yang dikelilingi buahnya sendiri.", hintEn: "A knight mates a king surrounded by its own pieces." },
  anastasiaMate: { id: "Mat Anastasia", en: "Anastasia's mate" },
  arabianMate: { id: "Mat Arab", en: "Arabian mate" },
  bodenMate: { id: "Mat Boden", en: "Boden's mate" },
  hookMate: { id: "Mat kait", en: "Hook mate" },
  doubleBishopMate: { id: "Mat dua gajah", en: "Double bishop mate" },
  dovetailMate: { id: "Mat ekor burung", en: "Dovetail mate" },
  killBoxMate: { id: "Mat kotak", en: "Kill box mate" },
  vukovicMate: { id: "Mat Vukovic", en: "Vukovic mate" },
  opening: { id: "Pembukaan", en: "Opening" },
  middlegame: { id: "Babak tengah", en: "Middlegame" },
  endgame: { id: "Akhir permainan", en: "Endgame" },
  pawnEndgame: { id: "Akhir bidak", en: "Pawn endgame" },
  rookEndgame: { id: "Akhir benteng", en: "Rook endgame" },
  bishopEndgame: { id: "Akhir gajah", en: "Bishop endgame" },
  knightEndgame: { id: "Akhir kuda", en: "Knight endgame" },
  queenEndgame: { id: "Akhir menteri", en: "Queen endgame" },
  queenRookEndgame: { id: "Akhir menteri dan benteng", en: "Queen and rook endgame" },
  oneMove: { id: "Satu langkah", en: "One move" },
  short: { id: "Pendek", en: "Short" },
  long: { id: "Panjang", en: "Long" },
  veryLong: { id: "Sangat panjang", en: "Very long" },
  promotion: { id: "Promosi", en: "Promotion" },
  underPromotion: { id: "Promosi minor", en: "Underpromotion" },
  advancedPawn: { id: "Bidak maju", en: "Advanced pawn" },
  kingsideAttack: { id: "Serangan sayap raja", en: "Kingside attack" },
  queensideAttack: { id: "Serangan sayap menteri", en: "Queenside attack" },
  exposedKing: { id: "Raja terbuka", en: "Exposed king" },
  attackingF2F7: { id: "Serangan f2/f7", en: "Attacking f2 or f7" },
  castling: { id: "Rokade", en: "Castling" },
  enPassant: { id: "En passant", en: "En passant" },
  crushing: { id: "Unggul telak", en: "Crushing" },
  advantage: { id: "Unggul", en: "Advantage" },
  equality: { id: "Menyamakan", en: "Equality" },
  master: { id: "Partai master", en: "Master game" },
  masterVsMaster: { id: "Master lawan master", en: "Master vs master" },
  superGM: { id: "Super GM", en: "Super GM" },
};

export function themeLabel(id: string, lang: Lang): string {
  const t = THEMES[id];
  if (t) return lang === "id" ? t.id : t.en;
  return id.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
}

export function themeHint(id: string, lang: Lang): string | null {
  const t = THEMES[id];
  return (lang === "id" ? t?.hintId : t?.hintEn) ?? null;
}

/** Same rating formula as the server, for players who are not signed in. */
export function localRating(user: number, puzzle: number, solved: boolean): number {
  const expected = 1 / (1 + 10 ** ((puzzle - user) / 400));
  return Math.max(400, Math.min(3400, Math.round(user + 24 * ((solved ? 1 : 0) - expected))));
}
