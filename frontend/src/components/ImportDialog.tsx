"use client";

import { LoaderCircle, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AccountError, fetchAccount, levelForRating, type AccountInfo, type Level, type Site } from "@/lib/accounts";
import { loadInput, type GameTree } from "@/lib/tree";
import type { Dict } from "@/lib/i18n";

type Tab = "text" | Site;
const TABS: Tab[] = ["text", "lichess", "chesscom"];

type Props = {
  open: boolean;
  onClose: () => void;
  onLoad: (tree: GameTree) => void;
  level: Level;
  onLevel: (l: Level) => void;
  t: Dict;
};

export function ImportDialog({ open, onClose, onLoad, level, onLevel, t }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>("text");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState<Record<Site, string>>({ lichess: "", chesscom: "" });
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState<(AccountInfo & { site: Site }) | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("ec:usernames") ?? "{}");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring saved input after hydration
      setUsername((u) => ({ ...u, ...saved }));
    } catch {}
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Light dismiss where closedby is not supported yet
  useEffect(() => {
    const d = ref.current;
    if (!d || "closedBy" in HTMLDialogElement.prototype) return;
    const onClick = (e: MouseEvent) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      const inside = r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right;
      if (!inside) d.close();
    };
    d.addEventListener("click", onClick);
    return () => d.removeEventListener("click", onClick);
  }, []);

  function selectTab(next: Tab) {
    setTab(next);
    setError(null);
    if (account && account.site !== next) setAccount(null);
  }

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = TABS.indexOf(tab);
    let next: Tab | null = null;
    if (e.key === "ArrowRight") next = TABS[(i + 1) % TABS.length];
    if (e.key === "ArrowLeft") next = TABS[(i + TABS.length - 1) % TABS.length];
    if (e.key === "Home") next = TABS[0];
    if (e.key === "End") next = TABS[TABS.length - 1];
    if (!next) return;
    e.preventDefault();
    selectTab(next);
    e.currentTarget.querySelector<HTMLElement>(`#tab-${next}`)?.focus();
  }

  function loadText() {
    try {
      onLoad(loadInput(text));
      setText("");
      setError(null);
      onClose();
    } catch (e) {
      setError(t.dialog.errors[(e as Error).message] ?? t.dialog.errors["bad-pgn"]);
    }
  }

  async function fetchGames(site: Site) {
    const name = username[site].trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    setAccount(null);
    try {
      const info = await fetchAccount(site, name);
      setAccount({ ...info, site });
      localStorage.setItem("ec:usernames", JSON.stringify(username));
    } catch (e) {
      setError(t.dialog.errors[e instanceof AccountError ? e.code : "network"]);
    } finally {
      setBusy(false);
    }
  }

  function pick(pgn: string) {
    try {
      onLoad(loadInput(pgn));
      onClose();
    } catch {
      setError(t.dialog.errors["bad-pgn"]);
    }
  }

  const suggested = account ? levelForRating(account.rating) : null;
  const dateFmt = new Intl.DateTimeFormat(t.locale, { day: "numeric", month: "short", year: "numeric" });

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="import-title"
      onClose={onClose}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <header className="dialog-head">
        <h1 id="import-title" className="dialog-title">
          {t.dialog.title}
        </h1>
        <button type="button" className="icon-btn" aria-label={t.dialog.close} onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="tabs" role="tablist" aria-label={t.dialog.title} onKeyDown={onTabKey}>
        {TABS.map((id) => (
          <button
            key={id}
            id={`tab-${id}`}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => selectTab(id)}
          >
            {t.dialog.tabs[id]}
          </button>
        ))}
      </div>

      <div className="dialog-body" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "text" ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              loadText();
            }}
          >
            <label className="field-label" htmlFor="pgn-input">
              {t.dialog.textLabel}
            </label>
            <textarea
              id="pgn-input"
              className="textarea"
              rows={8}
              spellCheck={false}
              value={text}
              placeholder={t.dialog.textPlaceholder}
              aria-describedby={error ? "import-error" : undefined}
              onChange={(e) => setText(e.target.value)}
              autoFocus
            />
            {error && (
              <p id="import-error" className="field-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="submit" className="btn btn-primary">
                {t.dialog.load}
              </button>
            </div>
          </form>
        ) : (
          <div className="stack">
            <form
              className="fetch-row"
              onSubmit={(e) => {
                e.preventDefault();
                fetchGames(tab);
              }}
            >
              <div className="stack-tight grow">
                <label className="field-label" htmlFor={`user-${tab}`}>
                  {t.dialog.username}
                </label>
                <input
                  id={`user-${tab}`}
                  className="input"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={username[tab]}
                  aria-describedby={error ? "import-error" : undefined}
                  onChange={(e) => setUsername({ ...username, [tab]: e.target.value })}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={busy || !username[tab].trim()}>
                {busy ? (
                  <>
                    <LoaderCircle className="spin" size={16} aria-hidden="true" /> {t.dialog.fetching}
                  </>
                ) : (
                  t.dialog.fetch
                )}
              </button>
            </form>
            {error && (
              <p id="import-error" className="field-error" role="alert">
                {error}
              </p>
            )}

            {account && suggested && account.rating != null && suggested !== level && (
              <div className="level-suggest">
                <span>{t.dialog.useLevel(t.levels[suggested], account.rating)}</span>
                <button type="button" className="btn btn-quiet" onClick={() => onLevel(suggested)}>
                  {t.dialog.apply}
                </button>
              </div>
            )}

            {account && (
              <>
                <p className="field-label">{t.dialog.pick}</p>
                <ul className="games">
                  {account.games.map((g) => {
                    const me = account.username.toLowerCase();
                    const youWhite = g.white.toLowerCase() === me;
                    return (
                      <li key={g.id}>
                        <button type="button" className="game" onClick={() => pick(g.pgn)}>
                          <span className="game-players">
                            <span className="side-chip" data-side="w" aria-hidden="true" />
                            <span data-me={youWhite || undefined}>{g.white}</span>
                            {g.whiteRating && <span className="game-rating">{g.whiteRating}</span>}
                            <span className="game-vs">{t.dialog.vs}</span>
                            <span className="side-chip" data-side="b" aria-hidden="true" />
                            <span data-me={!youWhite || undefined}>{g.black}</span>
                            {g.blackRating && <span className="game-rating">{g.blackRating}</span>}
                          </span>
                          <span className="game-meta">
                            <span className="game-result">{g.result}</span>
                            <span>{g.speed}</span>
                            <span>{dateFmt.format(g.playedAt)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
