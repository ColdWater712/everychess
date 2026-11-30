"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { CoachId } from "./coaches";

/** Board, sound and coach preferences, kept in this browser ("ec:prefs") and shared by every screen. */
export type Prefs = {
  theme: "dark" | "light";
  boardTheme: "wood" | "green" | "blue" | "slate" | "marble";
  pieces: "classic" | "glyph";
  coords: boolean;
  lastMove: boolean;
  legalDots: boolean;
  premove: boolean;
  autoQueen: boolean;
  sound: boolean;
  volume: number;
  engineArrows: boolean;
  coach: CoachId;
  /** always: play the end-of-game animation even with reduced motion; system: follow the device; off */
  endAnimation: "always" | "system" | "off";
};

export const DEFAULT_PREFS: Prefs = {
  theme: "dark",
  boardTheme: "wood",
  pieces: "classic",
  coords: true,
  lastMove: true,
  legalDots: true,
  premove: true,
  autoQueen: false,
  sound: true,
  volume: 0.6,
  engineArrows: true,
  coach: "positional",
  endAnimation: "always",
};

const KEY = "ec:prefs";
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: Prefs } | null = null;

export function readPrefs(): Prefs {
  if (typeof localStorage === "undefined") return DEFAULT_PREFS;
  const raw = localStorage.getItem(KEY);
  if (cache && cache.raw === raw) return cache.value;
  let value = DEFAULT_PREFS;
  try {
    value = { ...DEFAULT_PREFS, ...(JSON.parse(raw ?? "{}") ?? {}) };
  } catch {}
  cache = { raw, value };
  return value;
}

/** Board look is set on <html> so plain CSS can follow it on every board. */
export function applyPrefs(p: Prefs) {
  const d = document.documentElement.dataset;
  d.theme = p.theme;
  d.boardTheme = p.boardTheme;
  d.coords = p.coords ? "on" : "off";
  d.lastMove = p.lastMove ? "on" : "off";
  d.legalDots = p.legalDots ? "on" : "off";
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => e.key === KEY && fn();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

export function usePrefs(): [Prefs, (patch: Partial<Prefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, readPrefs, () => DEFAULT_PREFS);
  const update = useCallback((patch: Partial<Prefs>) => {
    const next = { ...readPrefs(), ...patch };
    localStorage.setItem(KEY, JSON.stringify(next));
    applyPrefs(next);
    listeners.forEach((l) => l());
  }, []);
  return [prefs, update];
}
