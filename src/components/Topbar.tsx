"use client";

import { LogIn, Menu, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import type { Dict, Lang } from "@/lib/i18n";
import { useUser } from "@/lib/user";

export type Section = "play" | "analysis" | "openings" | "games" | "puzzles" | "blindfold" | "profile" | "dashboard" | "auth";

const LINKS: { id: Section; href: string; label: (t: Dict) => string }[] = [
  { id: "dashboard", href: "/dashboard", label: (t) => t.home.nav },
  { id: "play", href: "/play", label: (t) => t.play.nav },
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
  onLang: (l: Lang) => void;
  skipTo: string;
  skipLabel: string;
  /** Page actions on the right, before the level and language controls end the row */
  children?: ReactNode;
};

export function Topbar({ t, current, lang, onLang, skipTo, skipLabel, children }: Props) {
  const { status, user } = useUser();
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
      h.classList.add("is-ready");
    };
    // On phones the link row can scroll: mark which side is hidden, and bring the current page into view
    const nav = ul.parentElement!;
    const edges = () => {
      const more = nav.scrollWidth - nav.clientWidth > 2;
      const start = nav.scrollLeft > 2;
      const end = nav.scrollLeft < nav.scrollWidth - nav.clientWidth - 2;
      if (!more) delete nav.dataset.overflow;
      else nav.dataset.overflow = start && end ? "both" : start ? "start" : "end";
    };
    let centred = false;
    const centre = () => {
      const link = ul.querySelector<HTMLElement>('[aria-current="page"]');
      if (centred || !link || !h.classList.contains("is-wide")) return;
      centred = true;
      if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, link.offsetLeft - nav.offsetLeft - nav.clientWidth / 2 + link.offsetWidth / 2);
    };
    nav.addEventListener("scroll", edges, { passive: true });
    const ro = new ResizeObserver(() => {
      sync();
      centre();
      edges();
    });
    ro.observe(h);
    ro.observe(ul);
    return () => {
      ro.disconnect();
      nav.removeEventListener("scroll", edges);
    };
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
  );
}
