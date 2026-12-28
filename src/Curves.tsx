// The shot, unfolded: its speed and its moves as curves, right under the frames they act on.
import { useEffect, useRef, useState } from "react";
import type { Command } from "../core/index.ts";
import { begin, change, commit, get, preview, time, touched, use } from "./store.ts";
import { curveOf, isRows, sample, speedAt, type Row, type Span } from "./time.ts";
import { drag, GUTTER } from "./Timeline.tsx";

const HIGH = 46,
  PAD = 10;
interface Line {
  k: "speed" | "scale" | "x" | "y" | "rotate" | "opacity";
  name: string;
  rest: number;
  least: number;
  show: (v: number) => string;
}
const LINES: Line[] = [
  { k: "speed", name: "Speed", rest: 1, least: 1, show: (v) => `${v.toFixed(2).replace(/0$/, "")}×` },
  { k: "scale", name: "Scale", rest: 1, least: 0.2, show: (v) => `${Math.round(v * 100)}%` },
  { k: "x", name: "Position X", rest: 0, least: 0.08, show: (v) => String(Math.round(v * get().project.edit.canvas.w)) },
  { k: "y", name: "Position Y", rest: 0, least: 0.08, show: (v) => String(Math.round(v * get().project.edit.canvas.h)) },
  { k: "rotate", name: "Rotation", rest: 0, least: 8, show: (v) => `${v.toFixed(1)}°` },
  { k: "opacity", name: "Opacity", rest: 1, least: 0.5, show: (v) => `${Math.round(v * 100)}%` },
];

export function Curves({ shot, px }: { shot: Span; px: number }) {
  const keys = (shot.clip.keys ?? {}) as Record<string, unknown>,
    claude = use((s) => touched(s, `clips/${shot.clip.id}`).join(" ")).split(" ");
  const lines = LINES.filter((l) => l.k === "speed" || l.k === "scale" || (isRows(keys[l.k]) && (keys[l.k] as Row[]).length > 1));
  return (
    <div className="curves">
      {lines.map((l) => (
        <Curve key={l.k} byClaude={claude.includes(l.k) || (l.k !== "speed" && claude.includes("keys"))} line={l} shot={shot} px={px} />
      ))}
      <i className="fold" style={{ left: GUTTER + shot.start * px, width: shot.ms * px - 2 }} />
    </div>
  );
}

function Curve({ byClaude, line, shot, px }: { byClaude: boolean; line: Line; shot: Span; px: number }) {
  const { clip, ms } = shot,
    all = (clip.keys ?? {}) as Record<string, unknown>,
    rows = line.k === "speed" ? [] : isRows(all[line.k]) ? (all[line.k] as Row[]) : [],
    [at, pick] = useState<number>();
  const w = ms * px - 2,
    n = Math.max(2, Math.round(w / 3)),
    speed = line.k === "speed",
    value = (t: number) => (speed ? speedAt(clip, t) : sample(rows, t, line.rest));
  const ramp = speed && Array.isArray(clip.speed) ? (clip.speed as [number, number][]) : undefined;
  const seen = Array.from({ length: n + 1 }, (_, i) => value((i / n) * ms)),
    low0 = Math.min(...seen, line.rest),
    high0 = Math.max(...seen, line.rest),
    more = Math.max(0, line.least - (high0 - low0)) / 2,
    low = low0 - more,
    high = high0 + more;
  const y = (v: number) => PAD + (1 - (v - low) / (high - low)) * (HIGH - PAD * 2),
    path = seen.map((v, i) => `${i ? "L" : "M"}${((i / n) * w).toFixed(1)} ${y(v).toFixed(2)}`).join("");
  const put = (next: Row[]): Command[] => [
    { do: "set", at: `clips/${clip.id}`, values: { keys: { ...all, [line.k]: next } } } as unknown as Command,
  ];
  const beside = shot.start * px > 126; // The name stands next to its curve, on the side that has room.
  const unit = (high - low) / (HIGH - PAD * 2);
  const move = (i: number) => (e: React.PointerEvent) => {
    pick(i);
    begin();
    const was = rows[i]!;
    drag(
      e,
      (dx, dy) => {
        const t =
          i === 0
            ? 0
            : Math.round(
                Math.max(
                  rows[i - 1]![0] + 20,
                  Math.min((rows[i + 1]?.[0] ?? Math.round(ms) + 1) - 20 + (rows[i + 1] ? 0 : 19), was[0] + dx / px),
                ),
              );
        preview(put(rows.map((r, n) => (n === i ? ([t, Number((was[1] - dy * unit).toFixed(4)), ...r.slice(2)] as Row) : r))));
      },
      () => commit(`Moved a ${line.name.toLowerCase()} key`),
    );
  };
  /** The two handles of the move into key `i`, as in any curve editor. */
  const bend = (i: number, end: 0 | 1) => (e: React.PointerEvent) => {
    begin();
    const a = rows[i - 1]!,
      b = rows[i]!,
      was = [...curveOf(b[2])] as number[],
      long = (b[0] - a[0]) * px,
      tall = (b[1] - a[1]) / unit;
    drag(
      e,
      (dx, dy) => {
        const c = [...was];
        c[end * 2] = Number(Math.max(0, Math.min(1, was[end * 2]! + dx / long)).toFixed(3));
        if (Math.abs(tall) > 1) c[end * 2 + 1] = Number((was[end * 2 + 1]! - dy / tall).toFixed(3));
        preview(put(rows.map((r, n) => (n === i ? [r[0], r[1], c] : r))));
      },
      () => commit(`Bent the ${line.name.toLowerCase()} curve`),
    );
  };
  const ramped = (i: number) => (e: React.PointerEvent) => {
    begin();
    const was = ramp![i]!;
    drag(
      e,
      (_dx, dy) =>
        preview([
          {
            do: "set",
            at: `clips/${clip.id}`,
            values: {
              speed: ramp!.map((r, n) => (n === i ? [r[0], Number(Math.max(0.1, Math.min(8, was[1] - dy * unit)).toFixed(2))] : r)),
            },
          } as unknown as Command,
        ]),
      () => commit("Changed the speed curve"),
    );
  };
  const add = (e: React.MouseEvent) => {
    if (speed) return;
    const t = Math.round((e.nativeEvent as MouseEvent).offsetX / px);
    change(
      `Keyed ${line.name.toLowerCase()}`,
      put(
        [...(rows.length ? rows : [[0, line.rest] as Row]), [t, Number(value(t).toFixed(4)), "in-out"] as Row].sort((a, b) => a[0] - b[0]),
      ),
    );
  };
  const places = ramp
    ? (() => {
        let t = 0;
        const l = clip.out - clip.in;
        return ramp.map((r, i) => {
          if (i) {
            const [s0, v0] = ramp[i - 1]!,
              [s1, v1] = r;
            t += (s1 - s0) * l * (Math.abs(v1 - v0) < 1e-9 ? 1 / v0 : Math.log(v1 / v0) / (v1 - v0));
          }
          return t;
        });
      })()
    : [];
  return (
    <div className="lane curve" data-claude={byClaude}>
      <div className="gut" />
      <div className="track">
        <p className="tag" style={beside ? { left: shot.start * px - 122 } : { left: shot.end * px + 14, textAlign: "left" }}>
          <span>{line.name}</span>
          <Now shot={shot} value={value} show={line.show} />
        </p>
        <svg
          width={w}
          height={HIGH}
          style={{ transform: `translateX(${shot.start * px}px)` }}
          onDoubleClick={add}
          aria-label={`${line.name} curve`}
        >
          <path d={`${path}L${w} ${y(line.rest)}L0 ${y(line.rest)}Z`} className="under" />
          <line className="rest" x1="0" x2={w} y1={y(line.rest)} y2={y(line.rest)} />
          <path d={path} className="ink" />
          {rows.map((b, i) => {
            const a = rows[i - 1];
            if (!a || (at !== i && at !== i - 1) || a[1] === b[1]) return null;
            const [x1, y1, x2, y2] = curveOf(b[2]),
              X = (u: number) => (a[0] + (b[0] - a[0]) * u) * px,
              Y = (u: number) => y(a[1] + (b[1] - a[1]) * u);
            return (
              <g key={`h${i}`} className="bend">
                <line x1={X(0)} y1={Y(0)} x2={X(x1)} y2={Y(y1)} />
                <line x1={X(1)} y1={Y(1)} x2={X(x2)} y2={Y(y2)} />
                <circle cx={X(x1)} cy={Y(y1)} r="3.500" onPointerDown={bend(i, 0)} />
                <circle cx={X(x2)} cy={Y(y2)} r="3.500" onPointerDown={bend(i, 1)} />
              </g>
            );
          })}
          {rows.map((r, i) => (
            <g
              key={i}
              className="dot"
              data-on={at === i}
              transform={`translate(${Math.max(5, Math.min(w - 5, r[0] * px))} ${y(r[1])})`}
              onPointerDown={move(i)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (rows.length > 1)
                  change("Took out a key", put(rows.filter((_, n) => n !== i).map((x, n) => (n ? x : ([0, x[1]] as Row)))));
              }}
            >
              <circle r="10" />
              <path d="M0-5L5 0 0 5-5 0z" />
            </g>
          ))}
          {ramp?.map((r, i) => (
            <g
              key={i}
              className="dot"
              transform={`translate(${Math.max(5, Math.min(w - 5, places[i]! * px))} ${y(r[1])})`}
              onPointerDown={ramped(i)}
            >
              <circle r="10" />
              <path d="M0-5L5 0 0 5-5 0z" />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
function Now({ shot, value, show }: { shot: Span; value: (t: number) => number; show: (v: number) => string }) {
  const out = useRef<HTMLOutputElement>(null);
  useEffect(
    () =>
      time.watch((t) => {
        if (out.current) out.current.textContent = show(value(Math.max(0, Math.min(shot.ms, t - shot.start))));
      }),
    [shot, value, show],
  );
  return <output ref={out} />;
}
