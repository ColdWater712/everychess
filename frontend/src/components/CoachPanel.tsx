"use client";

import { Play } from "lucide-react";
import { CoachAvatar, CoachSelect } from "./CoachPicker";
import { chooseMove, coachById, reasonText, say, type CoachId } from "@/lib/coaches";
import type { EngineUpdate } from "@/lib/engine";
import type { Dict, Lang } from "@/lib/i18n";
import { uciToSan } from "@/lib/tree";

/** The coach's pick among Stockfish's current lines, chosen by its style and explained in a sentence. */
export function CoachPanel({ fen, update, coach, onCoach, onPlay, lang, t }: { fen: string; update: EngineUpdate | null; coach: CoachId; onCoach: (id: CoachId) => void; onPlay: (uci: string) => void; lang: Lang; t: Dict }) {
  const c = coachById(coach);
  const whiteToMove = fen.split(" ")[1] === "w";
  const candidates = (update?.lines ?? [])
    .filter((l) => l.pv[0])
    .map((l) => {
      const raw = l.score.type === "mate" ? (l.score.value > 0 ? 100000 - l.score.value : -100000 - l.score.value) : l.score.value;
      return { uci: l.pv[0], score: whiteToMove ? raw : -raw };
    });
  const pick = chooseMove(fen, candidates, c);
  const san = pick ? uciToSan(fen, pick.uci) : null;
  const why = pick ? reasonText(pick.reason, lang) : null;

  return (
    <section className="panel coach-panel" aria-labelledby="coach-title">
      <div className="pz-rating-row">
        <h2 id="coach-title" className="panel-label">
          {t.coach.label}
        </h2>
      </div>
      <CoachSelect value={coach} onChange={onCoach} lang={lang} label={t.coach.change} />
      <div className="coach-bubble" aria-live="polite">
        <CoachAvatar id={coach} size={32} />
        <p className="coach-bubble-text">
          {san ? (
            <>
              <strong>{t.coach.suggests(say(c.name, lang), san)}</strong>
              {why ? ` ${t.coach.because(why)}` : "."}
            </>
          ) : (
            t.coach.noSuggestion
          )}
        </p>
      </div>
      {pick && (
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => onPlay(pick.uci)}>
          <Play size={14} aria-hidden="true" /> {san}
        </button>
      )}
    </section>
  );
}
