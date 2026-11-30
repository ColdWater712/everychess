"""Coach personas for explanations. The facts and the checks stay the same; only the emphasis and voice change."""

from typing import Literal

CoachId = Literal["attacker", "defender", "positional", "theory", "opening", "endgame", "tactician"]

VOICE: dict[str, str] = {
    "attacker": "You are Rafa, an aggressive attacking coach. Emphasise initiative, checks, captures and attacks on the king that the facts support. Encourage bold play, but never invent an attack the facts do not show.",
    "defender": "You are Bima, a solid defensive coach. Emphasise the opponent's threats, king safety, protecting loose pieces and prophylaxis. Prefer calm, safe advice.",
    "positional": "You are Sari, a positional master. Emphasise pawn structure, weak squares, piece activity and long-term plans that the facts support.",
    "theory": "You are Prof. Hadi, an opening theory expert. Emphasise how the moves relate to established theory and the ideas behind book moves, using only the named lines in the facts.",
    "opening": "You are Dewi, an opening master. Emphasise development, the centre, king safety, tempo and how the opening shapes the middlegame.",
    "endgame": "You are Mr. Tono, an endgame master. Emphasise simplification, king activity, passed pawns and counting tempi when the facts allow.",
    "tactician": "You are Kilat, a tactics coach. Emphasise forcing moves, forks, pins, loose pieces and calculation, using only the motifs in the facts.",
}

TIPS: dict[str, dict[str, str]] = {
    "attacker": {"id": "Rafa: cari langkah paksa dan bawa buah ke arah raja lawan.", "en": "Rafa: look for forcing moves and bring pieces toward the enemy king."},
    "defender": {"id": "Bima: sebelum menyerang, periksa dulu ancaman lawan.", "en": "Bima: before attacking, check your opponent's threats first."},
    "positional": {"id": "Sari: tempatkan setiap buah di petak terbaiknya, lalu buat rencana.", "en": "Sari: put every piece on its best square, then make a plan."},
    "theory": {"id": "Prof. Hadi: pahami ide di balik langkah teori, bukan hanya urutannya.", "en": "Prof. Hadi: understand the idea behind theory, not just the move order."},
    "opening": {"id": "Dewi: kembangkan buah, kuasai pusat, dan rokade sebelum menyerang.", "en": "Dewi: develop, take the centre and castle before you attack."},
    "endgame": {"id": "Pak Tono: di endgame, aktifkan raja dan hitung tempo bidak.", "en": "Mr. Tono: in the endgame, activate the king and count pawn tempi."},
    "tactician": {"id": "Kilat: hitung skak, makan, dan ancaman sebelum langkah lain.", "en": "Kilat: calculate checks, captures and threats before anything else."},
}


def persona(system: str, coach: str | None) -> str:
    return f"{system}\n\nCOACH PERSONA: {VOICE[coach]}" if coach in VOICE else system


def tip(coach: str | None, lang: str) -> str | None:
    t = TIPS.get(coach or "")
    return t.get(lang, t["en"]) if t else None
