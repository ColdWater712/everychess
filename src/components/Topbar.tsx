"use client";

import {
  BookMarked,
  BookOpen,
  Database,
  EyeOff,
  Globe,
  LayoutDashboard,
  LogIn,
  Menu,
  Microscope,
  Moon,
  PanelLeft,
  Puzzle,
  Search,
  Settings,
  Sun,
  Swords,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Dict, Lang } from "@/lib/i18n";
import { loadRepertoire, search as searchOpenings, type Repertoire } from "@/lib/openings";
import { usePrefs } from "@/lib/prefs";
import { useUser } from "@/lib/user";

export type Section = "play" | "analysis" | "study" | "openings" | "games" | "puzzles" | "blindfold" | "profile" | "dashboard" | "auth" | "settings";

type NavItem = { id: Section; href: string; icon: LucideIcon; label: (t: Dict) => string };
type NavGroup = { key: string; heading?: (t: Dict) => string; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    key: "home",
    items: [{ id: "dashboard", href: "/", icon: LayoutDashboard, label: (t) => t.home.nav }],
  },
  {
    key: "play",
    heading: (t) => t.navGroups.play,
    items: [{ id: "play", href: "/play", icon: Swords, label: (t) => t.play.nav }],
  },
  {
    key: "learn",
    heading: (t) => t.navGroups.learn,
    items: [
      { id: "analysis", href: "/analysis", icon: Microscope, label: (t) => t.navAnalysis },
      { id: "study", href: "/study", icon: BookMarked, label: (t) => t.navStudy },
      { id: "openings", href: "/openings", icon: BookOpen, label: (t) => t.navOpenings },
      { id: "games", href: "/games", icon: Database, label: (t) => t.navGames },
    ],
  },
  {
    key: "train",
    heading: (t) => t.navGroups.train,
    items: [
      { id: "puzzles", href: "/puzzles", icon: Puzzle, label: (t) => t.navPuzzles },
      { id: "blindfold", href: "/blindfold", icon: EyeOff, label: (t) => t.navBlindfold },
    ],
  },
];

const LINKS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

type CmdItem = { key: string; href: string; title: string; meta?: string; eco?: string; icon: LucideIcon; group: "page" | "opening" };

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
  const [prefs, updatePrefs] = usePrefs();
  const router = useRouter();
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const cmdDialog = useRef<HTMLDialogElement>(null);
  const cmdInput = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(true);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [rep, setRep] = useState<Repertoire | null>(null);

  useEffect(() => {
    // Older browsers without the Popover API get the polyfill, loaded only when needed
    if (!Object.hasOwn(HTMLElement.prototype, "popover")) import("@oddbird/popover-polyfill");
  }, []);

  // Global Ctrl+K / Cmd+K shortcut for quick search
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openCmd();
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openCmd only reads stable refs/setters
  }, []);

  function openCmd() {
    const d = cmdDialog.current;
    if (!d) return;
    if (!d.open) d.showModal();
    setCmdOpen(true);
    setQuery("");
    setActiveIdx(0);
    if (!rep) {
      loadRepertoire().then(setRep, () => {});
    }
    requestAnimationFrame(() => cmdInput.current?.focus());
  }

  function closeCmd() {
    const d = cmdDialog.current;
    if (d?.open) d.close();
    setCmdOpen(false);
  }

  const pageItems = useMemo<CmdItem[]>(
    () => [
      ...LINKS.map((l) => ({ key: `p:${l.id}`, href: l.href, title: l.label(t), icon: l.icon, group: "page" as const })),
      { key: "p:coach", href: "/play?mode=coach", title: t.coach.vs, icon: Swords, group: "page" as const },
      { key: "p:guide", href: "/openings/guide", title: t.openings.tabs.guide, icon: BookOpen, group: "page" as const },
      { key: "p:settings", href: "/settings", title: t.settings.title, icon: Settings, group: "page" as const },
      { key: "p:profile", href: "/profile", title: t.profile.title, icon: UserRound, group: "page" as const },
    ],
    [t],
  );

  const results = useMemo<CmdItem[]>(() => {
    const q = query.trim().toLowerCase();
    const matchedPages = q ? pageItems.filter((p) => p.title.toLowerCase().includes(q) || p.href.includes(q)) : pageItems.slice(0, 7);
    const matchedOpenings: CmdItem[] =
      q && rep
        ? searchOpenings(rep, q, 8).map((o) => ({
            key: `o:${o.slug}`,
            href: `/openings?o=${o.slug}`,
            title: o.name,
            eco: o.eco,
            meta: o.san.slice(0, 6).join(" "),
            icon: BookOpen,
            group: "opening" as const,
          }))
        : [];
    return [...matchedPages, ...matchedOpenings];
  }, [query, pageItems, rep]);

  function selectResult(item: CmdItem) {
    closeCmd();
    router.push(item.href);
  }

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

  const isLight = prefs.theme === "light";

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
              <PanelLeft size={18} className="sidenav-icon-desktop" aria-hidden="true" />
              <Menu size={20} className="sidenav-icon-mobile" aria-hidden="true" />
            </button>
            <Link className="brand" href="/">
              <BrandMark />
              EveryChess
            </Link>
          </div>

          <div className="topbar-center">
            <button
              type="button"
              className="topbar-search"
              onClick={openCmd}
              aria-label={t.topbar.searchPlaceholder}
              title={t.topbar.searchPlaceholder}
            >
              <Search size={15} className="topbar-search-icon" aria-hidden="true" />
              <span className="topbar-search-text">{t.topbar.searchShort}</span>
              <kbd className="topbar-kbd">Ctrl K</kbd>
            </button>
          </div>

          <div className="topbar-controls">
            {children}
            <button
              type="button"
              className="icon-btn theme-btn"
              onClick={() => updatePrefs({ theme: isLight ? "dark" : "light" })}
              aria-label={isLight ? t.topbar.themeToDark : t.topbar.themeToLight}
              title={isLight ? t.topbar.themeToDark : t.topbar.themeToLight}
            >
              {isLight ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="lang-btn"
              onClick={() => onLang(lang === "id" ? "en" : "id")}
              aria-label={t.topbar.switchLang}
              title={t.topbar.switchLang}
            >
              <Globe size={15} aria-hidden="true" />
              <span className="lang-btn-active">{lang.toUpperCase()}</span>
              <span className="lang-btn-sep" aria-hidden="true">
                /
              </span>
              <span className="lang-btn-alt">{lang === "id" ? "EN" : "ID"}</span>
            </button>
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

      <dialog
        ref={cmdDialog}
        className="cmd-dialog"
        aria-label={t.topbar.searchPlaceholder}
        onClose={() => setCmdOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeCmd();
        }}
      >
        {cmdOpen && (
          <div className="cmd-box">
            <div className="cmd-input-row">
              <Search size={16} className="topbar-search-icon" aria-hidden="true" />
              <input
                ref={cmdInput}
                type="search"
                className="cmd-input"
                placeholder={t.topbar.searchPlaceholder}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIdx((i) => (results.length ? (i + 1) % results.length : 0));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIdx((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
                  } else if (e.key === "Enter" && results[activeIdx]) {
                    e.preventDefault();
                    selectResult(results[activeIdx]);
                  }
                }}
              />
              <button type="button" className="icon-btn cmd-close" onClick={closeCmd} aria-label={t.navClose}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="cmd-results" role="listbox">
              {!results.length ? (
                <p className="cmd-empty">{t.topbar.searchEmpty}</p>
              ) : (
                results.map((item, idx) => {
                  const Icon = item.icon;
                  const prevGroup = idx > 0 ? results[idx - 1].group : null;
                  return (
                    <div key={item.key}>
                      {item.group !== prevGroup && (
                        <div className="cmd-group-label">{item.group === "page" ? t.topbar.pages : t.topbar.openings}</div>
                      )}
                      <button
                        type="button"
                        role="option"
                        aria-selected={idx === activeIdx}
                        className="cmd-item"
                        data-active={idx === activeIdx || undefined}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => selectResult(item)}
                      >
                        <Icon size={15} className="cmd-item-icon" aria-hidden="true" />
                        {item.eco && <span className="eco-chip">{item.eco}</span>}
                        <span className="cmd-item-title">{item.title}</span>
                        {item.meta && <span className="cmd-item-meta mono">{item.meta}</span>}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </dialog>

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
            <Link className="brand" href="/" onClick={() => closeDrawer(false)}>
              <BrandMark />
              EveryChess
            </Link>
            <button type="button" className="icon-btn sidenav-close" aria-label={t.navClose} onClick={() => closeDrawer()}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="sidenav-groups">
            {NAV_GROUPS.map((group) => (
              <div key={group.key} className="sidenav-group">
                {group.heading && <div className="sidenav-group-label">{group.heading(t)}</div>}
                <ul className="sidenav-list">
                  {group.items.map(({ id, href, icon: Icon, label }) => (
                    <li key={id}>
                      <Link href={href} aria-current={id === current ? "page" : undefined} onClick={() => closeDrawer(false)}>
                        <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                        <span>{label(t)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <ul className="sidenav-list sidenav-foot">
            <li>
              <Link href="/settings" aria-current={current === "settings" ? "page" : undefined} onClick={() => closeDrawer(false)}>
                <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>{t.settings.title}</span>
              </Link>
            </li>
            <li>
              <Link href={user ? "/profile" : "/login"} aria-current={current === "profile" ? "page" : undefined} onClick={() => closeDrawer(false)}>
                <UserRound size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>{user ? user.display_name : t.account.signIn}</span>
              </Link>
            </li>
          </ul>
        </div>
      </nav>

      <nav className="mobile-nav" aria-label={t.navMenu}>
        <Link href="/" className="mobile-nav-item" aria-current={current === "dashboard" ? "page" : undefined}>
          <LayoutDashboard size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{t.home.nav}</span>
        </Link>
        <Link href="/play" className="mobile-nav-item" aria-current={current === "play" ? "page" : undefined}>
          <Swords size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{t.play.nav}</span>
        </Link>
        <Link href="/analysis" className="mobile-nav-item" aria-current={current === "analysis" ? "page" : undefined}>
          <Microscope size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{t.navAnalysis}</span>
        </Link>
        <Link href="/study" className="mobile-nav-item" aria-current={current === "study" ? "page" : undefined}>
          <BookMarked size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{t.navStudy}</span>
        </Link>
        <button
          type="button"
          className="mobile-nav-item"
          data-active={expanded || current === "openings" || current === "games" || current === "puzzles" || current === "blindfold" || current === "settings" || current === "profile" || undefined}
          onClick={() => (nav.current?.hasAttribute("aria-modal") ? closeDrawer() : openDrawer())}
        >
          <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{t.navMenu}</span>
        </button>
      </nav>
    </>
  );
}
