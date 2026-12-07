"use client";

import { BookOpen, ChevronRight, Database, EyeOff, Library, Puzzle, SquarePlus } from "lucide-react";
import Link from "next/link";
import { CoachAvatar } from "./CoachPicker";
import type { PlayOptions } from "@/lib/api";
import { COACHES } from "@/lib/coaches";
import type { Dict } from "@/lib/i18n";

/** One tap into a seek: the most played clocks, each with the player's rating in that category. */
const CLOCKS: { tc: string; cat: "blitz" | "rapid" }[] = [
  { tc: "3+2", cat: "blitz" },
  { tc: "10+0", cat: "rapid" },
  { tc: "15+10", cat: "rapid" },
];

/** A few faces stacked on the coach card as a preview; the rest are chosen on the play screen. */
const COACH_FACES = COACHES.slice(0, 4);

/** The home page's two ways into a game: play someone now, or play a coach. */
export function HomeStart({ t, ratings }: { t: Dict; ratings: PlayOptions["ratings"] | null }) {
  const h = t.home;
  return (
    <nav className="home-start" aria-label={h.start}>
      <section className="hs-block" aria-labelledby="hs-online">
        <div className="hs-head">
          <h2 id="hs-online" className="hs-title">{h.vsPlayers}</h2>
          <Link className="hs-more" href="/play">
            {h.allClocks}
          </Link>
        </div>
        <div className="hs-clocks">
          {CLOCKS.map(({ tc, cat }) => (
            <Link key={tc} className="hs-clock" href={`/play?tc=${encodeURIComponent(tc)}`}>
              <span className="hs-clock-tc mono">{tc}</span>
              <span className="hs-clock-cat">
                {t.play.categories[cat]}
                {ratings?.[cat] != null && <span className="mono"> · {ratings[cat]}</span>}
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="hs-block">
        <Link className="hs-coach-card" href="/play?mode=coach">
          <span className="hs-coach-faces" aria-hidden="true">
            {COACH_FACES.map((c) => (
              <span key={c.id} className="hs-coach-face">
                <CoachAvatar id={c.id} size={34} />
              </span>
            ))}
          </span>
          <span className="hs-coach-text">
            <span className="hs-coach-label">{h.vsCoach}</span>
            <span className="hs-coach-note">{h.coachCount}</span>
          </span>
          <ChevronRight className="hs-coach-go" size={18} aria-hidden="true" />
        </Link>
      </section>
    </nav>
  );
}

/** The feature grid: the whole app laid out as cards, each saying what you get there. */
export function HomeFeatures({ t, puzzleRating }: { t: Dict; puzzleRating: number | null }) {
  const h = t.home;
  const features = [
    { href: "/analysis", icon: SquarePlus, name: h.analyse, note: h.analyseNote },
    { href: "/puzzles", icon: Puzzle, name: t.navPuzzles, note: puzzleRating ? h.puzzleNoteRated(puzzleRating) : h.puzzleNote },
    { href: "/openings", icon: BookOpen, name: h.repertoire, note: h.repertoireNote },
    { href: "/games", icon: Database, name: h.database, note: h.databaseNote },
    { href: "/study", icon: Library, name: t.navStudy, note: h.studyNote },
    { href: "/blindfold", icon: EyeOff, name: h.blindfold, note: h.blindfoldNote },
  ];
  return (
    <section className="home-features" aria-labelledby="home-features-title">
      <h2 id="home-features-title" className="section-title home-section-title">
        {h.features}
      </h2>
      <ul className="feature-grid">
        {features.map(({ href, icon: Icon, name, note }) => (
          <li key={href}>
            <Link className="feature-card" href={href}>
              <span className="feature-icon">
                <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span className="feature-text">
                <span className="feature-name">{name}</span>
                <span className="feature-note">{note}</span>
              </span>
              <ChevronRight className="feature-go" size={16} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}