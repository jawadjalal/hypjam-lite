// Ready colour, each one shown on the picture you are looking at. A look is only a set of the same numbers the sliders change, so it can be bent afterwards.
import { useEffect, useRef } from "react";
import type { Command } from "../core/index.ts";
import { graded } from "./Moves.tsx";
import { cell, strip } from "./player.ts";
import type { Drawn, Grade } from "./picture.ts";
import { change, get, picked, clipAt, time, use } from "./store.ts";
import { sourceAt } from "./time.ts";

export const LOOKS: [name: string, grade: Grade][] = [
  ["As shot", {}],
  ["Punch", { contrast: 1.2, saturation: 1.22, shadows: -10, highlights: 8 }],
  ["Film", { contrast: 1.06, saturation: 0.88, temp: 10, lift: [0.035, 0.028, 0.022], highlights: -14 }],
  ["Faded", { contrast: 0.88, saturation: 0.74, lift: 0.075, highlights: -18 }],
  ["Golden", { temp: 38, tint: 6, exposure: 0.08, saturation: 1.08, contrast: 1.05 }],
  ["Cold", { temp: -34, tint: -4, saturation: 0.86, contrast: 1.08 }],
  ["Blockbuster", { contrast: 1.16, saturation: 1.08, lift: [-0.03, 0.008, 0.035], gain: [1.08, 1, 0.92] }],
  ["Night", { exposure: -0.55, temp: -30, saturation: 0.72, contrast: 1.12, lift: [-0.01, 0.004, 0.03] }],
  ["Silver", { saturation: 0, contrast: 1.18, shadows: -8 }],
];

const same = (a: Grade, b: Grade) => {
  const flat = (g: Grade) => JSON.stringify(Object.entries(g).sort(([x], [y]) => (x < y ? -1 : 1)));
  return flat(a) === flat(b);
};
/** The frame of the picked shot under the playhead, as it was filmed. */
function plain(): Drawn | undefined {
  const s = get(),
    ms = time.get(),
    shot = picked(s) ?? clipAt(s.project.edit, ms),
    f = shot && s.footage[shot.clip.source],
    flat = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 };
  if (!shot || !f) return undefined;
  if (f.still) {
    const i = strip(f.url);
    return i.complete && i.naturalWidth ? [i, [i.naturalWidth, i.naturalHeight], flat, {}] : undefined;
  }
  const into = ms >= shot.start && ms < shot.end ? ms - shot.start : shot.ms / 2,
    c = f.strip ? cell(f, sourceAt(shot.clip, into) / 1000) : undefined;
  return c && [c, [c.width, c.height], flat, {}];
}

const W = 160,
  H = 100;
export function Looks({ grade, put }: { grade: Grade; put: (g: Record<string, unknown>) => Command[] }) {
  const box = useRef<HTMLDivElement>(null),
    sel = use((s) => s.sel),
    footage = use((s) => s.footage);
  useEffect(() => {
    let timer = 0,
      tries = 0,
      was: unknown;
    const draw = () => {
      const from = plain();
      if (!from) {
        if (tries++ < 40) timer = window.setTimeout(draw, 80);
        return;
      }
      if (from[0] === was) return;
      was = from[0];
      box.current?.querySelectorAll("canvas").forEach((c, i) => graded(c, [from[0], from[1], from[2], LOOKS[i]![1]]));
    };
    // While it plays the tiles rest, and they follow once it stops.
    const stop = time.watch(() => {
      if (get().playing) return;
      clearTimeout(timer);
      timer = window.setTimeout(draw, 120);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [sel, footage]);
  return (
    <div className="looks" role="radiogroup" aria-label="Looks" ref={box}>
      {LOOKS.map(([name, g]) => (
        <button
          key={name}
          className="look"
          role="radio"
          aria-checked={same(grade, g)}
          onClick={() => {
            if (!same(grade, g)) change(name === "As shot" ? "Took the look off" : `Gave it the ${name} look`, put({ ...g }));
          }}
        >
          <canvas width={W} height={H} aria-hidden="true" />
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}
