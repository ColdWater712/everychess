import type { CoachId } from "@/lib/coaches";

/** How the coach looks right now: resting, thinking about a move, or reacting to the result. */
export type Mood = "idle" | "think" | "happy" | "sad";

type Look = {
  skin: string;
  shade: string;
  hair: string;
  cloth: string;
  /** Drawn behind the head (long hair, a headscarf). */
  back?: React.ReactNode;
  /** Drawn over the head (hair, cap). */
  top?: React.ReactNode;
  /** Drawn over the face (glasses, moustache, beard). */
  face?: React.ReactNode;
  /** Drawn over the clothes (collar, tie, drawstrings). */
  chest?: React.ReactNode;
  /** Brows angled down toward the nose. */
  fierce?: boolean;
  /** A headscarf hides the ears and frames a smaller face. */
  covered?: boolean;
};

const SHOULDERS = "M7 66 C9 51 19 46.5 32 46.5 C45 46.5 55 51 57 66 Z";

const LOOKS: Record<CoachId, Look> = {
  attacker: {
    skin: "#c98d63",
    shade: "#ad734d",
    hair: "#2a1d17",
    cloth: "#b8432c",
    top: (
      <>
        <path d="M19.6 28.5 C18 17 25 12.6 32 13 C38.6 11.4 46.2 15.4 44.4 28.5 C43 22.4 39.6 20.2 36 20.6 C33 17.6 27.4 19 24.2 21.2 C21.4 22.6 20.2 25.2 19.6 28.5 Z" fill="currentColor" />
        <path d="M28.6 14.4 L32.4 7.4 L34.6 13.4 L39.2 9 L39.6 15.6 Z" fill="currentColor" />
      </>
    ),
    chest: <path d="M27 46.6 L32 53 L37 46.6" fill="none" stroke="#7d2a1b" strokeWidth="1.6" strokeLinejoin="round" />,
    fierce: true,
  },
  defender: {
    skin: "#a86b47",
    shade: "#8d5536",
    hair: "#1f1a17",
    cloth: "#3f6b4a",
    top: <path d="M20 27.5 C19.4 18 25 14.4 32 14.4 C39 14.4 44.6 18 44 27.5 C42.2 21.6 38 20 32 20 C26 20 21.8 21.6 20 27.5 Z" fill="currentColor" />,
    face: <path d="M20.4 30.5 C20.8 40.4 26 44.6 32 44.6 C38 44.6 43.2 40.4 43.6 30.5 C42.2 36.2 39.4 39.4 35.6 40 C34.4 38.8 29.6 38.8 28.4 40 C24.6 39.4 21.8 36.2 20.4 30.5 Z" fill="#1f1a17" />,
    chest: <path d="M24 47.6 C27 50.4 37 50.4 40 47.6" fill="none" stroke="#2c4d34" strokeWidth="1.8" strokeLinecap="round" />,
  },
  positional: {
    skin: "#d9a27a",
    shade: "#bf8660",
    hair: "#3a2620",
    cloth: "#2f5e8f",
    back: <path d="M17 33 C15 18 23 11.6 32 11.6 C41 11.6 49 18 47 33 L48.6 50 L15.4 50 Z" fill="currentColor" />,
    top: <path d="M20 27.4 C20 18 26 14 33 14.4 C40 14.8 44.6 20 44 28 C41 22 36 19.6 30.6 20.2 C26.6 22 23 24.2 20 27.4 Z" fill="currentColor" />,
    face: (
      <>
        <circle cx="19.8" cy="34" r="1.3" fill="#e6c25a" />
        <circle cx="44.2" cy="34" r="1.3" fill="#e6c25a" />
      </>
    ),
    chest: <path d="M26 46.8 Q32 51 38 46.8" fill="none" stroke="#244a72" strokeWidth="1.6" strokeLinecap="round" />,
  },
  theory: {
    skin: "#e0b18c",
    shade: "#c4946d",
    hair: "#cfcbc3",
    cloth: "#47506a",
    top: (
      <>
        <path d="M19.6 32 C19 25 20 20.6 23.2 18.8 C22.4 23.6 22.4 27.4 22.4 32 Z" fill="currentColor" />
        <path d="M44.4 32 C45 25 44 20.6 40.8 18.8 C41.6 23.6 41.6 27.4 41.6 32 Z" fill="currentColor" />
      </>
    ),
    face: (
      <>
        <path d="M28.4 34.6 C30.4 33.8 33.6 33.8 35.6 34.6" fill="none" stroke="#bdb8ae" strokeWidth="1.4" strokeLinecap="round" />
        <g fill="rgba(255,255,255,0.18)" stroke="#2b2b2b" strokeWidth="1.1">
          <circle cx="27" cy="30" r="3.9" />
          <circle cx="37" cy="30" r="3.9" />
        </g>
        <path d="M30.9 29.6 Q32 28.8 33.1 29.6" fill="none" stroke="#2b2b2b" strokeWidth="1.1" />
      </>
    ),
    chest: (
      <>
        <path d="M27.4 46.6 L32 54 L36.6 46.6 Z" fill="#f2efe8" />
        <path d="M31 48.4 L33 48.4 L33.8 56 L32 58 L30.2 56 Z" fill="#a23b3b" />
      </>
    ),
  },
  opening: {
    skin: "#c98d63",
    shade: "#ad734d",
    hair: "#2f7d77",
    cloth: "#2f7d77",
    covered: true,
    back: <path d="M16.8 34 C15 18 23 10.8 32 10.8 C41 10.8 49 18 47.2 34 C47.4 43 42 48.4 32 49 C22 48.4 16.6 43 16.8 34 Z" fill="currentColor" />,
    top: <path d="M21.4 27 C22 19.6 26.6 16.6 32 16.6 C37.4 16.6 42 19.6 42.6 27 C40 22.6 36.4 21.2 32 21.2 C27.6 21.2 24 22.6 21.4 27 Z" fill="#256660" />,
    chest: <path d="M20 54 C26 50.6 38 50.6 44 54" fill="none" stroke="#256660" strokeWidth="1.6" strokeLinecap="round" />,
  },
  endgame: {
    skin: "#b97a55",
    shade: "#9c6240",
    hair: "#bdb7ad",
    cloth: "#7a5230",
    top: (
      <>
        <path d="M20 31 C19.6 26.4 20.2 23 21.6 21.4 L22.6 31 Z" fill="currentColor" />
        <path d="M44 31 C44.4 26.4 43.8 23 42.4 21.4 L41.4 31 Z" fill="currentColor" />
        <path d="M20.4 22.6 L21.6 13.4 C26 11.8 38 11.8 42.4 13.4 L43.6 22.6 C37 21 27 21 20.4 22.6 Z" fill="#1b1b1d" />
        <path d="M21 20.6 C27.4 19.2 36.6 19.2 43 20.6" fill="none" stroke="#c9a54a" strokeWidth="0.8" />
      </>
    ),
    face: <path d="M27.4 34.6 C29.4 33.2 31 33.6 32 34.6 C33 33.6 34.6 33.2 36.6 34.6 C35 36.2 33 35.8 32 35.2 C31 35.8 29 36.2 27.4 34.6 Z" fill="#8f877c" />,
    chest: (
      <g fill="#d8b27a">
        <circle cx="22" cy="55" r="1.2" />
        <circle cx="28" cy="52" r="1.2" />
        <circle cx="36" cy="52" r="1.2" />
        <circle cx="42" cy="55" r="1.2" />
        <circle cx="32" cy="58" r="1.2" />
      </g>
    ),
  },
  tactician: {
    skin: "#d4996f",
    shade: "#b87c54",
    hair: "#1c1c22",
    cloth: "#9c3a34",
    top: (
      <>
        <path d="M19.4 29 C18 18 24.6 12.8 32.6 13.2 C40.4 13.4 46 18.6 44.6 29 C43.6 23 41 20.8 37.4 20.4 L39.8 24.4 C35.8 21.6 30.4 20.6 26.6 21.6 C23 22.8 20.6 25.4 19.4 29 Z" fill="currentColor" />
        <path d="M35 12.6 L31.6 18.2 L34 18.2 L32.2 22.6 L37.2 16.4 L34.8 16.4 L36.8 12.6 Z" fill="#f2c335" />
      </>
    ),
    chest: (
      <g stroke="#e8ddd0" strokeWidth="1.2" strokeLinecap="round">
        <path d="M29 48 L29 55" />
        <path d="M35 48 L35 55" />
      </g>
    ),
    fierce: true,
  },
};

function Mouth({ mood }: { mood: Mood }) {
  if (mood === "happy") return <path d="M27.6 35.4 Q32 41.4 36.4 35.4 Z" fill="#5b2a22" />;
  if (mood === "sad") return <path d="M28.6 38.2 Q32 35.4 35.4 38.2" fill="none" stroke="#5b2a22" strokeWidth="1.4" strokeLinecap="round" />;
  if (mood === "think") return <path d="M30 37.2 L34.4 36.6" fill="none" stroke="#5b2a22" strokeWidth="1.4" strokeLinecap="round" />;
  return <path d="M28.6 36.6 Q32 38.8 35.4 36.6" fill="none" stroke="#5b2a22" strokeWidth="1.4" strokeLinecap="round" />;
}

function Eyes({ mood }: { mood: Mood }) {
  if (mood === "happy") {
    return (
      <g fill="none" stroke="#1d1a17" strokeWidth="1.5" strokeLinecap="round">
        <path d="M25.2 30.6 Q27 28.4 28.8 30.6" />
        <path d="M35.2 30.6 Q37 28.4 38.8 30.6" />
      </g>
    );
  }
  return (
    <g className="cf-eyes" fill="#1d1a17">
      <ellipse cx="27" cy="30" rx="1.6" ry="1.9" />
      <ellipse cx="37" cy="30" rx="1.6" ry="1.9" />
    </g>
  );
}

function Brows({ mood, fierce }: { mood: Mood; fierce?: boolean }) {
  const d =
    mood === "sad"
      ? ["M24.6 25.8 L29 24.6", "M35 24.6 L39.4 25.8"]
      : fierce || mood === "think"
        ? ["M24.6 24.4 L29 25.8", "M35 25.8 L39.4 24.4"]
        : ["M24.6 25 Q27 23.8 29 24.8", "M35 24.8 Q37 23.8 39.4 25"];
  return (
    <g fill="none" stroke="#2a201b" strokeWidth="1.3" strokeLinecap="round">
      <path d={d[0]} />
      <path d={d[1]} />
    </g>
  );
}

/** A drawn portrait of a coach whose face follows the game. */
export function CoachFace({ id, mood = "idle" }: { id: CoachId; mood?: Mood }) {
  const l = LOOKS[id];
  return (
    <svg className="coach-face" viewBox="0 0 64 64" data-mood={mood} aria-hidden="true" focusable="false">
      <g className="cf-body">
        <path d={SHOULDERS} fill={l.cloth} />
        {l.chest}
      </g>
      <g className="cf-head" style={{ color: l.hair }}>
        {l.back}
        {!l.covered && (
          <>
            <rect x="27" y="37" width="10" height="11" rx="3" fill={l.shade} />
            <circle cx="20" cy="30.5" r="2.6" fill={l.shade} />
            <circle cx="44" cy="30.5" r="2.6" fill={l.shade} />
          </>
        )}
        {l.covered ? <ellipse cx="32" cy="30.4" rx="10.4" ry="12" fill={l.skin} /> : <ellipse cx="32" cy="29.6" rx="12" ry="13.6" fill={l.skin} />}
        {l.top}
        <g className="cf-look">
          <Eyes mood={mood} />
        </g>
        <Brows mood={mood} fierce={l.fierce} />
        <path d="M31.4 31.4 Q32 33.6 33 33.2" fill="none" stroke={l.shade} strokeWidth="1.1" strokeLinecap="round" />
        {mood === "happy" && (
          <g fill="#e2725b" opacity="0.35">
            <circle cx="24.4" cy="34" r="2" />
            <circle cx="39.6" cy="34" r="2" />
          </g>
        )}
        {l.face}
        <Mouth mood={mood} />
      </g>
      {mood === "think" && (
        <g className="cf-dots" fill="#fffaf2">
          <circle cx="45" cy="13" r="1.6" />
          <circle cx="49.4" cy="13" r="1.6" />
          <circle cx="53.8" cy="13" r="1.6" />
        </g>
      )}
    </svg>
  );
}
