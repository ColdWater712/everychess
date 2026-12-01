"use client";

import { Check, Download, FolderOpen, LoaderCircle, LogIn, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AccountDialog, syncLinkedAccounts, type AccountMode } from "./AccountDialog";
import { Topbar } from "./Topbar";
import { AccountOverview } from "./AccountOverview";
import { ApiError, api, type User } from "@/lib/api";
import type { Level } from "@/lib/accounts";
import { DICTS } from "@/lib/i18n";
import { useSharedSettings } from "@/lib/settings";
import { setUser as shareUser } from "@/lib/user";

const LEVELS: Level[] = ["beginner", "advanced", "master"];

export function Profile() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const p = t.profile;
  const router = useRouter();

  const [user, setUser] = useState<User | null>(null);
  const [checked, setChecked] = useState(false);
  const [dialog, setDialog] = useState<{ open: boolean; mode: AccountMode }>({ open: false, mode: "signin" });
  const [form, setForm] = useState({ display_name: "", lichess_username: "", chesscom_username: "" });
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [gamesVersion, setGamesVersion] = useState(0);

  function adopt(u: User | null) {
    setUser(u);
    shareUser(u);
    if (u) {
      setForm({ display_name: u.display_name, lichess_username: u.lichess_username ?? "", chesscom_username: u.chesscom_username ?? "" });
      update({ level: u.level, lang: u.lang });
    }
  }

  useEffect(() => {
    api.me().then(
      (u) => {
        adopt(u);
        setChecked(true);
      },
      () => setChecked(true),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount
  }, []);

  async function choose(patch: { level?: Level; lang?: "id" | "en" }) {
    update(patch);
    setNote(null);
    setError(null);
    if (!user) return;
    try {
      setUser(await api.updateMe(patch));
      setNote(p.saved);
    } catch (e) {
      setError(t.account.errors[e instanceof ApiError ? e.code : "error"] ?? t.account.errors.error);
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setNote(null);
    setError(null);
    try {
      adopt(
        await api.updateMe({
          display_name: form.display_name.trim(),
          lichess_username: form.lichess_username.trim() || null,
          chesscom_username: form.chesscom_username.trim() || null,
        }),
      );
      setNote(p.saved);
    } catch (e) {
      setError(t.account.errors[e instanceof ApiError ? e.code : "error"] ?? t.account.errors.error);
    }
  }

  async function importFromLinked() {
    if (!user) return;
    const lichess = form.lichess_username.trim() || null;
    const chesscom = form.chesscom_username.trim() || null;
    if (!lichess && !chesscom) return;
    setImporting(true);
    setNote(null);
    setError(null);
    try {
      if (lichess !== (user.lichess_username ?? null) || chesscom !== (user.chesscom_username ?? null)) {
        adopt(await api.updateMe({ lichess_username: lichess, chesscom_username: chesscom }));
      }
      const count = await syncLinkedAccounts(lichess, chesscom, 15);
      setNote(count > 0 ? p.importedCount(count) : p.noGamesImported);
      if (count > 0) setGamesVersion((v) => v + 1);
    } catch (e) {
      setError(t.account.errors[e instanceof ApiError ? e.code : "error"] ?? t.account.errors.error);
    } finally {
      setImporting(false);
    }
  }

  return (
    <>
      <Topbar t={t} current="profile" lang={settings.lang} onLang={(l) => choose({ lang: l })} skipTo="#profile" skipLabel={t.skip} />
      <main className="page" id="profile" tabIndex={-1}>
        {user ? (
          <AccountOverview t={t} />
        ) : (
          <header className="page-head">
            <h1 className="families-title">{p.heading}</h1>
          </header>
        )}
        <h2 className="section-title">{p.heading}</h2>

        <section className="panel" aria-labelledby="pf-level">
          <h2 id="pf-level" className="panel-title">
            {p.level}
          </h2>
          <p className="verdict-note">{p.levelIntro}</p>
          <div className="level-cards" role="radiogroup" aria-labelledby="pf-level">
            {LEVELS.map((l) => (
              <label key={l} className="level-card">
                <input type="radio" name="level" value={l} checked={settings.level === l} onChange={() => choose({ level: l })} />
                <span className="level-card-name">
                  {settings.level === l && <Check size={16} aria-hidden="true" />}
                  {t.levels[l]}
                </span>
                <span className="verdict-note">{t.levelHint[l]}</span>
              </label>
            ))}
          </div>
          <p className="verdict-note" role="status">
            {user ? note : p.savedLocal}
          </p>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </section>

        <section className="panel" aria-labelledby="pf-account">
          <h2 id="pf-account" className="panel-title">
            {p.account}
          </h2>
          {checked && !user && (
            <>
              <p className="verdict-note">{p.signedOut}</p>
              <p className="verdict-note">{t.account.why}</p>
              <div className="bf-row">
                <Link className="btn btn-primary" href="/login?next=/profile">
                  <LogIn size={16} aria-hidden="true" /> {t.account.signIn}
                </Link>
                <Link className="btn btn-quiet" href="/register?next=/profile">
                  <UserPlus size={16} aria-hidden="true" /> {t.account.signUp}
                </Link>
              </div>
            </>
          )}
          {user && (
            <>
              <dl className="pf-facts">
                <div>
                  <dt>{t.account.email}</dt>
                  <dd>{user.email}</dd>
                </div>
                <div>
                  <dt>{p.puzzleRating}</dt>
                  <dd className="mono">{user.puzzle_rating}</dd>
                </div>
              </dl>
              <form className="pf-form" onSubmit={saveProfile}>
                <label className="field-group">
                  <span className="panel-label">{p.name}</span>
                  <input className="input" required maxLength={60} autoComplete="nickname" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
                </label>
                <label className="field-group">
                  <span className="panel-label">{p.lichess}</span>
                  <input className="input" maxLength={40} autoComplete="off" spellCheck={false} value={form.lichess_username} onChange={(e) => setForm({ ...form, lichess_username: e.target.value })} />
                </label>
                <label className="field-group">
                  <span className="panel-label">{p.chesscom}</span>
                  <input className="input" maxLength={40} autoComplete="off" spellCheck={false} value={form.chesscom_username} onChange={(e) => setForm({ ...form, chesscom_username: e.target.value })} />
                </label>
                <div className="bf-row">
                  <button type="submit" className="btn btn-primary">
                    {p.saveProfile}
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    disabled={importing || (!form.lichess_username.trim() && !form.chesscom_username.trim())}
                    onClick={importFromLinked}
                  >
                    {importing ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
                    {importing ? p.importingGames : p.importGames}
                  </button>
                  <button type="button" className="btn btn-quiet" onClick={() => setDialog({ open: true, mode: "games" })}>
                    <FolderOpen size={16} aria-hidden="true" /> {p.myGames}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </main>

      <AccountDialog
        open={dialog.open}
        mode={dialog.mode}
        onMode={(mode) => setDialog((d) => ({ ...d, mode }))}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
        user={user}
        onUser={(u) => {
          adopt(u);
          if (u) setDialog((d) => ({ ...d, open: false }));
        }}
        onOpenGame={(id) => router.push(`/analysis?game=${id}`)}
        gamesVersion={gamesVersion}
        level={settings.level}
        lang={settings.lang}
        t={t}
      />
    </>
  );
}
