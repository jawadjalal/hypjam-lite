// What is said: which words are heard when, captions made of them, and the silences between them.
import type { Edit, Title } from "./edit.ts";
import { places, shownAt } from "./land.ts";
import type { Cut } from "./trim.ts";

/** A word and when it is said, in ms of its file. */
export type Word = [text: string, from: number, to: number];
export type Words = Record<string, Word[] | undefined>;
export interface Said {
  text: string;
  from: number;
  to: number;
  /** the first word of a shot */ cut: boolean;
}

/** Every word of the finished video, in ms of the video. */
export function heard(edit: Edit, words: Words): Said[] {
  const at = places(edit),
    out: Said[] = [];
  edit.clips.forEach((c, i) => {
    if ((c.gain_db ?? 0) <= -60) return;
    const [start, end] = at[i]!,
      clock = (t: number) => Math.round(Math.max(start, Math.min(end, start + shownAt(c, t))));
    let first = true;
    for (const [text, a, b] of words[c.source] ?? []) {
      const middle = (a + b) / 2;
      if (middle < c.in || middle >= c.out) continue;
      out.push({ text, from: clock(a), to: clock(b), cut: first });
      first = false;
    }
  });
  return out;
}

export interface CaptionLook {
  params?: Record<string, unknown>;
  /** most words at once */ words?: number;
  /** a silence this long starts a new caption */ pause_ms?: number;
}
/** Captions are plain titles, so everything that can be done to a title can be done to them. */
export function captions(edit: Edit, words: Words, look: CaptionLook = {}): Title[] {
  const most = look.words ?? 4,
    pause = look.pause_ms ?? 400,
    groups: Said[][] = [];
  for (const w of heard(edit, words)) {
    const g = groups.at(-1),
      last = g?.at(-1);
    if (
      !g ||
      !last ||
      g.length >= most ||
      w.from - last.to > pause ||
      /[.!?…]$/.test(last.text) ||
      (g.length > 1 && /[,;:]$/.test(last.text)) ||
      (w.cut && w.from - last.to > 120)
    )
      groups.push([w]);
    else g.push(w);
  }
  const short = Math.min(edit.canvas.w, edit.canvas.h),
    end = places(edit).at(-1)?.[1] ?? 0;
  const base = {
    font: "Inter",
    weight: 800,
    size: Math.round(short * 0.062),
    spacing: -0.03,
    fill: "#FFFFFF",
    y: edit.canvas.h > edit.canvas.w ? 0.2 : 0.36,
    by: "all",
    fit: true,
    enter: { away: { scale: 0.92, opacity: 0 }, ms: 120, stagger: 0, ease: "out" },
  };
  return groups.map((g, i) => {
    const at = g[0]!.from,
      next = groups[i + 1]?.[0]!.from ?? end;
    // It stays a moment after the last word, and never lies over the next one.
    const ms = Math.max(120, Math.round(Math.min(next, g.at(-1)!.to + 350) - at));
    return { id: `cap-${i + 1}`, at, ms, params: { ...base, ...look.params, text: g.map((w) => w.text.trim()).join(" ") } } as Title;
  });
}

/** Where a word really is. The model often lets one run on through a silence, before it or after it. `loud` is 100 a second. */
export function settle(words: readonly Word[], loud: readonly number[]): Word[] {
  const speech = loud.filter((x) => x > 0.012).sort((a, b) => a - b),
    floor = Math.max(0.012, (speech[Math.floor(speech.length * 0.9)] ?? 0) * 0.08);
  return words.flatMap(([text, from, to]): Word[] => {
    // The stretches of sound in it, where a gap of a quarter of a second ends one.
    const runs: { from: number; to: number; sum: number }[] = [];
    for (let i = Math.max(0, Math.floor(from / 10) - 4); i < Math.min(loud.length, Math.ceil(to / 10) + 4); i++) {
      if (loud[i]! <= floor) continue;
      const last = runs.at(-1);
      if (last && i - last.to < 25) {
        last.to = i;
        last.sum += loud[i]!;
      } else runs.push({ from: i, to: i, sum: loud[i]! });
    }
    // Nothing is heard there, so the model made it up.
    if (!runs.length) return [];
    if (runs.length === 1 && to - from < 700) return [[text, from, to]];
    // The silence comes before a word: what is heard first is the end of the one before it.
    const most = Math.max(...runs.map((r) => r.sum)),
      best = runs.findLast((r) => r.sum >= most * 0.12)!,
      start = Math.max(from, best.from * 10);
    return [[text, start, Math.max(start + 40, Math.min(to, best.to * 10 + 10))]];
  });
}

const FILLERS = /^(um+|uh+|erm*|hmm+|mhm)[.,!?]*$/i;
/** The cuts that take out every silence longer than `longest`, and the ums. `air` is left before and after the words. */
export function silences(edit: Edit, words: Words, { longest = 450, air = 110, fillers = true } = {}): Cut[] {
  const at = places(edit),
    cuts: Cut[] = [];
  edit.clips.forEach((c, i) => {
    const said = (words[c.source] ?? []).filter(([, a, b]) => (a + b) / 2 >= c.in && (a + b) / 2 < c.out);
    if (!said.length || (c.gain_db ?? 0) <= -60) return;
    const kept = fillers ? said.filter(([w]) => !FILLERS.test(w.trim())) : said;
    if (!kept.length) return;
    const [start, end] = at[i]!,
      clock = (t: number) => start + shownAt(c, t);
    let from = start;
    for (const [, a, b] of [...kept, ["", c.out, c.out] as Word]) {
      const edge = a >= c.out,
        to = edge ? end : Math.max(start, clock(a)),
        lead = from === start ? 0 : air,
        tail = edge ? 0 : air;
      const um = fillers && said.some(([w, x, y]) => FILLERS.test(w.trim()) && clock(x) >= from - 1 && clock(y) <= to + 1);
      if (to - from > (um ? air * 2 : longest) && to - tail - (from + lead) > 60)
        cuts.push({ do: "remove", from: from + lead, to: to - tail });
      from = Math.min(end, clock(b));
    }
  });
  return cuts;
}

/** How far the music is turned down at a moment, in dB: down before a word, and up again after the sentence. */
export function duckAt(said: readonly Said[], ms: number, db: number): number {
  const DOWN = 180,
    UP = 420;
  let most = 0;
  for (const w of said) {
    if (w.from - DOWN > ms) break;
    const k = ms < w.from ? 1 - (w.from - ms) / DOWN : ms <= w.to + 250 ? 1 : 1 - (ms - w.to - 250) / UP;
    if (k > most) most = Math.min(1, k);
  }
  return db * most;
}
