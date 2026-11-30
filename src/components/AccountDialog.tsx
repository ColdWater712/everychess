"use client";

import { Eye, EyeOff, Link2, LoaderCircle, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiError, api, type SavedGame, type User } from "@/lib/api";
import { fetchAccount, type Level, type Site } from "@/lib/accounts";
import type { Dict, Lang } from "@/lib/i18n";
import { lightDismiss, useDialog } from "@/lib/useDialog";

export async function syncLinkedAccounts(
  lichessUsername: string | null | undefined,
  chesscomUsername: string | null | undefined,
  maxPerSite = 10,
): Promise<number> {
  const targets: { site: Site; username: string }[] = [];
  if (lichessUsername?.trim()) targets.push({ site: "lichess", username: lichessUsername.trim() });
  if (chesscomUsername?.trim()) targets.push({ site: "chesscom", username: chesscomUsername.trim() });
  if (!targets.length) return 0;

  let existingTitles = new Set<string>();
  try {
    const saved = await api.games();
    existingTitles = new Set(saved.map((g) => g.title));
  } catch {}

  let imported = 0;
  for (const { site, username } of targets) {
    try {
      const info = await fetchAccount(site, username, maxPerSite);
      for (const g of info.games) {
        const title = `${g.white} vs ${g.black} (${g.result})`;
        if (existingTitles.has(title)) continue;
        try {
          await api.saveGame({ pgn: g.pgn, title, source: site });
          existingTitles.add(title);
          imported++;
        } catch {}
      }
    } catch {}
  }
  return imported;
}

export type AccountMode = "signin" | "signup" | "games";

type Props = {
  open: boolean;
  mode: AccountMode;
  onMode: (m: AccountMode) => void;
  onClose: () => void;
  user: User | null;
  onUser: (u: User | null) => void;
  onOpenGame: (id: string) => void;
  /** Bumps whenever a game is saved, so the list refreshes. */
  gamesVersion: number;
  level: Level;
  lang: Lang;
  t: Dict;
};

function errorText(t: Dict, e: unknown) {
  const code = e instanceof ApiError ? e.code : "error";
  return t.account.errors[code] ?? t.account.errors.error;
}

export function AuthForm({ mode, onUser, onMode, level, lang, t }: Pick<Props, "onUser" | "onMode" | "level" | "lang" | "t"> & { mode: "signin" | "signup" }) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const a = t.account;
  const signup = mode === "signup";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "");
    const password = String(f.get(signup ? "new-password" : "current-password") ?? "");
    const lichess = signup ? String(f.get("lichess") ?? "").trim() || null : null;
    const chesscom = signup ? String(f.get("chesscom") ?? "").trim() || null : null;
    const shouldImport = signup && f.get("import-games") === "on";
    setBusy(true);
    setError(null);
    try {
      const u = signup
        ? await api.register({
            email,
            password,
            display_name: String(f.get("name") ?? "").trim(),
            level,
            lang,
            lichess_username: lichess,
            chesscom_username: chesscom,
          })
        : await api.login({ email, password });
      if (shouldImport && (lichess || chesscom)) {
        await syncLinkedAccounts(lichess, chesscom, 10);
      }
      onUser(u);
      onMode("games");
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" method="post" onSubmit={submit} key={mode}>
      <p className="dialog-lead">{a.why}</p>
      {signup && (
        <div className="stack-tight">
          <label className="field-label" htmlFor="name">
            {a.name}
          </label>
          <input className="input" id="name" name="name" autoComplete="nickname" required maxLength={60} enterKeyHint="next" />
        </div>
      )}
      <div className="stack-tight">
        <label className="field-label" htmlFor="email">
          {a.email}
        </label>
        <input className="input" id="email" name="email" type="email" autoComplete="username" spellCheck={false} required enterKeyHint="next" autoFocus={!signup} />
      </div>
      <div className="stack-tight">
        <label className="field-label" htmlFor={signup ? "new-password" : "current-password"}>
          {a.password}
        </label>
        <div className="password">
          <input
            className="input"
            id={signup ? "new-password" : "current-password"}
            name={signup ? "new-password" : "current-password"}
            type={show ? "text" : "password"}
            autoComplete={signup ? "new-password" : "current-password"}
            minLength={signup ? 8 : undefined}
            required
            enterKeyHint="done"
            aria-describedby={signup ? "password-hint" : undefined}
          />
          <button type="button" className="password-toggle" aria-pressed={show} aria-label={a.showPassword} onClick={() => setShow(!show)}>
            {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </div>
        {signup && (
          <p id="password-hint" className="field-hint">
            {a.newPasswordHint}
          </p>
        )}
      </div>
      {signup && (
        <div className="auth-link-box">
          <p className="auth-link-title">
            <Link2 size={14} aria-hidden="true" /> {a.linkAccounts}
          </p>
          <p className="field-hint">{a.linkAccountsHint}</p>
          <div className="auth-link-grid">
            <div className="stack-tight">
              <label className="field-label" htmlFor="signup-lichess">
                {t.profile.lichess}
              </label>
              <input className="input" id="signup-lichess" name="lichess" maxLength={40} autoComplete="off" spellCheck={false} placeholder="lichess_user" />
            </div>
            <div className="stack-tight">
              <label className="field-label" htmlFor="signup-chesscom">
                {t.profile.chesscom}
              </label>
              <input className="input" id="signup-chesscom" name="chesscom" maxLength={40} autoComplete="off" spellCheck={false} placeholder="chesscom_user" />
            </div>
          </div>
          <label className="check">
            <input type="checkbox" name="import-games" defaultChecked />
            <span>{a.importOnSignup}</span>
          </label>
        </div>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
        {busy ? (
          <>
            <LoaderCircle className="spin" size={16} aria-hidden="true" /> {a.working}
          </>
        ) : signup ? (
          a.submitSignUp
        ) : (
          a.submitSignIn
        )}
      </button>
      <p className="dialog-switch">
        <button type="button" className="link-btn" onClick={() => onMode(signup ? "signin" : "signup")}>
          {signup ? a.signIn : a.signUp}
        </button>
      </p>
    </form>
  );
}

function Games({ user, onUser, onOpenGame, gamesVersion, t }: Pick<Props, "onUser" | "onOpenGame" | "gamesVersion" | "t"> & { user: User }) {
  const a = t.account;
  const [games, setGames] = useState<SavedGame[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .games()
      .then((g) => live && setGames(g))
      .catch((e) => live && setError(errorText(t, e)));
    return () => {
      live = false;
    };
  }, [gamesVersion, t]);

  const date = new Intl.DateTimeFormat(t.locale, { day: "numeric", month: "short", year: "numeric" });

  return (
    <div className="stack">
      <div className="account-row">
        <div className="account-id">
          <span className="account-name">{user.display_name}</span>
          <span className="account-email">{user.email}</span>
        </div>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={async () => {
            try {
              await api.logout();
            } catch {}
            onUser(null);
          }}
        >
          {a.signOut}
        </button>
      </div>

      <h2 className="dialog-subtitle">{a.myGames}</h2>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {games === null && !error && <LoaderCircle className="spin" size={18} aria-label={a.working} />}
      {games?.length === 0 && <p className="dialog-lead">{a.noGames}</p>}
      {games && games.length > 0 && (
        <ul className="games">
          {games.map((g) => (
            <li key={g.id} className="saved">
              <button type="button" className="game" onClick={() => onOpenGame(g.id)}>
                <span className="game-players">
                  <span className="saved-title">{g.title}</span>
                  {g.result && <span className="game-result">{g.result}</span>}
                </span>
                <span className="game-meta">
                  <span>{a.plies(g.ply_count)}</span>
                  <span>{date.format(new Date(g.updated_at))}</span>
                  {g.latest_analysis && <span data-status={g.latest_analysis.status}>{a.status[g.latest_analysis.status]}</span>}
                </span>
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`${a.deleteGame}: ${g.title}`}
                onClick={async () => {
                  try {
                    await api.deleteGame(g.id);
                    setGames((list) => list?.filter((x) => x.id !== g.id) ?? null);
                  } catch (e) {
                    setError(errorText(t, e));
                  }
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="danger-zone">
        {confirmDelete ? (
          <>
            <p className="field-error" id="delete-warning">
              {a.deleteConfirm}
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn btn-quiet" autoFocus onClick={() => setConfirmDelete(false)}>
                {a.cancel}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                aria-describedby="delete-warning"
                onClick={async () => {
                  try {
                    await api.deleteMe();
                    onUser(null);
                  } catch (e) {
                    setError(errorText(t, e));
                  }
                }}
              >
                {a.deleteYes}
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="link-btn link-danger" onClick={() => setConfirmDelete(true)}>
            {a.deleteAccount}
          </button>
        )}
      </div>
    </div>
  );
}

export function AccountDialog(props: Props) {
  const { open, mode, onClose, user, t } = props;
  const ref = useDialog(open);
  const a = t.account;
  const shown: AccountMode = user ? "games" : mode === "games" ? "signin" : mode;
  const title = shown === "games" ? a.title : shown === "signup" ? a.signUpTitle : a.signInTitle;

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="account-title" onClose={onClose} {...lightDismiss}>
      <header className="dialog-head">
        <h1 id="account-title" className="dialog-title">
          {title}
        </h1>
        <button type="button" className="icon-btn" aria-label={t.dialog.close} onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="dialog-body">
        {open && (shown === "games" && user ? <Games {...props} user={user} /> : <AuthForm {...props} mode={shown === "signup" ? "signup" : "signin"} />)}
      </div>
    </dialog>
  );
}
