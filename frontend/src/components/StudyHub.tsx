"use client";

import { BookMarked, Globe, LoaderCircle, Lock, LogIn, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MiniBoard } from "./MiniBoard";
import { Topbar } from "./Topbar";
import { api, ApiError, type StudySummary } from "@/lib/api";
import { DICTS } from "@/lib/i18n";
import { useSharedSettings } from "@/lib/settings";
import { useUser } from "@/lib/user";

const TAGS = ["opening", "endgame", "tactics", "game", "general"] as const;

export function StudyHub() {
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const s = t.study;
  const { status, user } = useUser();
  const router = useRouter();

  const [scope, setScope] = useState<"public" | "mine">("public");
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string>("");
  const [list, setList] = useState<StudySummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [newTag, setNewTag] = useState<string>("opening");
  const [chapterTitle, setChapterTitle] = useState("");
  const [pgn, setPgn] = useState("");
  const [notes, setNotes] = useState("");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (scope === "mine" && (status !== "ready" || !user)) return;
    let live = true;
    const timer = setTimeout(() => {
      setList(null);
      setError(null);
      api
        .studies({ scope, q: query.trim() || undefined, tag: tag || undefined, limit: 40 })
        .then((rows) => {
          if (live) setList(rows);
        })
        .catch((err) => {
          if (!live) return;
          setError(err instanceof ApiError ? (t.account.errors[err.code] ?? err.code) : t.account.errors.network);
          setList([]);
        });
    }, query ? 220 : 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [scope, query, tag, status, user, t.account.errors]);

  function openCreate() {
    setFormError(null);
    dialogRef.current?.showModal();
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    setFormError(null);
    try {
      const created = await api.createStudy({
        title: title.trim(),
        description: description.trim(),
        visibility,
        tag: newTag,
        initial_chapter_title: chapterTitle.trim() || undefined,
        initial_pgn: pgn.trim(),
        initial_notes: notes.trim(),
      });
      dialogRef.current?.close();
      router.push(`/study/${created.id}`);
    } catch (err) {
      setFormError(err instanceof ApiError ? (t.account.errors[err.code] ?? err.code) : t.account.errors.network);
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <Topbar t={t} current="study" lang={settings.lang} onLang={(l) => update({ lang: l })} skipTo="#study-main" skipLabel={t.skip} />
      <main className="page page-wide" id="study-main" tabIndex={-1}>
        <div className="study-head">
          <div>
            <h1 className="families-title">{s.title}</h1>
            <p className="verdict-note">{s.intro}</p>
          </div>
          {user ? (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={16} aria-hidden="true" /> {s.newStudy}
            </button>
          ) : (
            <Link className="btn btn-primary" href="/login?next=/study">
              <LogIn size={16} aria-hidden="true" /> {s.newStudy}
            </Link>
          )}
        </div>

        <div className="study-toolbar">
          <div className="study-tabs" role="tablist" aria-label={s.title}>
            <button
              type="button"
              role="tab"
              aria-selected={scope === "public"}
              className="study-tab"
              onClick={() => setScope("public")}
            >
              <Globe size={15} aria-hidden="true" /> {s.tabPublic}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === "mine"}
              className="study-tab"
              onClick={() => setScope("mine")}
            >
              <BookMarked size={15} aria-hidden="true" /> {s.tabMine}
            </button>
          </div>

          <div className="study-search-wrap">
            <Search size={15} className="topbar-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="study-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={s.searchPlaceholder}
              aria-label={s.searchPlaceholder}
            />
          </div>
        </div>

        <div className="study-tags" role="group" aria-label={s.formTag}>
          <button type="button" className="study-tag-btn" data-active={tag === "" || undefined} onClick={() => setTag("")}>
            {s.allTags}
          </button>
          {TAGS.map((tg) => (
            <button key={tg} type="button" className="study-tag-btn" data-active={tag === tg || undefined} onClick={() => setTag(tg)}>
              {s.tags[tg]}
            </button>
          ))}
        </div>

        {scope === "mine" && status === "ready" && !user ? (
          <section className="panel study-empty">
            <p className="verdict-note">{s.signInPrompt}</p>
            <Link className="btn btn-primary" href="/login?next=/study">
              <LogIn size={16} aria-hidden="true" /> {t.account.signIn}
            </Link>
          </section>
        ) : list === null ? (
          <div className="study-loading">
            <LoaderCircle className="spin" size={20} aria-hidden="true" />
          </div>
        ) : error ? (
          <section className="panel study-empty">
            <p className="verdict-note">{error}</p>
          </section>
        ) : !list.length ? (
          <section className="panel study-empty">
            <p className="verdict-note">{scope === "public" ? s.emptyPublic : s.emptyMine}</p>
            {user && (
              <button type="button" className="btn btn-primary" onClick={openCreate}>
                <Plus size={16} aria-hidden="true" /> {s.newStudy}
              </button>
            )}
          </section>
        ) : (
          <ul className="study-grid">
            {list.map((item) => (
              <li key={item.id}>
                <Link className="study-card" href={`/study/${item.id}`}>
                  <MiniBoard fen={item.preview_fen} />
                  <div className="study-card-body">
                    <div className="study-card-badges">
                      <span className="study-badge" data-vis={item.visibility}>
                        {item.visibility === "private" ? <Lock size={12} aria-hidden="true" /> : <Globe size={12} aria-hidden="true" />}
                        {item.visibility === "private" ? s.privateLabel : s.publicLabel}
                      </span>
                      <span className="eco-chip">{s.tags[item.tag] ?? item.tag}</span>
                    </div>
                    <h2 className="study-card-title">{item.title}</h2>
                    {item.description && <p className="study-card-desc">{item.description}</p>}
                    <p className="study-card-meta">
                      <span>{s.by(item.author_name)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="mono">{s.chapters(item.chapters_count)}</span>
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>

      <dialog
        ref={dialogRef}
        className="dialog study-dialog"
        aria-labelledby="create-study-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialogRef.current?.close();
        }}
      >
        <form className="dialog-body" onSubmit={handleCreate}>
          <div className="dialog-head">
            <h2 id="create-study-title">{s.newStudy}</h2>
            <button type="button" className="icon-btn" onClick={() => dialogRef.current?.close()} aria-label={s.cancel}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <label className="field">
            <span>{s.formTitle}</span>
            <input
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={s.formTitlePh}
            />
          </label>

          <label className="field">
            <span>{s.formDesc}</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={s.formDescPh}
            />
          </label>

          <div className="study-form-row">
            <label className="field">
              <span>{s.formTag}</span>
              <select className="study-select" value={newTag} onChange={(e) => setNewTag(e.target.value)}>
                {TAGS.map((tg) => (
                  <option key={tg} value={tg}>
                    {s.tags[tg]}
                  </option>
                ))}
              </select>
            </label>

            <fieldset className="field-group">
              <legend className="panel-label">{s.formVisibility}</legend>
              <div className="study-vis-group">
                <label className="study-vis-opt" data-active={visibility === "public" || undefined}>
                  <input type="radio" name="vis" value="public" checked={visibility === "public"} onChange={() => setVisibility("public")} />
                  <Globe size={14} aria-hidden="true" />
                  <span>{s.publicLabel}</span>
                </label>
                <label className="study-vis-opt" data-active={visibility === "private" || undefined}>
                  <input type="radio" name="vis" value="private" checked={visibility === "private"} onChange={() => setVisibility("private")} />
                  <Lock size={14} aria-hidden="true" />
                  <span>{s.privateLabel}</span>
                </label>
              </div>
              <span className="verdict-note">{visibility === "public" ? s.publicHint : s.privateHint}</span>
            </fieldset>
          </div>

          <label className="field">
            <span>{s.formFirstChapter}</span>
            <input
              type="text"
              maxLength={160}
              value={chapterTitle}
              onChange={(e) => setChapterTitle(e.target.value)}
              placeholder={s.formFirstChapterPh}
            />
          </label>

          <label className="field">
            <span>{s.formPgn}</span>
            <textarea
              rows={2}
              value={pgn}
              onChange={(e) => setPgn(e.target.value)}
              placeholder={s.formPgnPh}
              className="mono"
            />
          </label>

          <label className="field">
            <span>{s.formNotes}</span>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={s.formNotesPh}
            />
          </label>

          {formError && <p className="field-error">{formError}</p>}

          <div className="dialog-actions">
            <button type="button" className="btn btn-quiet" onClick={() => dialogRef.current?.close()}>
              {s.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={creating || !title.trim()}>
              {creating ? s.creating : s.create}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
