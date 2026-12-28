// The cutting room: split, take out, insert, ripple, roll, slip and slide, without anybody doing sums.
// Each works on a whole edit and gives a new one, with titles and sounds still on the moments they belong to.
import type { Clip, Edit, Title } from "./edit.ts";
import { places, shownAt, sourceAt, speedAt, upFor } from "./land.ts";
import { same, type Command } from "./project.ts";

export type Cut =
  | { do: "split"; at: number }
  | { do: "remove"; from: number; to: number }
  | { do: "insert"; at: number; source: string; in: number; out: number }
  /** Makes one end longer or shorter, and everything after it moves along. */
  | { do: "ripple"; clip: string; edge: "in" | "out"; by_ms: number }
  /** Moves a cut, so that one shot gets what the other gives up. */
  | { do: "roll"; at: number; by_ms: number }
  /** Shows another part of the same footage in the same place. */
  | { do: "slip"; clip: string; by_ms: number }
  /** Moves a shot between its neighbours, which make room. */
  | { do: "slide"; clip: string; by_ms: number };

export class Refused extends Error {}
const no = (why: string): never => {
  throw new Refused(why);
};

/** A shot in the new cut. `old` is the stretch of the old video it shows, which starts `lead` ms into it. */
interface Piece {
  clip: Clip;
  old?: readonly [number, number];
  lead: number;
  of?: string;
}

type Row = [number, number, unknown?];
/** Keyframes as they are when the shot starts `from` ms later. */
function later(rows: Row[], from: number, value: (ms: number) => number): Row[] {
  const kept = rows.filter((r) => r[0] > from).map((r) => [Math.round(r[0] - from), ...r.slice(1)] as Row);
  return from <= rows[0]![0]
    ? rows.map((r) => [Math.round(r[0] - from), ...r.slice(1)] as Row)
    : [[0, Number(value(from).toFixed(4))], ...kept.filter((r) => r[0] > 0)];
}

/** Set by whoever knows how eases look (src/time.ts), so that a key that is cut in two starts at the right value. */
const linear = (rows: Row[], ms: number) => {
  const i = rows.findIndex((r) => r[0] > ms);
  if (i < 0) return rows.at(-1)![1];
  if (!i) return rows[0]![1];
  const a = rows[i - 1]!,
    b = rows[i]!;
  return a[1] + ((b[1] - a[1]) * (ms - a[0])) / (b[0] - a[0]);
};
export const eased: { sample: (rows: Row[], ms: number) => number } = { sample: linear };

/** A shot from `from` to `to` ms of its own time. Outside its ends it shows more of the footage, when there is more. */
function part(edit: Edit, clip: Clip, long: number, from: number, to: number): Clip {
  if (Math.abs(from) < 0.01 && Math.abs(to - long) < 0.01) return clip;
  const next: Clip = { ...clip },
    most = edit.sources[clip.source]?.ms ?? Infinity;
  if (Array.isArray(clip.speed)) {
    if (from < -0.01 || to > long + 0.01) no(`clips/${clip.id} changes its speed on the way, so it can be made shorter but not longer`);
    const all = clip.out - clip.in,
      a = Math.round(sourceAt(clip, from)),
      b = Math.min(clip.out, Math.round(sourceAt(clip, to))),
      sa = (a - clip.in) / all,
      sb = (b - clip.in) / all;
    const rate = (ms: number) => Number(speedAt(clip, ms).toFixed(4));
    next.in = a;
    next.out = b;
    next.speed = [
      [0, rate(from)],
      ...clip.speed
        .filter((r) => r[0] > sa && r[0] < sb)
        .map((r) => [Number(((r[0] - sa) / (sb - sa)).toFixed(5)), r[1]] as [number, number]),
      [1, rate(to)],
    ];
  } else {
    const speed = clip.speed ?? 1;
    next.in = Math.round(clip.in + from * speed);
    next.out = Math.abs(to - long) < 0.01 ? clip.out : Math.round(clip.in + to * speed);
    if (next.in < 0)
      next.in > -40 ? (next.in = 0) : no(`there are only ${Math.floor(clip.in / speed)} ms more of ${clip.source} before clips/${clip.id}`);
    if (next.out > most)
      next.out - most < 40
        ? (next.out = most)
        : no(`there are only ${Math.floor((most - clip.out) / speed)} ms more of ${clip.source} after clips/${clip.id}`);
  }
  if (next.out - next.in < 1) no(`nothing would be left of clips/${clip.id}`);
  if (clip.keys && Math.abs(from) > 0.01)
    next.keys = Object.fromEntries(
      Object.entries(clip.keys).map(([k, rows]) => [k, later(rows as Row[], from, (ms) => eased.sample(rows as Row[], ms))]),
    ) as Clip["keys"];
  return next;
}

function once(edit: Edit, cut: Cut): { edit: Edit; now: (t: number) => number } {
  const frame = 1000 / edit.canvas.fps,
    at = places(edit),
    total = at.at(-1)?.[1] ?? 0,
    on = (t: number) => Math.round(t / frame) * frame;
  const taken = new Set(edit.clips.map((c) => c.id));
  const fresh = (id: string) => {
    const stem = id.replace(/-\d+$/, "").slice(0, 56);
    let n = 2;
    while (taken.has(`${stem}-${n}`)) n++;
    taken.add(`${stem}-${n}`);
    return `${stem}-${n}`;
  };
  const named = (id: string) => {
    const i = edit.clips.findIndex((c) => c.id === id);
    return i >= 0
      ? i
      : no(
          `there is no shot called ${id}. The shots are ${edit.clips
            .slice(0, 40)
            .map((c) => c.id)
            .join(", ")}`,
        );
  };
  const long = (i: number) => at[i]![1] - at[i]![0],
    whole = (i: number): Piece => ({ clip: edit.clips[i]!, old: at[i]!, lead: 0, of: edit.clips[i]!.id });
  const moment = (t: number) =>
    t < 0 || t > total + frame ? no(`the video is ${Math.round(total)} ms long, so nothing is at ${Math.round(t)}`) : on(t);
  /** What is left of a shot between two moments of the video. The first part keeps the name. */
  const bit = (i: number, from: number, to: number, first = true): Piece => {
    const c = part(edit, edit.clips[i]!, long(i), from - at[i]![0], to - at[i]![0]);
    return {
      clip: first ? c : { ...c, id: fresh(c.id) },
      old: [Math.max(from, at[i]![0]), Math.min(to, at[i]![1])],
      lead: Math.max(0, at[i]![0] - from),
      of: c.id,
    };
  };
  const swap = (rows: Piece[], i: number, p: Piece) => rows.map((x, n) => (n === i ? p : x));
  const all = edit.clips.map((_, i) => whole(i));

  switch (cut.do) {
    case "split": {
      const t = moment(cut.at),
        i = at.findIndex(([a, b]) => t > a + frame / 2 && t < b - frame / 2);
      return i < 0
        ? { edit, now: (x) => x }
        : lay(edit, [...all.slice(0, i), bit(i, at[i]![0], t), bit(i, t, at[i]![1], false), ...all.slice(i + 1)], total);
    }
    case "remove": {
      const from = moment(cut.from),
        to = Math.min(total, on(cut.to));
      if (to - from < frame / 2) no(`nothing lies between ${Math.round(cut.from)} and ${Math.round(cut.to)} ms`);
      const left = edit.clips.flatMap((_, i): Piece[] => {
        const [a, b] = at[i]!;
        if (b <= from + 0.01 || a >= to - 0.01) return [whole(i)];
        const head = Math.min(b, from) - a > frame / 2,
          tail = b - Math.max(a, to) > frame / 2;
        return [...(head ? [bit(i, a, from)] : []), ...(tail ? [bit(i, to, b, !head)] : [])];
      });
      return left.length ? lay(edit, left, total) : no("that is the whole video");
    }
    case "insert": {
      const s = Object.hasOwn(edit.sources, cut.source)
        ? edit.sources[cut.source]!
        : no(`there is no source called ${cut.source}. The sources are ${Object.keys(edit.sources).join(", ")}`);
      if (cut.out <= cut.in) no("out must be after in");
      if (s.kind === "video" && s.ms !== undefined && cut.out > s.ms) no(`${cut.source} is only ${s.ms} ms long`);
      const t = moment(cut.at),
        put: Piece = { clip: { id: fresh(cut.source), source: cut.source, in: Math.round(cut.in), out: Math.round(cut.out) }, lead: 0 };
      const i = at.findIndex(([a, b]) => t > a + frame / 2 && t < b - frame / 2);
      if (i >= 0)
        return lay(edit, [...all.slice(0, i), bit(i, at[i]![0], t), put, bit(i, t, at[i]![1], false), ...all.slice(i + 1)], total);
      const before = at.filter(([, b]) => b <= t + frame / 2).length;
      return lay(edit, all.toSpliced(before, 0, put), total);
    }
    case "ripple": {
      const i = named(cut.clip),
        by = on(cut.by_ms),
        [a, b] = at[i]!;
      if ((cut.edge === "in" ? by : -by) >= long(i)) no(`clips/${cut.clip} is only ${Math.round(long(i))} ms long`);
      return lay(edit, swap(all, i, cut.edge === "in" ? bit(i, a + by, b) : bit(i, a, b + by)), total);
    }
    case "roll": {
      const t = moment(cut.at),
        by = on(cut.by_ms),
        far = (n: number) => Math.abs(at[n]![0] - t),
        i = at.reduce((best, _, n) => (n > 0 && far(n) < 500 && (best < 0 || far(n) < far(best)) ? n : best), -1);
      if (i < 0) return no(`there is no cut within half a second of ${Math.round(cut.at)} ms`);
      if (by >= long(i) || -by >= long(i - 1)) no("that would take away a whole shot");
      return {
        edit: {
          ...edit,
          clips: swap(swap(all, i - 1, bit(i - 1, at[i - 1]![0], t + by)), i, bit(i, t + by, at[i]![1])).map((p) => p.clip),
        },
        now: (x) => x,
      };
    }
    case "slip": {
      const i = named(cut.clip),
        c = edit.clips[i]!,
        most = edit.sources[c.source]?.ms ?? Infinity,
        by = Math.round(cut.by_ms);
      if (c.in + by < 0 || c.out + by > most) no(`clips/${c.id} can slip from ${-c.in} to ${most === Infinity ? "any" : most - c.out} ms`);
      return { edit: { ...edit, clips: edit.clips.with(i, { ...c, in: c.in + by, out: c.out + by }) }, now: (x) => x };
    }
    case "slide": {
      const i = named(cut.clip),
        by = on(cut.by_ms);
      if (!i || i === edit.clips.length - 1) no(`clips/${cut.clip} needs a shot on both sides to slide between`);
      if (-by >= long(i - 1) || by >= long(i + 1)) no("that would take away a whole shot");
      return {
        edit: {
          ...edit,
          clips: swap(swap(all, i - 1, bit(i - 1, at[i - 1]![0], at[i]![0] + by)), i + 1, bit(i + 1, at[i]![1] + by, at[i + 1]![1])).map(
            (p) => p.clip,
          ),
        },
        now: (x) => x,
      };
    }
  }
}

/** Taking out more than this takes along what played wholly inside it. Less only moves things up to the cut. */
const SCENE = 1000;
/** Puts everything that lay over the old cut where it belongs on the new one. */
function lay(edit: Edit, next: Piece[], total: number): { edit: Edit; now: (t: number) => number } {
  const done = structuredClone({ ...edit, clips: next.map((p) => p.clip) }) as Edit,
    starts = places(done),
    end = starts.at(-1)![1];
  const find = (t: number) => next.findIndex((p) => p.old && t >= p.old[0] - 0.5 && t < p.old[1] - 0.5),
    following = (t: number) => next.findIndex((p) => p.old && p.old[0] >= t - 0.5);
  const place = (i: number, t: number) => starts[i]![0] + next[i]!.lead + t - next[i]!.old![0];
  const now = (t: number) => {
    const i = find(t),
      j = i >= 0 || t >= total - 0.5 ? -1 : following(t);
    return Math.round(i >= 0 ? place(i, t) : j >= 0 ? place(j, next[j]!.old![0]) : end + Math.max(0, t - total));
  };
  const move = <T extends { id: string; at: number }>(rows: T[] | undefined, long: (x: T) => number) =>
    rows?.flatMap((x) => {
      if (find(x.at) >= 0 || x.at >= total - 0.5) return [{ ...x, at: now(x.at) }];
      const j = following(x.at),
        before = next.findLast((p) => p.old && p.old[1] <= x.at + 0.5),
        gone = [before?.old![1] ?? 0, j < 0 ? total : next[j]!.old![0]] as const;
      return gone[1] - gone[0] >= SCENE && x.at + long(x) <= gone[1] + 0.5 ? [] : [{ ...x, at: now(x.at) }];
    });
  done.over = move(done.over, (x) => upFor(x));
  done.titles = move(done.titles, (x) => x.ms)?.map((x: Title) =>
    x.at + x.ms > end && end - x.at >= 100 && edit.titles!.find((o) => o.id === x.id)!.at + x.ms <= total + 50
      ? { ...x, ms: Math.round(end - x.at) }
      : x,
  );
  done.sounds = move(done.sounds, () => 0);
  // A transition stays on the cut after its shot, which may now be the end of that shot's second half.
  const last = new Map(next.flatMap((p) => (p.of ? [[p.of, p.clip.id] as const] : [])));
  done.transitions = done.transitions?.flatMap((t) => {
    const to = last.get(t.after);
    return to && to !== done.clips.at(-1)!.id ? [{ ...t, after: to }] : [];
  });
  for (const k of ["over", "titles", "sounds", "transitions"] as const) if (done[k] === undefined) delete done[k];
  return { edit: done, now };
}

/** Several cuts at once. Every time in them counts in the video as it was before the first. */
export function trim(edit: Edit, cuts: readonly Cut[]): { edit: Edit; now: (t: number) => number } {
  if (!edit.clips.length) no("there are no shots on the timeline yet. Add the first one with change");
  let r: { edit: Edit; now: (t: number) => number } = { edit, now: (t) => t };
  for (const c of cuts) {
    const { now } = r,
      here: Cut = "at" in c ? { ...c, at: now(c.at) } : c.do === "remove" ? { ...c, from: now(c.from), to: now(c.to) } : c;
    if (here.do === "remove" && here.to - here.from < 1) continue; // it went with another cut
    const n = once(r.edit, here);
    r = { edit: n.edit, now: (t) => n.now(now(t)) };
  }
  return r;
}

/** The commands that turn one edit into the other. */
export function difference(was: Edit, now: Edit): Command[] {
  const out: Command[] = [],
    gone: Command[] = [];
  const values = (a: object, b: object) =>
    Object.fromEntries(
      [...new Set([...Object.keys(a), ...Object.keys(b)])]
        .filter((k) => !same(a[k as never], b[k as never]))
        .map((k) => [k, b[k as never] ?? null]),
    );
  let after: string | null = null;
  const kept = was.clips.filter((c) => now.clips.some((x) => x.id === c.id)).map((c) => c.id),
    order = now.clips.filter((c) => kept.includes(c.id)).map((c) => c.id),
    moved = !same(kept, order);
  for (const c of now.clips) {
    const old = was.clips.find((x) => x.id === c.id);
    if (!old) out.push({ do: "add", list: "clips", item: c, after } as unknown as Command);
    else {
      if (moved) out.push({ do: "move", at: `clips/${c.id}`, after });
      if (!same(old, c)) out.push({ do: "set", at: `clips/${c.id}`, values: values(old, c) } as Command);
    }
    after = c.id;
  }
  for (const list of ["clips", "over", "titles", "sounds", "transitions"] as const) {
    const mine = (now[list] ?? []) as { id: string }[],
      had = (was[list] ?? []) as { id: string }[];
    for (const old of had) {
      const x = mine.find((r) => r.id === old.id);
      if (!x) gone.push({ do: "remove", at: `${list}/${old.id}` });
      else if (list !== "clips" && !same(old, x)) out.push({ do: "set", at: `${list}/${old.id}`, values: values(old, x) } as Command);
    }
    if (list !== "clips")
      for (const x of mine) if (!had.some((o) => o.id === x.id)) out.push({ do: "add", list, item: x } as unknown as Command);
  }
  for (const k of ["canvas", "music", "grade"] as const)
    if (!same(was[k] ?? {}, now[k] ?? {})) out.push({ do: "set", at: k, values: values(was[k] ?? {}, now[k] ?? {}) } as Command);
  return [...out, ...gone];
}
export { shownAt };
