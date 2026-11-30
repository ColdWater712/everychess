"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api, type User } from "./api";

/** Who is signed in, shared by every component: one /api/auth/me call per page load. */
type State = { status: "loading" | "ready"; user: User | null };

let state: State = { status: "loading", user: null };
let started = false;
const listeners = new Set<() => void>();
const SERVER: State = { status: "loading", user: null };

function set(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

export function refreshUser(): Promise<User | null> {
  started = true;
  return api.me().then(
    (u) => {
      set({ status: "ready", user: u });
      return u;
    },
    () => {
      set({ status: "ready", user: null });
      return null;
    },
  );
}

/** After sign-in, sign-up, sign-out or a profile change. */
export function setUser(u: User | null) {
  started = true;
  set({ status: "ready", user: u });
}

export function useUser(): State {
  const s = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
    () => SERVER,
  );
  useEffect(() => {
    if (!started) refreshUser();
  }, []);
  return s;
}

/** Only same-site paths are allowed as a redirect after signing in. */
export function safeNext(next: string | null, fallback = "/dashboard"): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}
