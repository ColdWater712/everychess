"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { AuthForm } from "./AccountDialog";
import { Topbar } from "./Topbar";
import { DICTS } from "@/lib/i18n";
import { useSharedSettings } from "@/lib/settings";
import { safeNext, setUser, useUser } from "@/lib/user";

/** Full pages for signing in and signing up; `?next=/path` returns there afterwards. */
export function AuthPage({ mode }: { mode: "signin" | "signup" }) {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const a = t.account;
  const d = t.dashboard;
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { status, user } = useUser();
  const other = mode === "signin" ? "/register" : "/login";
  const keepNext = params.get("next") ? `?next=${encodeURIComponent(next)}` : "";

  // Already signed in: nothing to do here
  useEffect(() => {
    if (status === "ready" && user) router.replace(next);
  }, [status, user, next, router]);

  return (
    <>
      <Topbar t={t} current="auth" lang={settings.lang} onLang={(l) => update({ lang: l })} skipTo="#auth" skipLabel={t.skip} />
      <main className="page page-auth" id="auth" tabIndex={-1}>
        <section className="panel auth-panel" aria-labelledby="auth-title">
          <h1 id="auth-title" className="families-title">
            {mode === "signin" ? a.signInTitle : a.signUpTitle}
          </h1>
          <AuthForm
            mode={mode}
            level={settings.level}
            lang={settings.lang}
            t={t}
            onUser={(u) => {
              setUser(u);
              if (u) update({ level: u.level, lang: u.lang });
            }}
            onMode={(m) => {
              if (m === "games") router.replace(next);
              else router.push((m === "signin" ? "/login" : "/register") + keepNext);
            }}
          />
          <p className="verdict-note auth-alt">
            {mode === "signin" ? d.noAccount : d.haveAccount}{" "}
            <Link href={other + keepNext}>{mode === "signin" ? a.signUp : a.signIn}</Link>
          </p>
          <p className="verdict-note">
            <Link href="/profile">{d.withoutAccount}</Link>
          </p>
        </section>
      </main>
    </>
  );
}
