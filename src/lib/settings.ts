"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Level } from "./accounts";
import type { Lang } from "./i18n";

/** Level and language, shared by every screen through localStorage ("ec:settings"). */
export type SharedSettings = { lang: Lang; level: Level };

const KEY = "ec:settings";
const SERVER: SharedSettings = { lang: "id", level: "advanced" };
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: SharedSettings } | null = null;

function read(): SharedSettings {
  const raw = localStorage.getItem(KEY);
  if (cache && cache.raw === raw) return cache.value;
  let value: SharedSettings;
  try {
    const s = JSON.parse(raw ?? "null");
    const lang: Lang = s?.lang ?? (navigator.language.toLowerCase().startsWith("id") ? "id" : "en");
    value = { lang, level: s?.level ?? "advanced" };
  } catch {
    value = SERVER;
  }
  cache = { raw, value };
  return value;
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

export function useSharedSettings(): [SharedSettings, (patch: Partial<SharedSettings>) => void] {
  const settings = useSyncExternalStore(subscribe, read, () => SERVER);
  const update = useCallback((patch: Partial<SharedSettings>) => {
    let prev: Record<string, unknown> = {};
    try {
      prev = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    } catch {}
    localStorage.setItem(KEY, JSON.stringify({ ...prev, ...read(), ...patch }));
    document.documentElement.lang = patch.lang ?? read().lang;
    listeners.forEach((l) => l());
  }, []);
  return [settings, update];
}
