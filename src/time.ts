// How a value moves between keys, where every shot lies, and how a moment is written. The edit's own arithmetic is in core/.
import { eased as cutting, places, sourceAt, speedAt, upFor, type Clip, type Edit } from "../core/index.ts";

export { sourceAt, speedAt, type Clip };
export type Row = [ms: number, value: number, ease?: unknown];
export type Curve = readonly [number, number, number, number];
const CURVES: Record<string, Curve> = {
  linear: [0, 0, 1, 1],
  in: [0.55, 0, 0.85, 0.3],
  out: [0.16, 1, 0.3, 1],
  "in-out": [0.65, 0, 0.2, 1],
  soft: [0.33, 1, 0.68, 1],
  overshoot: [0.3, 1.6, 0.5, 1],
};
export const curveOf = (ease: unknown): Curve =>
  Array.isArray(ease) ? (ease as unknown as Curve) : (CURVES[String(ease ?? "in-out")] ?? CURVES["in-out"]!);

function bezier([x1, y1, x2, y2]: Curve, x: number): number {
  const f = (a: number, b: number, u: number) => ((1 - 3 * b + 3 * a) * u + (3 * b - 6 * a)) * u * u + 3 * a * u;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (f(x1, x2, mid) < x) lo = mid;
    else hi = mid;
  }
  return f(y1, y2, (lo + hi) / 2);
}
export function eased(ease: unknown, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (ease === "hold") return 0;
  if (ease === "spring") return 1 - Math.exp(-7 * t) * (Math.cos(11 * t) + (7 / 11) * Math.sin(11 * t));
  return bezier(curveOf(ease), t);
}
export const isRows = (v: unknown): v is Row[] => Array.isArray(v) && v.length > 0 && Array.isArray(v[0]);

/** The value at `ms`, or `rest` when nothing is keyed. */
export function sample(rows: unknown, ms: number, rest: number): number {
  if (!isRows(rows)) return rest;
  if (ms <= rows[0]![0]) return rows[0]![1];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]!,
      b = rows[i]!;
    if (ms < b[0]) return a[1] + (b[1] - a[1]) * eased(b[2], (ms - a[0]) / (b[0] - a[0]));
  }
  return rows.at(-1)![1];
}
// A shot that is cut in the middle of a move starts at the value it had there.
cutting.sample = (rows, ms) => sample(rows, ms, 0);

export interface Span {
  clip: Clip;
  start: number;
  ms: number;
  end: number;
}
// An edit is never changed in place, so its spans are worked out once. The array is shared: callers must not change it.
const known = new WeakMap<Edit, Span[]>();
export function spans(edit: Edit): Span[] {
  let out = known.get(edit);
  if (!out) {
    const at = places(edit);
    known.set(edit, (out = edit.clips.map((clip, i) => ({ clip, start: at[i]![0], end: at[i]![1], ms: at[i]![1] - at[i]![0] }))));
  }
  return out;
}
export const total = (edit: Edit): number => spans(edit).at(-1)?.end ?? 0;
export const long = (c: Pick<Clip, "in" | "out" | "speed">, fps: number): number =>
  (Math.max(1, Math.round((upFor(c) * fps) / 1000)) * 1000) / fps;

const two = (n: number) => String(n).padStart(2, "0");
/** Hours to frames, split where the leading zeros end. */
export function timecode(ms: number, fps: number): [string, string] {
  const f = Math.round((ms / 1000) * fps),
    s = Math.floor(f / fps),
    all = [s / 3600, (s / 60) % 60, s % 60, f % fps].map((v) => two(Math.floor(v))).join(":"),
    first = all.search(/[1-9]/),
    cut = Math.min(6, first < 0 ? 6 : first);
  return [all.slice(0, cut), all.slice(cut)];
}
/** 00:14:22, minutes, seconds and frames. */
export function clock(ms: number, fps: number): string {
  const f = Math.round((ms * fps) / 1000),
    s = Math.floor(f / fps);
  return `${two(Math.floor(s / 60))}:${two(s % 60)}:${two(f % fps)}`;
}
export const short = (ms: number): string => `${(ms / 1000).toFixed(ms < 59950 ? 1 : 0)}s`;

/** What a title says at a moment. {count} stands for a number that runs. With no moment, the number it ends on. */
export function said(params: Record<string, unknown>, ms = Infinity): string {
  const text = String(params.text ?? ""),
    n = params.count as
      { from?: number; to?: number; at?: number; ms?: number; ease?: unknown; decimals?: number; commas?: boolean } | undefined;
  if (!n) return text;
  const at = n.at ?? 0,
    v = sample(
      [
        [at, n.from ?? 0],
        [at + Math.max(1, n.ms ?? 1000), n.to ?? 100, n.ease ?? "out"],
      ],
      Math.min(ms, 1e9),
      0,
    ),
    decimals = Math.min(6, n.decimals ?? 0);
  return text.replace(
    "{count}",
    v
      .toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: n.commas ?? true })
      .replace(/^-(?=[0.,]*$)/, ""),
  );
}
