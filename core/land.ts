// Where each shot lands in the finished video, and which moment of its footage shows when.
import type { Clip, Edit } from "./edit.ts";

type Ramp = readonly (readonly [share: number, speed: number])[];
type Timed = Pick<Clip, "in" | "out" | "speed">;

/** How long this stretch of a ramp takes, when the speed changes evenly along the footage. */
const takes = (ms: number, v0: number, v1: number) => ms * (Math.abs(v1 - v0) < 1e-9 ? 1 / v0 : Math.log(v1 / v0) / (v1 - v0));

/** How long a shot stays on screen, in ms. A slowed one stays longer than the footage it takes. */
export function upFor(c: Timed): number {
  const all = c.out - c.in;
  if (!Array.isArray(c.speed)) return all / (c.speed ?? 1);
  const rows = c.speed as Ramp;
  return rows.slice(1).reduce((sum, [s1, v1], i) => sum + takes((s1 - rows[i]![0]) * all, rows[i]![1], v1), 0);
}

/** Which ms of the footage a shot shows, `ms` after it starts. Outside its ends it runs on at the speed of that end. */
export function sourceAt(c: Timed, ms: number): number {
  if (!Array.isArray(c.speed)) return Math.max(0, c.in + ms * (c.speed ?? 1));
  const rows = c.speed as Ramp,
    all = c.out - c.in;
  if (ms <= 0) return Math.max(0, c.in + ms * rows[0]![1]);
  let left = ms;
  for (let i = 1; i < rows.length; i++) {
    const [s0, v0] = rows[i - 1]!,
      [s1, v1] = rows[i]!,
      long = takes((s1 - s0) * all, v0, v1);
    if (left <= long) {
      const k = (v1 - v0) / (s1 - s0);
      return c.in + all * (Math.abs(v1 - v0) < 1e-9 ? s0 + (v0 * left) / all : s0 + (v0 / k) * (Math.exp((k * left) / all) - 1));
    }
    left -= long;
  }
  return c.out + left * rows.at(-1)![1];
}

/** How many ms after the shot starts this moment of the footage shows. */
export function shownAt(c: Timed, source: number): number {
  if (!Array.isArray(c.speed)) return (source - c.in) / (c.speed ?? 1);
  let lo = 0,
    hi = upFor(c);
  if (source <= c.in) return 0;
  if (source >= c.out) return hi;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (sourceAt(c, mid) < source) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** How fast the footage runs at that moment. 1 is as filmed. */
export function speedAt(c: Timed, ms: number): number {
  if (!Array.isArray(c.speed)) return c.speed ?? 1;
  const rows = c.speed as Ramp,
    share = (sourceAt(c, ms) - c.in) / (c.out - c.in),
    i = rows.findIndex((r) => r[0] >= share);
  if (i <= 0) return i < 0 ? rows.at(-1)![1] : rows[0]![1];
  const [s0, v0] = rows[i - 1]!,
    [s1, v1] = rows[i]!;
  return v0 + ((v1 - v0) * (share - s0)) / (s1 - s0);
}

/** Each shot's first frame and length. Every shot is rounded to whole frames, and is at least one frame long. */
export function land(edit: Pick<Edit, "canvas" | "clips">): { id: string; start: number; frames: number }[] {
  let start = 0;
  return edit.clips.map((c) => {
    const frames = Math.max(1, Math.round((upFor(c) * edit.canvas.fps) / 1000)),
      landed = { id: c.id, start, frames };
    start += frames;
    return landed;
  });
}
/** The same in ms: [start, end] of every shot. */
export const places = (edit: Pick<Edit, "canvas" | "clips">) => {
  const frame = 1000 / edit.canvas.fps;
  return land(edit).map((l) => [l.start * frame, (l.start + l.frames) * frame] as const);
};
export const length = (edit: Pick<Edit, "canvas" | "clips">): number => places(edit).at(-1)?.[1] ?? 0;
