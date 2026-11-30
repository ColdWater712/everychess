"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import type { Level } from "@/lib/accounts";
import type { Dict, Lang } from "@/lib/i18n";

export type Section = "analysis" | "openings" | "games" | "puzzles" | "blindfold";

const LINKS: { id: Section; href: string; label: (t: Dict) => string }[] = [
  { id: "analysis", href: "/", label: (t) => t.navAnalysis },
  { id: "openings", href: "/openings", label: (t) => t.navOpenings },
  { id: "games", href: "/games", label: (t) => t.navGames },
  { id: "puzzles", href: "/puzzles", label: (t) => t.navPuzzles },
  { id: "blindfold", href: "/blindfold", label: (t) => t.navBlindfold },
];

type Props = {
  t: Dict;
  current: Section;
  lang: Lang;
  level: Level;
  onLang: (l: Lang) => void;
  onLevel: (l: Level) => void;
  skipTo: string;
  skipLabel: string;
  /** Page actions on the right, before the level and language controls end the row */
  children?: ReactNode;
};

export function Topbar({ t, current, lang, level, onLang, onLevel, skipTo, skipLabel, children }: Props) {
  const header = useRef<HTMLElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // Inline links when the whole row fits, a popover menu when it does not (no fixed breakpoint)
  useEffect(() => {
    // Older browsers without the Popover API get the polyfill, loaded only when needed
    if (!Object.hasOwn(HTMLElement.prototype, "popover")) import("@oddbird/popover-polyfill");
  }, []);

  useEffect(() => {
    const h = header.current!;
    const r = row.current!;
    const ul = list.current!;
    let lastWidth = 0;
    const sync = () => {
      const width = h.clientWidth;
      const wide = h.classList.contains("is-wide");
      if (!wide && width <= lastWidth) return;
      lastWidth = width;
      const wasOpen = ul.matches(":is(:popover-open, .\\:popover-open)");
      h.classList.add("is-wide", "is-measuring");
      ul.removeAttribute("popover");
      const fits = r.scrollWidth <= r.clientWidth;
      if (!fits) {
        h.classList.remove("is-wide");
        ul.setAttribute("popover", "auto");
        if (wasOpen) ul.showPopover();
      }
      requestAnimationFrame(() => h.classList.remove("is-measuring"));
    };
    const ro = new ResizeObserver(sync);
    ro.observe(h);
    ro.observe(ul);
    return () => ro.disconnect();
  }, []);

  return (
    <header className="topbar" ref={header}>
      <div className="topbar-row" ref={row}>
        <a className="skip" href={skipTo}>
          {skipLabel}
        </a>
        <Link className="brand" href="/">
          <svg className="brand-mark" viewBox="0 0 16 16" aria-hidden="true">
            <rect x="0" y="0" width="8" height="8" />
            <rect x="8" y="8" width="8" height="8" />
            <rect x="0.5" y="0.5" width="15" height="15" fill="none" />
          </svg>
          EveryChess
        </Link>
        <nav className="topnav" aria-label="EveryChess">
          <button className="btn btn-quiet btn-sm topnav-toggle" type="button" popoverTarget="topnav-list" aria-controls="topnav-list">
            <Menu size={16} aria-hidden="true" />
            <span>{t.navMenu}</span>
          </button>
          <ul id="topnav-list" className="topnav-list" ref={list} {...{ popover: "auto" }}>
            {LINKS.map((l) => (
              <li key={l.id}>
                <Link href={l.href} aria-current={l.id === current ? "page" : undefined} onClick={() => list.current?.hidePopover?.()}>
                  {l.label(t)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="topbar-controls">
          <fieldset className="segmented" aria-label={t.level}>
            <legend className="sr-only">{t.level}</legend>
            {(["beginner", "advanced", "master"] as const).map((l) => (
              <label key={l} title={t.levelHint[l]}>
                <input type="radio" name="level" value={l} checked={level === l} onChange={() => onLevel(l)} />
                <span>{t.levels[l]}</span>
              </label>
            ))}
          </fieldset>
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
        </div>
      </div>
    </header>
  );
}
