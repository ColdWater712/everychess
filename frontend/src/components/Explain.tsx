"use client";

import { LoaderCircle, MessageSquareText, Server, ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { ApiError, api, type MoveExplanation } from "@/lib/api";
import type { Level } from "@/lib/accounts";
import type { CoachId } from "@/lib/coaches";
import type { Dict, Lang } from "@/lib/i18n";

type Props = {
  /** Server analysis this move belongs to; without it only the server-analysis prompt shows. */
  analysisId: string | null;
  ply: number;
  lang: Lang;
  level: Level;
  coach: CoachId;
  cached: MoveExplanation | undefined;
  onResult: (e: MoveExplanation) => void;
  onServerRun: () => void;
  serverBusy: boolean;
  t: Dict;
};

export function Explain({ analysisId, ply, lang, level, coach, cached, onResult, onServerRun, serverBusy, t }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vote, setVote] = useState<Record<string, 1 | -1>>({});
  const x = t.explain;

  if (!analysisId) {
    return (
      <div className="explain explain-cta">
        <p className="verdict-note">{x.needsServer}</p>
        <button type="button" className="btn btn-quiet btn-sm" onClick={onServerRun} disabled={serverBusy}>
          <Server size={14} aria-hidden="true" /> {x.serverCta}
        </button>
      </div>
    );
  }

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      onResult(await api.explain({ analysis_id: analysisId!, ply, lang, level, coach }));
    } catch (e) {
      setError(t.account.errors[e instanceof ApiError ? e.code : "error"] ?? t.account.errors.error);
    } finally {
      setBusy(false);
    }
  }

  async function rate(value: 1 | -1) {
    if (!cached) return;
    setVote((v) => ({ ...v, [cached.key]: value }));
    try {
      await api.feedback(cached.key, value);
    } catch {}
  }

  if (!cached) {
    return (
      <div className="explain">
        <button type="button" className="btn btn-quiet btn-sm" onClick={ask} disabled={busy}>
          {busy ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : <MessageSquareText size={14} aria-hidden="true" />}
          {busy ? x.asking : x.ask}
        </button>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  const voted = vote[cached.key];
  return (
    <div className="explain" aria-live="polite">
      <p className="explain-summary">{cached.summary}</p>
      {cached.explanation && <p className="explain-body">{cached.explanation}</p>}
      <p className="explain-lesson">
        <span className="explain-lesson-label">{x.lesson}</span> {cached.lesson}
      </p>
      <div className="explain-foot">
        <p className="verdict-note">{cached.source === "ai" ? x.byAi : x.byTemplate}</p>
        <div className="explain-votes" role="group" aria-label={x.helpful}>
          <button type="button" className="icon-btn icon-btn-sm" aria-label={x.helpful} aria-pressed={voted === 1} onClick={() => rate(1)}>
            <ThumbsUp size={15} aria-hidden="true" />
          </button>
          <button type="button" className="icon-btn icon-btn-sm" aria-label={x.wrong} aria-pressed={voted === -1} onClick={() => rate(-1)}>
            <ThumbsDown size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      {voted && (
        <p className="verdict-note" role="status">
          {x.thanks}
        </p>
      )}
    </div>
  );
}
