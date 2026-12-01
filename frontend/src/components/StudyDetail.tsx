"use client";

import { Chess } from "chess.js";
import {
  ArrowLeft,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FlipVertical2,
  Globe,
  LoaderCircle,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Board } from "./Board";
import { Topbar } from "./Topbar";
import { api, ApiError, type StudyChapter, type StudyDetail as StudyDetailData } from "@/lib/api";
import { DICTS } from "@/lib/i18n";
import { useSharedSettings } from "@/lib/settings";

const TAGS = ["opening", "endgame", "tactics", "game", "general"] as const;

type ParsedLine = {
  fens: string[];
  sans: string[];
  lastMoves: (string | null)[];
  valid: boolean;
};

function parsePgnLine(pgn: string): ParsedLine {
  const start = new Chess();
  const fens = [start.fen()];
  const sans: string[] = [];
  const lastMoves: (string | null)[] = [null];
  const trimmed = pgn.trim();
  if (!trimmed) return { fens, sans, lastMoves, valid: true };
  const loader = new Chess();
  try {
    loader.loadPgn(trimmed);
  } catch {
    return { fens, sans, lastMoves, valid: false };
  }
  const history = loader.history({ verbose: true });
  const replay = new Chess();
  // Preserve custom starting FEN if present in headers
  const hdrs = loader.getHeaders();
  if (hdrs.FEN) {
    try {
      replay.load(hdrs.FEN);
      fens[0] = replay.fen();
    } catch {}
  }
  for (const m of history) {
    try {
      const mv = replay.move(m.san);
      sans.push(mv.san);
      fens.push(replay.fen());
      lastMoves.push(mv.from + mv.to);
    } catch {
      break;
    }
  }
  return { fens, sans, lastMoves, valid: true };
}

function buildPgn(sans: string[]): string {
  const parts: string[] = [];
  for (let i = 0; i < sans.length; i++) {
    if (i % 2 === 0) parts.push(`${i / 2 + 1}. ${sans[i]}`);
    else parts.push(sans[i]);
  }
  return parts.join(" ");
}

export function StudyDetail() {
  const params = useParams<{ id: string }>();
  const studyId = params?.id ?? "";
  const router = useRouter();
  const [settings, update] = useSharedSettings();
  const t = DICTS[settings.lang];
  const s = t.study;

  const [study, setStudy] = useState<StudyDetailData | null | "not-found">(null);
  const [chapterId, setChapterId] = useState<string>("");
  const [ply, setPly] = useState(0);
  const [orientation, setOrientation] = useState<"white" | "black">("white");

  // Draft state for current chapter (used for both live board recording and owner edits)
  const [draftTitle, setDraftTitle] = useState("");
  const [draftPgn, setDraftPgn] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [savingChapter, setSavingChapter] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [chapterError, setChapterError] = useState<string | null>(null);

  // Study settings editor (owner only)
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDesc, setMetaDesc] = useState("");
  const [metaVis, setMetaVis] = useState<"public" | "private">("public");
  const [metaTag, setMetaTag] = useState("general");
  const [savingMeta, setSavingMeta] = useState(false);

  useEffect(() => {
    if (!studyId) return;
    let live = true;
    api
      .study(studyId)
      .then((data) => {
        if (!live) return;
        setStudy(data);
        setMetaTitle(data.title);
        setMetaDesc(data.description);
        setMetaVis(data.visibility);
        setMetaTag(data.tag);
        if (data.chapters.length) {
          const first = data.chapters[0];
          setChapterId(first.id);
          loadChapterIntoDraft(first);
        }
      })
      .catch(() => {
        if (live) setStudy("not-found");
      });
    return () => {
      live = false;
    };
  }, [studyId]);

  function loadChapterIntoDraft(ch: StudyChapter) {
    setDraftTitle(ch.title);
    setDraftPgn(ch.pgn);
    setDraftNotes(ch.notes);
    setOrientation(ch.orientation);
    const parsed = parsePgnLine(ch.pgn);
    setPly(parsed.sans.length);
    setSavedFlag(false);
    setChapterError(null);
  }

  const activeChapter = useMemo(() => {
    if (!study || study === "not-found") return null;
    return study.chapters.find((c) => c.id === chapterId) ?? study.chapters[0] ?? null;
  }, [study, chapterId]);

  const parsed = useMemo(() => parsePgnLine(draftPgn), [draftPgn]);
  const safePly = Math.max(0, Math.min(ply, parsed.fens.length - 1));
  const currentFen = parsed.fens[safePly];
  const currentLastMove = parsed.lastMoves[safePly];

  // Keyboard navigation when not focused in a form field
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setPly((p) => Math.max(0, p - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setPly((p) => Math.min(parsed.fens.length - 1, p + 1));
      } else if (e.key === "Home") {
        e.preventDefault();
        setPly(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setPly(parsed.fens.length - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [parsed.fens.length]);

  function onBoardMove(m: { from: string; to: string; promotion?: string }) {
    const c = new Chess(currentFen);
    try {
      const mv = c.move({ from: m.from, to: m.to, promotion: m.promotion || "q" });
      if (!mv) return;
      const nextSans = [...parsed.sans.slice(0, safePly), mv.san];
      setDraftPgn(buildPgn(nextSans));
      setPly(nextSans.length);
      setSavedFlag(false);
    } catch {}
  }

  function undoMove() {
    if (safePly === 0) return;
    const nextSans = parsed.sans.slice(0, safePly - 1);
    setDraftPgn(buildPgn(nextSans));
    setPly(nextSans.length);
    setSavedFlag(false);
  }

  function resetMoves() {
    setDraftPgn("");
    setPly(0);
    setSavedFlag(false);
  }

  function openInAnalysis() {
    try {
      if (draftPgn.trim()) localStorage.setItem("ec:pgn", draftPgn.trim());
      else localStorage.removeItem("ec:pgn");
    } catch {}
    router.push("/analysis");
  }

  async function saveChapter() {
    if (!study || study === "not-found" || !activeChapter) return;
    setSavingChapter(true);
    setChapterError(null);
    try {
      const updated = await api.updateChapter(study.id, activeChapter.id, {
        title: draftTitle.trim() || activeChapter.title,
        pgn: draftPgn.trim(),
        notes: draftNotes,
        orientation,
      });
      setStudy((prev) =>
        prev && prev !== "not-found"
          ? { ...prev, chapters: prev.chapters.map((c) => (c.id === updated.id ? updated : c)) }
          : prev,
      );
      setSavedFlag(true);
    } catch (err) {
      setChapterError(err instanceof ApiError ? (t.account.errors[err.code] ?? err.code) : t.account.errors.network);
    } finally {
      setSavingChapter(false);
    }
  }

  async function addChapter() {
    if (!study || study === "not-found") return;
    const num = study.chapters.length + 1;
    try {
      const created = await api.createChapter(study.id, {
        title: `Chapter ${num}`,
        pgn: "",
        notes: "",
        orientation: "white",
      });
      setStudy((prev) => (prev && prev !== "not-found" ? { ...prev, chapters: [...prev.chapters, created], chapters_count: prev.chapters.length + 1 } : prev));
      setChapterId(created.id);
      loadChapterIntoDraft(created);
    } catch {}
  }

  async function removeChapter(ch: StudyChapter) {
    if (!study || study === "not-found" || study.chapters.length <= 1) return;
    if (!window.confirm(s.deleteChapterConfirm)) return;
    try {
      await api.deleteChapter(study.id, ch.id);
      const remaining = study.chapters.filter((c) => c.id !== ch.id);
      setStudy({ ...study, chapters: remaining, chapters_count: remaining.length });
      if (ch.id === activeChapter?.id && remaining.length) {
        setChapterId(remaining[0].id);
        loadChapterIntoDraft(remaining[0]);
      }
    } catch {}
  }

  async function saveMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!study || study === "not-found") return;
    setSavingMeta(true);
    try {
      const updated = await api.updateStudy(study.id, {
        title: metaTitle.trim() || study.title,
        description: metaDesc.trim(),
        visibility: metaVis,
        tag: metaTag,
      });
      setStudy(updated);
      setEditingMeta(false);
    } finally {
      setSavingMeta(false);
    }
  }

  async function removeStudy() {
    if (!study || study === "not-found") return;
    if (!window.confirm(s.deleteStudyConfirm)) return;
    await api.deleteStudy(study.id);
    router.push("/study");
  }

  return (
    <>
      <Topbar t={t} current="study" lang={settings.lang} onLang={(l) => update({ lang: l })} skipTo="#study-detail" skipLabel={t.skip} />
      <main className="page page-wide" id="study-detail" tabIndex={-1}>
        <div className="study-crumb">
          <Link className="btn btn-quiet btn-sm" href="/study">
            <ArrowLeft size={14} aria-hidden="true" /> {s.back}
          </Link>
        </div>

        {study === null ? (
          <div className="study-loading">
            <LoaderCircle className="spin" size={22} aria-hidden="true" />
          </div>
        ) : study === "not-found" ? (
          <section className="panel study-empty">
            <p className="verdict-note">{s.notFound}</p>
            <Link className="btn btn-quiet" href="/study">
              {s.back}
            </Link>
          </section>
        ) : (
          <div className="study-layout">
            <div className="study-board-col">
              <Board
                fen={currentFen}
                orientation={orientation}
                lastMove={currentLastMove}
                arrows={[]}
                onMove={onBoardMove}
                t={t}
              />

              <div className="study-board-bar">
                <div className="study-nav-btns">
                  <button type="button" className="icon-btn" onClick={() => setPly(0)} disabled={safePly === 0} aria-label="First">
                    <ChevronFirst size={17} aria-hidden="true" />
                  </button>
                  <button type="button" className="icon-btn" onClick={() => setPly((p) => Math.max(0, p - 1))} disabled={safePly === 0} aria-label="Previous">
                    <ChevronLeft size={17} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setPly((p) => Math.min(parsed.fens.length - 1, p + 1))}
                    disabled={safePly >= parsed.fens.length - 1}
                    aria-label="Next"
                  >
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setPly(parsed.fens.length - 1)}
                    disabled={safePly >= parsed.fens.length - 1}
                    aria-label="Last"
                  >
                    <ChevronLast size={17} aria-hidden="true" />
                  </button>
                </div>

                <div className="study-board-actions">
                  {study.is_owner && (
                    <>
                      <button type="button" className="btn btn-quiet btn-sm" onClick={undoMove} disabled={safePly === 0} title={s.undoMove}>
                        <Undo2 size={14} aria-hidden="true" />
                      </button>
                      <button type="button" className="btn btn-quiet btn-sm" onClick={resetMoves} disabled={!parsed.sans.length} title={s.resetMoves}>
                        <RotateCcw size={14} aria-hidden="true" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() => setOrientation((o) => (o === "white" ? "black" : "white"))}
                  >
                    <FlipVertical2 size={14} aria-hidden="true" /> {s.flip}
                  </button>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={openInAnalysis}>
                    <ExternalLink size={14} aria-hidden="true" /> {s.openInAnalysis}
                  </button>
                </div>
              </div>

              {parsed.sans.length > 0 && (
                <div className="panel study-moves" aria-label={s.chapterPgn}>
                  <div className="study-moves-list mono">
                    {parsed.sans.map((san, idx) => {
                      const movePly = idx + 1;
                      return (
                        <span key={`${idx}-${san}`} className="study-move-pair">
                          {idx % 2 === 0 && <span className="study-move-num">{idx / 2 + 1}.</span>}
                          <button
                            type="button"
                            className="study-move-btn"
                            data-active={safePly === movePly || undefined}
                            onClick={() => setPly(movePly)}
                          >
                            {san}
                          </button>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <aside className="study-side-col">
              <section className="panel">
                <div className="study-detail-head">
                  <div className="study-card-badges">
                    <span className="study-badge" data-vis={study.visibility}>
                      {study.visibility === "private" ? <Lock size={12} aria-hidden="true" /> : <Globe size={12} aria-hidden="true" />}
                      {study.visibility === "private" ? s.privateLabel : s.publicLabel}
                    </span>
                    <span className="eco-chip">{s.tags[study.tag] ?? study.tag}</span>
                  </div>
                  {study.is_owner && (
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditingMeta((v) => !v)}>
                      <Settings2 size={14} aria-hidden="true" /> {s.editStudy}
                    </button>
                  )}
                </div>

                {!editingMeta ? (
                  <>
                    <h1 className="study-detail-title">{study.title}</h1>
                    {study.description && <p className="verdict-note">{study.description}</p>}
                    <p className="study-card-meta">
                      <span>{s.by(study.author_name)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="mono">{s.chapters(study.chapters.length)}</span>
                    </p>
                  </>
                ) : (
                  <form className="study-meta-form" onSubmit={saveMeta}>
                    <label className="field">
                      <span>{s.formTitle}</span>
                      <input type="text" required value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>{s.formDesc}</span>
                      <textarea rows={2} value={metaDesc} onChange={(e) => setMetaDesc(e.target.value)} />
                    </label>
                    <div className="study-form-row">
                      <label className="field">
                        <span>{s.formTag}</span>
                        <select className="study-select" value={metaTag} onChange={(e) => setMetaTag(e.target.value)}>
                          {TAGS.map((tg) => (
                            <option key={tg} value={tg}>
                              {s.tags[tg]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="study-vis-group">
                        <label className="study-vis-opt" data-active={metaVis === "public" || undefined}>
                          <input type="radio" name="edit-vis" checked={metaVis === "public"} onChange={() => setMetaVis("public")} />
                          <Globe size={14} aria-hidden="true" />
                          <span>{s.publicLabel}</span>
                        </label>
                        <label className="study-vis-opt" data-active={metaVis === "private" || undefined}>
                          <input type="radio" name="edit-vis" checked={metaVis === "private"} onChange={() => setMetaVis("private")} />
                          <Lock size={14} aria-hidden="true" />
                          <span>{s.privateLabel}</span>
                        </label>
                      </div>
                    </div>
                    <div className="study-meta-actions">
                      <button type="submit" className="btn btn-primary btn-sm" disabled={savingMeta}>
                        {savingMeta ? s.saving : s.saveStudy}
                      </button>
                      <button type="button" className="btn btn-quiet btn-sm" data-danger="" onClick={removeStudy}>
                        <Trash2 size={14} aria-hidden="true" /> {s.deleteStudy}
                      </button>
                    </div>
                  </form>
                )}
              </section>

              <section className="panel">
                <div className="row-head">
                  <h2 className="panel-label">{s.chapters(study.chapters.length)}</h2>
                  {study.is_owner && (
                    <button type="button" className="btn btn-quiet btn-sm" onClick={addChapter}>
                      <Plus size={14} aria-hidden="true" /> {s.addChapter}
                    </button>
                  )}
                </div>
                <ol className="study-chapter-list">
                  {study.chapters.map((ch, idx) => {
                    const isActive = ch.id === activeChapter?.id;
                    return (
                      <li key={ch.id} className="study-chapter-row" data-active={isActive || undefined}>
                        <button
                          type="button"
                          className="study-chapter-btn"
                          onClick={() => {
                            setChapterId(ch.id);
                            loadChapterIntoDraft(ch);
                          }}
                        >
                          <span className="study-chapter-num mono">{idx + 1}</span>
                          <span className="study-chapter-name">{ch.title}</span>
                        </button>
                        {study.is_owner && study.chapters.length > 1 && (
                          <button
                            type="button"
                            className="icon-btn study-chapter-del"
                            onClick={() => removeChapter(ch)}
                            aria-label={s.deleteChapter}
                            title={s.deleteChapter}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>

              {activeChapter && (
                <section className="panel">
                  <h2 className="panel-label">{s.chapterNotes}</h2>
                  {study.is_owner ? (
                    <div className="study-editor">
                      <p className="verdict-note">{s.playToRecord}</p>
                      <label className="field">
                        <span>{s.chapterTitle}</span>
                        <input
                          type="text"
                          value={draftTitle}
                          onChange={(e) => {
                            setDraftTitle(e.target.value);
                            setSavedFlag(false);
                          }}
                        />
                      </label>
                      <label className="field">
                        <span>{s.chapterNotes}</span>
                        <textarea
                          rows={5}
                          value={draftNotes}
                          onChange={(e) => {
                            setDraftNotes(e.target.value);
                            setSavedFlag(false);
                          }}
                          placeholder={s.formNotesPh}
                        />
                      </label>
                      <label className="field">
                        <span>{s.chapterPgn}</span>
                        <textarea
                          rows={3}
                          className="mono"
                          value={draftPgn}
                          onChange={(e) => {
                            setDraftPgn(e.target.value);
                            setSavedFlag(false);
                          }}
                          placeholder={s.formPgnPh}
                        />
                      </label>
                      {chapterError && <p className="field-error">{chapterError}</p>}
                      <div className="study-editor-foot">
                        <button type="button" className="btn btn-primary" onClick={saveChapter} disabled={savingChapter}>
                          <Save size={15} aria-hidden="true" /> {savingChapter ? s.saving : s.editChapter}
                        </button>
                        {savedFlag && <span className="verdict-note">{s.saved}</span>}
                      </div>
                    </div>
                  ) : (
                    <div className="study-notes-view">
                      <h3 className="study-notes-title">{activeChapter.title}</h3>
                      {activeChapter.notes ? (
                        <p className="study-notes-text">{activeChapter.notes}</p>
                      ) : (
                        <p className="verdict-note">{s.noNotes}</p>
                      )}
                    </div>
                  )}
                </section>
              )}
            </aside>
          </div>
        )}
      </main>
    </>
  );
}
