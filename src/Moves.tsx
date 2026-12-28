// The transitions, each one shown on the two shots it would join. Drag one onto a cut, or double-click to put it on the nearest one.
import { part } from "./part.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Command, Edit } from "../core/index.ts";
import { Picture, type Drawn, type Move } from "./picture.ts";
import { Icon } from "./icons.tsx";
import { cell, strip } from "./player.ts";
import { change, get, set, time, use } from "./store.ts";
import { sourceAt, spans, type Span } from "./time.ts";

const W = 236,
  H = 133;
/** One drawing surface makes every tile, because a page may only have a few. */
let maker: Picture | undefined;
function draw(out: HTMLCanvasElement, move: Move, progress: number, a: Drawn, b: Drawn, params: Record<string, unknown> = {}) {
  if (!maker) {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    maker = new Picture(c);
  }
  maker.resize(Math.max(W, out.width), Math.max(H, out.height));
  try {
    maker.cross(move, params, progress, a, b);
    out.getContext("2d")!.drawImage(maker.canvas, 0, 0, out.width, out.height);
  } catch (e) {
    console.warn(`${move.name} can't be shown here`, e);
  }
}
/** Draws one picture as it is graded. */
export function graded(out: HTMLCanvasElement, one: Drawn) {
  if (!maker) {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    maker = new Picture(c);
  }
  maker.resize(Math.max(W, out.width), Math.max(H, out.height));
  maker.draw(...one);
  out.getContext("2d")!.drawImage(maker.canvas, 0, 0, out.width, out.height);
}
/** How far along each transition looks most like itself: neither one shot nor the other, and not a plain colour. */
const telling = new Map<string, number>();
function best(move: Move, a: Drawn, b: Drawn): number {
  const known = telling.get(move.id);
  if (known !== undefined) return known;
  const c = document.createElement("canvas");
  c.width = 24;
  c.height = 14;
  const g = c.getContext("2d", { willReadFrequently: true })!,
    see = (p: number) => {
      draw(c, move, p, a, b);
      return g.getImageData(0, 0, 24, 14).data;
    };
  const from = see(0.001),
    to = see(0.999);
  let at = 0.45,
    top = -1;
  for (let p = 0.2; p < 0.85; p += 0.05) {
    const d = see(p),
      n = d.length / 4;
    let mean = 0,
      off = 0,
      x = 0,
      y = 0;
    for (let i = 0; i < d.length; i += 4) mean += d[i + 1]! / n;
    for (let i = 0; i < d.length; i += 4) {
      off += Math.abs(d[i + 1]! - mean) / n;
      x += Math.abs(d[i + 1]! - from[i + 1]!) / n;
      y += Math.abs(d[i + 1]! - to[i + 1]!) / n;
    }
    const mark = Math.min(off, 30) + Math.min(x, y, 40);
    if (mark > top) {
      top = mark;
      at = p;
    }
  }
  telling.set(move.id, at);
  return at;
}
/** Two drawings to show a transition on: a black ball on white, and a white one on black. What moves is then all that there is to see. */
let pair: [Drawn, Drawn] | undefined;
const drawn = () =>
  (pair ??= [
    ["#fff", "#0c0c0c"],
    ["#0c0c0c", "#fff"],
  ].map(([paper, ink], n) => {
    const c = document.createElement("canvas");
    c.width = W * 2;
    c.height = H * 2;
    const g = c.getContext("2d")!;
    g.fillStyle = paper!;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = ink!;
    g.beginPath();
    g.arc(c.width * (n ? 0.6 : 0.4), c.height * 0.5, H * 0.56, 0, 7);
    g.fill();
    g.fillStyle = paper!;
    g.beginPath();
    g.ellipse(c.width * (n ? 0.6 : 0.4) - H * 0.22, c.height * 0.5 - H * 0.24, H * 0.13, H * 0.07, -0.7, 0, 7);
    g.fill();
    return [c, [c.width, c.height], { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }, {}] as unknown as Drawn;
  }) as [Drawn, Drawn]);
/** A shot's filmstrip frame at one of its ends. */
export function endOf(s: Span | undefined, last: boolean): Drawn | undefined {
  const f = s && get().footage[s.clip.source],
    flat = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 };
  if (!s || !f) return undefined;
  if (f.still) {
    const i = strip(f.url);
    return i.complete && i.naturalWidth ? [i, [i.naturalWidth, i.naturalHeight], flat, {}] : undefined;
  }
  const c = f.strip ? cell(f, sourceAt(s.clip, last ? Math.max(0, s.ms - 40) : 0) / 1000) : undefined;
  return c && [c, [c.width, c.height], flat, {}];
}
/** The cut nearest to a moment, as the number of the shot before it. */
export function cutNear(edit: Edit, ms: number): number {
  const all = spans(edit);
  let best = -1,
    far = Infinity;
  for (let i = 0; i + 1 < all.length; i++) {
    const d = Math.abs(all[i]!.end - ms);
    if (d < far) {
      far = d;
      best = i;
    }
  }
  return best;
}

/** Puts a transition on the cut nearest to `ms`, with the sounds that belong to it, in place of the one that was there. */
export function join(id: string, ms = time.get()) {
  const s = get(),
    edit = s.project.edit,
    i = cutNear(edit, ms),
    move = s.moves.find((m) => m.id === id);
  if (i < 0 || !move) return set({ flash: "It needs two shots to go between" });
  const shot = spans(edit)[i]!,
    was = edit.transitions?.find((t) => t.after === shot.clip.id),
    had = new Set([...(edit.transitions ?? []), ...(edit.sounds ?? [])].map((x) => x.id));
  let n = 1;
  while (had.has(`join-${n}`)) n++;
  const cut = Math.round(shot.end),
    commands = [
      ...(was ? part(edit, was.id) : []),
      { do: "add", list: "transitions", item: { id: `join-${n}`, after: shot.clip.id, transition: id, ms: move.ms } },
      ...move.sounds.map((x, k) => ({
        do: "add",
        list: "sounds",
        item: {
          id: `join-${n}-s${k + 1}`,
          sound: x.sound,
          at: Math.max(0, cut + x.offset_ms),
          ...(x.gain_db !== undefined && { gain_db: x.gain_db }),
        },
      })),
    ] as Command[];
  if (change(`Joined two shots with ${move.name}`, commands)) {
    set({ sel: `transitions/join-${n}`, playing: false });
    time.set(cut);
  }
}

export function Tile({
  move,
  a,
  b,
  params,
  big = 1,
}: {
  move: Move;
  big?: number;
  a: Span | undefined;
  b: Span | undefined;
  params?: Record<string, unknown>;
}) {
  const out = useRef<HTMLCanvasElement>(null),
    [over, hover] = useState(false),
    footage = use((s) => s.footage);
  useEffect(() => {
    let id = 0,
      tries = 0;
    const began = performance.now(),
      long = Math.max(700, move.ms * 1.6),
      rest = 420;
    const go = () => {
      // At rest it shows the moment that tells it apart, on two plain shapes. Under the hand it runs on your own two shots, slower than in the film.
      if (!over && big === 1) {
        const [x, y] = drawn();
        draw(out.current!, move, best(move, x, y), x, y, params);
        return;
      }
      const from = endOf(a, true),
        to = endOf(b, false);
      if (!from || !to) {
        if (tries++ < 120) id = requestAnimationFrame(go);
        return;
      }
      if (!over) {
        draw(out.current!, move, best(move, from, to), from, to, params);
        return;
      }
      const t = (performance.now() - began) % (long + rest);
      draw(out.current!, move, Math.max(0.001, Math.min(0.999, t / long)), from, to, params);
      id = requestAnimationFrame(go);
    };
    id = requestAnimationFrame(go);
    return () => cancelAnimationFrame(id);
  }, [move, a, b, over, footage, params]);
  return <canvas ref={out} width={W * big} height={H * big} onPointerEnter={() => hover(true)} onPointerLeave={() => hover(false)} />;
}

export function Moves({ find }: { find: string }) {
  const moves = use((s) => s.moves),
    edit = use((s) => s.project.edit),
    [at, move] = useState(() => cutNear(get().project.edit, time.get()));
  useEffect(
    () =>
      time.watch((ms) => {
        if (!get().playing) move(cutNear(get().project.edit, ms));
      }),
    [edit],
  );
  const all = useMemo(() => spans(edit), [edit]),
    a = all[at],
    b = all[at + 1],
    q = find.trim().toLowerCase();
  const rows = moves.filter((m) => `${m.name} ${m.use}`.toLowerCase().includes(q));
  if (!a || !b) return <p className="empty">Put two shots on the timeline first.</p>;
  return (
    <ul className="bin moves">
      {rows.map((m) => (
        <li
          key={m.id}
          draggable
          title={m.use}
          onDragStart={(e) => {
            e.dataTransfer.setData("text/move", m.id);
            e.dataTransfer.effectAllowed = "copy";
          }}
          onDoubleClick={() => join(m.id)}
        >
          <button
            className="thumb"
            aria-label={`${m.name}. ${m.use}`}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                join(m.id);
              }
            }}
          >
            <Tile move={m} a={a} b={b} />
          </button>
          <button className="add" aria-label={`Put in ${m.name}`} title="Put it on the nearest cut" onClick={() => join(m.id)}>
            <Icon name="plus" size={14} />
          </button>
          <p>
            <span>{m.name.replace(/^hj /, "")}</span>
          </p>
        </li>
      ))}
    </ul>
  );
}
