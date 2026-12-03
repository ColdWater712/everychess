"use client";

import { COACHES, coachById, say, type CoachId } from "@/lib/coaches";
import type { Lang } from "@/lib/i18n";
import { CoachFace, type Mood } from "./CoachFace";

/** The coach's drawn portrait; `mood` lets the face react to the game. */
export function CoachAvatar({ id, size = 36, mood }: { id: CoachId; size?: number; mood?: Mood }) {
  return (
    <span className="coach-avatar" data-coach={id} style={{ width: size, height: size }} aria-hidden="true">
      <CoachFace id={id} mood={mood} />
    </span>
  );
}

/** Radio cards: one per coach, with its style and what it focuses on. */
export function CoachPicker({ value, onChange, lang, name = "coach", compact = false }: { value: CoachId; onChange: (id: CoachId) => void; lang: Lang; name?: string; compact?: boolean }) {
  return (
    <div className={compact ? "coach-grid coach-grid-compact" : "coach-grid"} role="radiogroup">
      {COACHES.map((c) => (
        <label key={c.id} className="coach-card">
          <input type="radio" name={name} value={c.id} checked={value === c.id} onChange={() => onChange(c.id)} />
          <CoachAvatar id={c.id} size={44} />
          <span className="coach-card-text">
            <span className="coach-name">
              {say(c.name, lang)} <span className="coach-style">· {say(c.style, lang)}</span>
            </span>
            {!compact && <span className="verdict-note">{say(c.about, lang)}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** A compact select for switching coach in the middle of analysis or a game. */
export function CoachSelect({ value, onChange, lang, label }: { value: CoachId; onChange: (id: CoachId) => void; lang: Lang; label: string }) {
  return (
    <label className="coach-select">
      <CoachAvatar id={value} size={28} />
      <span className="sr-only">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value as CoachId)}>
        {COACHES.map((c) => (
          <option key={c.id} value={c.id}>
            {say(c.name, lang)} · {say(c.style, lang)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Shows the coach a section always uses (Openings: opening master, Puzzles: tactician). */
export function SectionCoach({ id, lang, label }: { id: CoachId; lang: Lang; label: string }) {
  const c = coachById(id);
  return (
    <p className="section-coach">
      <CoachAvatar id={id} size={24} />
      <span>
        <span className="verdict-note">{label}: </span>
        {say(c.name, lang)} · {say(c.style, lang)}
      </span>
    </p>
  );
}
