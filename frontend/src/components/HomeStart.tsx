"use client";

import { BookOpen, ChevronRight, Database, EyeOff, Puzzle, SquarePlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CoachAvatar } from "./CoachPicker";
import type { PlayOptions } from "@/lib/api";
import { COACHES, say, type CoachId } from "@/lib/coaches";
import type { Dict, Lang } from "@/lib/i18n";
import { usePrefs } from "@/lib/prefs";

/** One tap into a seek: the most played clocks, each with the player's rating in that category. */
const CLOCKS: { tc: string; cat: "blitz" | "rapid" }[] = [
  { tc: "3+2", cat: "blitz" },
  { tc: "10+0", cat: "rapid" },
  { tc: "15+10", cat: "rapid" },
];

/** The home page's way in: play someone now, pick a coach by face, or go and practise. */
export function HomeStart({ t, lang, ratings }: { t: Dict; lang: Lang; ratings: PlayOptions["ratings"] | null }) {
  const h = t.home;
  const router = useRouter();
  const [, setPrefs] = usePrefs();

  function playCoach(id: CoachId) {
    setPrefs({ coach: id });
    router.push("/play?mode=coach");
  }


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

      <section className="hs-block" aria-labelledby="hs-coach">
        <div className="hs-head">
          <h2 id="hs-coach" className="hs-title">{h.vsCoach}</h2>
        </div>
        <ul className="hs-coaches">
          {COACHES.map((c) => (
            <li key={c.id}>
              <button type="button" className="hs-coach" onClick={() => playCoach(c.id)} title={`${say(c.name, lang)} · ${say(c.style, lang)}`}>
                <CoachAvatar id={c.id} size={40} />
                <span className="hs-coach-name">{say(c.name, lang).replace(/^(Prof\.|Pak|Mr\.)\s/, "")}</span>
                <span className="sr-only">{say(c.style, lang)}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="hs-note">{h.coachNote}</p>
      </section>

    </nav>
  );
}

/** Where to practise and study, each line saying what you get there. */
export function HomeTrain({ t, puzzleRating }: { t: Dict; puzzleRating: number | null }) {
  const h = t.home;
  const train = [
    { href: "/analysis", icon: SquarePlus, name: h.analyse, note: h.analyseNote },
    { href: "/puzzles", icon: Puzzle, name: t.navPuzzles, note: puzzleRating ? h.puzzleNoteRated(puzzleRating) : h.puzzleNote },
    { href: "/openings", icon: BookOpen, name: h.repertoire, note: h.repertoireNote },
    { href: "/games", icon: Database, name: h.database, note: h.databaseNote },
    { href: "/blindfold", icon: EyeOff, name: h.blindfold, note: h.blindfoldNote },
  ];
  return (
      <section className="panel home-train" aria-labelledby="hs-train">
        <h2 id="hs-train" className="panel-title">
          {h.train}
        </h2>
        <ul className="hs-list">
          {train.map(({ href, icon: Icon, name, note }) => (
            <li key={href}>
              <Link className="hs-row" href={href}>
                <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                <span className="hs-row-text">
                  <span className="hs-row-name">{name}</span>
                  <span className="hs-row-note">{note}</span>
                </span>
                <ChevronRight className="hs-row-go" size={16} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
  );
}
