"use client";

import { readPrefs } from "./prefs";

/** Short board sounds synthesised with Web Audio: no audio files to load. */
type Kind = "move" | "capture" | "check" | "notify" | "end";

let ctx: AudioContext | null = null;

function tone(ac: AudioContext, at: number, freq: number, dur: number, gain: number, type: OscillatorType) {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(ac.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

export function playSound(kind: Kind) {
  const p = readPrefs();
  if (!p.sound || p.volume <= 0) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const t = ctx.currentTime;
    const v = 0.35 * p.volume;
    if (kind === "move") tone(ctx, t, 520, 0.07, v, "triangle");
    else if (kind === "capture") {
      tone(ctx, t, 330, 0.09, v, "square");
      tone(ctx, t + 0.03, 220, 0.08, v * 0.7, "triangle");
    } else if (kind === "check") {
      tone(ctx, t, 660, 0.09, v, "triangle");
      tone(ctx, t + 0.09, 880, 0.12, v, "triangle");
    } else if (kind === "notify") tone(ctx, t, 740, 0.15, v * 0.8, "sine");
    else {
      tone(ctx, t, 523, 0.14, v, "sine");
      tone(ctx, t + 0.12, 392, 0.22, v, "sine");
    }
  } catch {}
}
