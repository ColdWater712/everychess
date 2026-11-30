"use client";

import { Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { CoachPicker } from "./CoachPicker";
import { MiniBoard } from "./MiniBoard";
import { Topbar } from "./Topbar";
import { api } from "@/lib/api";
import type { Level } from "@/lib/accounts";
import { DICTS } from "@/lib/i18n";
import { usePrefs, type Prefs } from "@/lib/prefs";
import { useSharedSettings } from "@/lib/settings";
import { playSound } from "@/lib/sound";
import { setUser, useUser } from "@/lib/user";

const THEMES: Prefs["boardTheme"][] = ["wood", "green", "blue", "slate", "marble"];
const SAMPLE = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check pref-row">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Settings() {
  const [settings, update] = useSharedSettings();
  const [prefs, setPrefs] = usePrefs();
  const t = DICTS[settings.lang];
  const s = t.settings;
  const { user } = useUser();
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(null), 1500);
    return () => clearTimeout(id);
  }, [note]);

  function prefs_(patch: Partial<Prefs>) {
    setPrefs(patch);
    setNote(s.saved);
  }

  async function level(l: Level) {
    update({ level: l });
    setNote(s.saved);
    if (user) {
      try {
        setUser(await api.updateMe({ level: l }));
      } catch {}
    }
  }

  return (
    <>
      <Topbar t={t} current="settings" lang={settings.lang} onLang={(l) => update({ lang: l })} skipTo="#settings" skipLabel={t.skip} />
      <main className="page page-narrow" id="settings" tabIndex={-1}>
        <header className="page-head">
          <h1 className="families-title">{s.title}</h1>
          <p className="verdict-note">{s.intro}</p>
          <p className="verdict-note settings-note" role="status">
            {note}
          </p>
        </header>

        <section className="panel" aria-labelledby="set-board">
          <h2 id="set-board" className="panel-title">
            {s.board}
          </h2>
          <div className="settings-board">
            <div className="settings-preview">
              <MiniBoard fen={SAMPLE} glyph={prefs.pieces === "glyph"} />
            </div>
            <div className="settings-board-options">
              <fieldset className="field-group">
                <legend className="panel-label">{s.boardTheme}</legend>
                <div className="theme-swatches">
                  {THEMES.map((th) => (
                    <label key={th} className="theme-swatch" data-swatch={th}>
                      <input type="radio" name="board-theme" checked={prefs.boardTheme === th} onChange={() => prefs_({ boardTheme: th })} />
                      <span className="swatch-squares" aria-hidden="true" />
                      <span>{s.themes[th]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="field-group">
                <legend className="panel-label">{s.pieces}</legend>
                <div className="segmented">
                  {(["classic", "glyph"] as const).map((p) => (
                    <label key={p}>
                      <input type="radio" name="pieces" checked={prefs.pieces === p} onChange={() => prefs_({ pieces: p })} />
                      <span>{s.pieceSets[p]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <Toggle label={s.coords} checked={prefs.coords} onChange={(v) => prefs_({ coords: v })} />
              <Toggle label={s.lastMove} checked={prefs.lastMove} onChange={(v) => prefs_({ lastMove: v })} />
              <Toggle label={s.legalDots} checked={prefs.legalDots} onChange={(v) => prefs_({ legalDots: v })} />
              <Toggle label={s.engineArrows} checked={prefs.engineArrows} onChange={(v) => prefs_({ engineArrows: v })} />
            </div>
          </div>
        </section>

        <section className="panel" aria-labelledby="set-play">
          <h2 id="set-play" className="panel-title">
            {s.play}
          </h2>
          <Toggle label={s.premove} checked={prefs.premove} onChange={(v) => prefs_({ premove: v })} />
          <Toggle label={s.autoQueen} checked={prefs.autoQueen} onChange={(v) => prefs_({ autoQueen: v })} />
          <fieldset className="field-group">
            <legend className="panel-label">{s.endAnimation}</legend>
            <div className="segmented segmented-wrap">
              {(["always", "system", "off"] as const).map((v) => (
                <label key={v}>
                  <input type="radio" name="end-animation" checked={prefs.endAnimation === v} onChange={() => prefs_({ endAnimation: v })} />
                  <span>{s.endAnimations[v]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </section>

        <section className="panel" aria-labelledby="set-sound">
          <h2 id="set-sound" className="panel-title">
            {s.sound}
          </h2>
          <Toggle label={s.soundOn} checked={prefs.sound} onChange={(v) => prefs_({ sound: v })} />
          <label className="field-group volume">
            <span className="panel-label">{s.volume}</span>
            <input type="range" min={0} max={1} step={0.05} value={prefs.volume} disabled={!prefs.sound} onChange={(e) => setPrefs({ volume: Number(e.target.value) })} onPointerUp={() => playSound("move")} />
          </label>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => playSound("check")} disabled={!prefs.sound}>
            <Volume2 size={14} aria-hidden="true" /> {s.test}
          </button>
        </section>

        <section className="panel" aria-labelledby="set-coach">
          <h2 id="set-coach" className="panel-title">
            {s.coach}
          </h2>
          <p className="verdict-note">{s.coachIntro}</p>
          <CoachPicker value={prefs.coach} onChange={(id) => prefs_({ coach: id })} lang={settings.lang} />
        </section>

        <section className="panel" aria-labelledby="set-level">
          <h2 id="set-level" className="panel-title">
            {s.level}
          </h2>
          <div className="level-cards" role="radiogroup" aria-labelledby="set-level">
            {(["beginner", "advanced", "master"] as const).map((l) => (
              <label key={l} className="level-card">
                <input type="radio" name="level" checked={settings.level === l} onChange={() => level(l)} />
                <span className="level-card-name">{t.levels[l]}</span>
                <span className="verdict-note">{t.levelHint[l]}</span>
              </label>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
