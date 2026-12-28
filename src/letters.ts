// Sets a title on a canvas: where the words stand, how they arrive and leave, and the plate behind them.
import type { ARRIVALS } from "../core/index.ts";
import { font } from "./fonts.ts";
import { broken, leading } from "./lines.ts";
import { eased, sample, said } from "./time.ts";

export interface Title {
  id: string;
  at: number;
  ms: number;
  params: Record<string, unknown>;
  keys?: unknown;
}
/** Where a title stands: its middle and its size as shares of the picture, before it is turned, and how many degrees it is turned. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  turn: number;
}
interface Away {
  x?: number;
  y?: number;
  scale?: number;
  rotate?: number;
  opacity?: number;
}
interface Exact {
  away: Away;
  ms: number;
  stagger: number;
  ease: unknown;
  mask?: boolean;
  order?: string;
}
const e = (away: Away, ms: number, stagger: number, ease: unknown = "out", mask = false): Exact => ({ away, ms, stagger, ease, mask });
/** The ready ways to arrive. Anything else is written out in the edit, as where it comes from (`away`). */
export const WAYS: Record<(typeof ARRIVALS)[number], Exact> = {
  fade: e({ opacity: 0 }, 350, 30),
  rise: e({ y: 0.55, opacity: 0 }, 650, 38),
  mask: e({ y: 1.15 }, 750, 45, "out", true),
  pop: e({ scale: 0.5, opacity: 0 }, 520, 45, "spring"),
  slam: e({ scale: 2.1, opacity: 0 }, 230, 70, "in"),
  type: e({ opacity: 0 }, 1, 42, "linear"),
  drop: e({ y: -0.8, rotate: -7, opacity: 0 }, 420, 60, "spring"),
};
const way = (v: unknown): Exact | undefined =>
  typeof v === "string"
    ? (WAYS as Record<string, Exact>)[v]
    : v && typeof v === "object"
      ? { ...e({}, 500, 40), ...(v as object) }
      : undefined;

/** A canvas knows the widths of letters by name only, so this is the nearest one. */
const WIDTHS: [number, CanvasFontStretch][] = [
  [50, "ultra-condensed"],
  [62.5, "extra-condensed"],
  [75, "condensed"],
  [87.5, "semi-condensed"],
  [100, "normal"],
  [112.5, "semi-expanded"],
  [125, "expanded"],
  [150, "extra-expanded"],
  [200, "ultra-expanded"],
];
const stretched = (percent: number) => WIDTHS.reduce((a, b) => (Math.abs(b[0] - percent) < Math.abs(a[0] - percent) ? b : a))[1];
const colour = (v: unknown, or: string) => (typeof v === "string" && v.startsWith("#") ? v : or);
/** Which of `n` parts goes when, counted in staggers. */
const turnOf = (order: string | undefined, i: number, n: number) =>
  order === "end" ? n - 1 - i : order === "center" ? Math.abs(i - (n - 1) / 2) : i;

interface Part {
  text: string;
  x: number;
  y: number;
  w: number;
}
/** The font a title is set in, for whoever draws it or types in it. */
export function type(p: Record<string, unknown>, size: number) {
  return {
    font: `${p.italic ? "italic " : ""}${Number(p.weight ?? 600)} ${size}px ${font(p.font as string | undefined)}`,
    spacing: Number(p.spacing ?? -0.035) * size,
    stretch: stretched(Number(p.stretch ?? 100)),
  };
}

/** Works out where every word goes. `w` and `h` are the canvas it is drawn on, `full` the width of the film. */
function set(c: CanvasRenderingContext2D, x: Title, into: number, w: number, h: number, full: number) {
  const p = x.params,
    k = w / full,
    text = said(p, into),
    room = w * Number(p.width ?? 0.84);
  let size = Number(p.size ?? 96) * k;
  const use = () => {
    const t = type(p, size);
    c.font = t.font;
    c.letterSpacing = `${t.spacing}px`;
    c.fontStretch = t.stretch;
    c.textBaseline = "alphabetic";
  };
  use();
  const wide = (t: string) => c.measureText(p.count ? t.replace(/\d/g, "0") : t).width,
    rows = text.split("\n").map((r) => r.split(" "));
  if (p.fit) {
    const most = Math.max(...rows.map((r) => wide(r.join(" "))));
    if (most > room) {
      size *= room / most;
      use();
    }
  }
  const gap = c.measureText(" ").width,
    lines = broken(
      rows.map((r) => r.map(wide)),
      gap,
      p.fit ? Infinity : room,
    ),
    long = lines.map((l) => l.reduce((a, b) => a + b + gap, -gap)),
    most = Math.max(...long),
    step = size * Number(p.line ?? leading(Number(p.size ?? 96), text)),
    track = Number(p.spacing ?? -0.035) * size;
  const words = rows.flat(),
    ink = lines.map((l, n) => {
      const t =
          words
            .slice(lines.slice(0, n).reduce((a, b) => a + b.length, 0))
            .slice(0, l.length)
            .join(" ") || "x",
        m = c.measureText(t);
      return [n * step - m.actualBoundingBoxAscent, n * step + m.actualBoundingBoxDescent];
    });
  // The ink stands on the title's place: its middle, or the edge it is set from. The last letter's own spacing isn't ink.
  const top = Math.min(...ink.map((i) => i[0]!)),
    low = Math.max(...ink.map((i) => i[1]!)),
    align = p.align ?? "center",
    by = p.by ?? "word",
    parts: Part[] = [],
    group: number[] = [];
  let i = 0,
    g = 0;
  const left = align === "left" ? 0 : align === "right" ? -(most - track) : -(most - track) / 2;
  lines.forEach((line, n) => {
    let at = left + (align === "left" ? 0 : align === "right" ? most - long[n]! : (most - long[n]!) / 2);
    for (const own of line) {
      const word = words[i++]!,
        y = n * step - (top + low) / 2;
      if (by === "letter") {
        let was = 0;
        [...word].forEach((l, j, all) => {
          const to = c.measureText(all.slice(0, j + 1).join("")).width;
          parts.push({ text: l, x: at + was, y, w: to - was });
          group.push(g++);
          was = to;
        });
      } else {
        parts.push({ text: word, x: at, y, w: own });
        group.push(by === "word" ? g++ : by === "line" ? n : 0);
      }
      at += own + gap;
    }
  });
  const keys = (x.keys ?? {}) as Record<string, unknown>,
    grow = sample(keys.scale, into, 1),
    plate = p.box as { fill?: string; opacity?: number; pad?: [number, number]; radius?: number } | undefined,
    pad = plate ? (plate.pad ?? [0.35, 0.2]) : [0, 0];
  const cx = w * (0.5 + Number(p.x ?? 0) + sample(keys.x, into, 0)),
    cy = h * (0.5 + Number(p.y ?? 0) + sample(keys.y, into, 0)),
    r = {
      l: left - pad[0]! * size,
      t: -(low - top) / 2 - pad[1]! * size,
      w: most - track + 2 * pad[0]! * size,
      h: low - top + 2 * pad[1]! * size,
    };
  // It turns and grows around the middle of what is seen.
  const mid = [r.l + r.w / 2, r.t + r.h / 2] as const;
  return {
    parts,
    group,
    n: by === "line" ? lines.length : by === "all" ? 1 : g,
    size,
    step,
    cx,
    cy,
    r,
    mid,
    grow,
    turn: sample(keys.rotate, into, 0),
    plate,
    keys,
  };
}

let own: CanvasRenderingContext2D | undefined;
/** Where a title stands at a moment, once it has arrived. */
export function boxOf(x: Title, ms: number, w: number, h: number, full: number): Box {
  own ??= document.createElement("canvas").getContext("2d")!;
  const s = set(own, x, ms - x.at, w, h, full);
  return { x: (s.cx + s.mid[0]) / w, y: (s.cy + s.mid[1]) / h, w: (s.r.w * s.grow) / w, h: (s.r.h * s.grow) / h, turn: s.turn };
}

/** Draws a title as it is at `ms`. */
export function letter(c: CanvasRenderingContext2D, x: Title, ms: number, w: number, h: number, full: number) {
  const into = ms - x.at,
    p = x.params,
    s = set(c, x, into, w, h, full),
    enter = way(p.enter),
    exit = way(p.exit),
    last = (o: Exact) => (s.n - 1) * o.stagger * (o.order === "center" ? 0.5 : 1);
  const show = sample(s.keys.opacity, into, 1),
    out = (i: number) => {
      const a = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1, mask: false },
        off = (o: Exact, k: number) => {
          const d = o.away;
          a.x += (d.x ?? 0) * k;
          a.y += (d.y ?? 0) * k;
          a.scale += ((d.scale ?? 1) - 1) * k;
          a.rotate += (d.rotate ?? 0) * k;
          a.opacity += ((d.opacity ?? 1) - 1) * k;
        };
      if (enter) {
        const t = (into - turnOf(enter.order, i, s.n) * enter.stagger) / Math.max(1, enter.ms);
        off(enter, 1 - eased(enter.ease, t));
        a.mask ||= !!enter.mask && t < 1;
      }
      if (exit) {
        const t = (into - (x.ms - exit.ms - last(exit) + turnOf(exit.order, i, s.n) * exit.stagger)) / Math.max(1, exit.ms);
        if (t > 0) {
          off(exit, 1 - eased(exit.ease, 1 - t));
          a.mask ||= !!exit.mask;
        }
      }
      return a;
    };
  const at = Array.from({ length: s.n }, (_, i) => out(i));
  c.save();
  c.translate(s.cx + s.mid[0], s.cy + s.mid[1]);
  c.rotate((s.turn * Math.PI) / 180);
  c.scale(s.grow, s.grow);
  c.translate(-s.mid[0], -s.mid[1]);
  if (s.plate) {
    c.globalAlpha = Math.max(0, Math.min(1, Math.max(...at.map((a) => a.opacity)))) * (s.plate.opacity ?? 1) * show;
    c.fillStyle = colour(s.plate.fill, "#fff");
    c.beginPath();
    c.roundRect(s.r.l, s.r.t, s.r.w, s.r.h, Math.min(s.r.h / 2, (s.plate.radius ?? 0) * s.size));
    c.fill();
  }
  c.fillStyle = colour(p.fill, "#fff");
  s.parts.forEach((q, i) => {
    const a = at[s.group[i]!]!;
    if (a.opacity <= 0) return;
    c.save();
    c.globalAlpha = Math.min(1, a.opacity) * show;
    if (a.mask) {
      c.beginPath();
      c.rect(q.x - s.size * 0.1, q.y - s.size * 0.92, q.w + s.size * 0.2, s.size * 1.16);
      c.clip();
    }
    const mx = q.x + q.w / 2,
      my = q.y - s.size * 0.35;
    c.translate(mx + a.x * s.size, my + a.y * s.size);
    c.rotate((a.rotate * Math.PI) / 180);
    c.scale(Math.max(0.001, a.scale), Math.max(0.001, a.scale));
    c.fillText(q.text, -q.w / 2, s.size * 0.35);
    c.restore();
  });
  c.restore();
}
