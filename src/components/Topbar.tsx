"use client";

import { BookOpen, Database, EyeOff, LayoutDashboard, LogIn, Microscope, PanelLeft, Puzzle, Settings, Swords, UserRound, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Dict, Lang } from "@/lib/i18n";
import { useUser } from "@/lib/user";

export type Section = "play" | "analysis" | "openings" | "games" | "puzzles" | "blindfold" | "profile" | "dashboard" | "auth" | "settings";

const LINKS: { id: Section; href: string; icon: LucideIcon; label: (t: Dict) => string }[] = [
  { id: "dashboard", href: "/dashboard", icon: LayoutDashboard, label: (t) => t.home.nav },
  { id: "play", href: "/play", icon: Swords, label: (t) => t.play.nav },
  { id: "analysis", href: "/", icon: Microscope, label: (t) => t.navAnalysis },
  { id: "openings", href: "/openings", icon: BookOpen, label: (t) => t.navOpenings },
  { id: "games", href: "/games", icon: Database, label: (t) => t.navGames },
  { id: "puzzles", href: "/puzzles", icon: Puzzle, label: (t) => t.navPuzzles },
  { id: "blindfold", href: "/blindfold", icon: EyeOff, label: (t) => t.navBlindfold },
];

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="0" y="0" width="8" height="8" />
      <rect x="8" y="8" width="8" height="8" />
      <rect x="0.5" y="0.5" width="15" height="15" fill="none" />
    </svg>
  );
}

/** Wide screens show the sidebar beside the page; narrower ones open it as a drawer over the page. */
const WIDE = "(min-width: 1080px)";
const STORE = "ec:sidebar";

type Props = {
  t: Dict;
  current: Section;
  lang: Lang;
  onLang: (l: Lang) => void;
  skipTo: string;
  skipLabel: string;
  /** Page actions on the right, before the language and account controls */
  children?: ReactNode;
};

export function Topbar({ t, current, lang, onLang, skipTo, skipLabel, children }: Props) {
  const { status, user } = useUser();
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    // Older browsers without the Popover API get the polyfill, loaded only when needed
    if (!Object.hasOwn(HTMLElement.prototype, "popover")) import("@oddbird/popover-polyfill");
  }, []);

  // The drawer (narrow screens) is a non-modal popover made modal by hand: the rest of the page is inert while it is open
  function others(): HTMLElement[] {
    const el = nav.current;
    return el?.parentElement ? ([...el.parentElement.children].filter((c) => c !== el) as HTMLElement[]) : [];
  }

  function closeDrawer(returnFocus = true) {
    const el = nav.current;
    if (!el || !el.hasAttribute("aria-modal")) return;
    el.hidePopover?.();
    el.removeAttribute("aria-modal");
    others().forEach((o) => (o.inert = false));
    setExpanded(false);
    if (returnFocus) toggle.current?.focus();
  }

  function openDrawer() {
    const el = nav.current;
    if (!el) return;
    el.showPopover();
    el.setAttribute("aria-modal", "true");
    others().forEach((o) => (o.inert = true));
    setExpanded(true);
    el.querySelector<HTMLElement>(".sidenav-close")?.focus();
  }

  // Sidebar or drawer, following the screen width
  useEffect(() => {
    const el = nav.current!;
    const mq = window.matchMedia(WIDE);
    const apply = () => {
      if (mq.matches) {
        closeDrawer(false);
        el.removeAttribute("popover");
        el.removeAttribute("role");
        setExpanded(document.documentElement.dataset.sidebar !== "closed");
      } else {
        el.setAttribute("popover", "manual");
        el.setAttribute("role", "dialog");
        setExpanded(false);
      }
    };
    apply();
    mq.addEventListener("change", apply);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      mq.removeEventListener("change", apply);
      document.removeEventListener("keydown", onKey);
      others().forEach((o) => (o.inert = false));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- set up once; the handlers read refs
  }, []);

  function onToggle() {
    if (window.matchMedia(WIDE).matches) {
      const closed = document.documentElement.dataset.sidebar !== "closed";
      if (closed) document.documentElement.dataset.sidebar = "closed";
      else delete document.documentElement.dataset.sidebar;
      try {
        localStorage.setItem(STORE, closed ? "closed" : "open");
      } catch {}
      setExpanded(!closed);
    } else if (nav.current?.hasAttribute("aria-modal")) {
      closeDrawer();
    } else {
      openDrawer();
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-row">
          <a className="skip" href={skipTo}>
            {skipLabel}
          </a>
          <div className="topbar-start">
            <button
              ref={toggle}
              type="button"
              className="icon-btn sidenav-toggle"
              aria-controls="sidenav"
              aria-expanded={expanded}
              aria-label={expanded ? t.navHide : t.navShow}
              title={expanded ? t.navHide : t.navShow}
              onClick={onToggle}
            >
              <PanelLeft size={18} aria-hidden="true" />
            </button>
            <Link className="brand" href="/dashboard">
              <BrandMark />
              EveryChess
            </Link>
          </div>
          <div className="topbar-controls">
            <fieldset className="segmented segmented-lang" aria-label={t.language}>
              <legend className="sr-only">{t.language}</legend>
              {(["id", "en"] as const).map((l) => (
                <label key={l}>
                  <input type="radio" name="lang" value={l} checked={lang === l} onChange={() => onLang(l)} />
                  <span lang={l}>{l.toUpperCase()}</span>
                </label>
              ))}
            </fieldset>
            {children}
            {user ? (
              <Link
                className="btn btn-quiet profile-link"
                href="/profile"
                aria-label={`${t.profile.title}: ${user.display_name}`}
                title={t.profile.title}
                aria-current={current === "profile" ? "page" : undefined}
              >
                <UserRound size={16} aria-hidden="true" />
                <span className="profile-link-label">{user.display_name}</span>
              </Link>
            ) : (
              <Link
                className="btn btn-quiet profile-link"
                href="/login"
                aria-label={t.account.signIn}
                title={t.account.signIn}
                aria-current={current === "auth" ? "page" : undefined}
                data-pending={status === "loading" || undefined}
              >
                <LogIn size={16} aria-hidden="true" />
                <span className="profile-link-label">{t.account.signIn}</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      <nav
        id="sidenav"
        ref={nav}
        className="sidenav"
        aria-label="EveryChess"
        onClick={(e) => {
          // A tap on the dimmed area beside the drawer closes it
          if (e.target === e.currentTarget) closeDrawer();
        }}
      >
        <div className="sidenav-sheet">
          <div className="sidenav-head">
            <Link className="brand" href="/dashboard" onClick={() => closeDrawer(false)}>
              <BrandMark />
              EveryChess
            </Link>
            <button type="button" className="icon-btn sidenav-close" aria-label={t.navClose} onClick={() => closeDrawer()}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <ul className="sidenav-list">
            {LINKS.map(({ id, href, icon: Icon, label }) => (
              <li key={id}>
                <Link href={href} aria-current={id === current ? "page" : undefined} onClick={() => closeDrawer(false)}>
                  <Icon size={18} aria-hidden="true" />
                  <span>{label(t)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <ul className="sidenav-list sidenav-foot">
            <li>
              <Link href="/settings" aria-current={current === "settings" ? "page" : undefined} onClick={() => closeDrawer(false)}>
                <Settings size={18} aria-hidden="true" />
                <span>{t.settings.title}</span>
              </Link>
            </li>
            <li>
              <Link href={user ? "/profile" : "/login"} aria-current={current === "profile" ? "page" : undefined} onClick={() => closeDrawer(false)}>
                <UserRound size={18} aria-hidden="true" />
                <span>{user ? user.display_name : t.account.signIn}</span>
              </Link>
            </li>
          </ul>
        </div>
      </nav>
    </>
  );
}
