import { useEffect, useRef, useState } from "react";
import { canvasFor, type Command, type Edit } from "../core/index.ts";
import { Icon, Spark, type IconName } from "./icons.tsx";
import { called } from "./Library.tsx";
import { Film } from "./Timeline.tsx";
import { Tile } from "./Moves.tsx";
import { Arriving, Lettering } from "./Letter.tsx";
import { Many, Song } from "./Many.tsx";
import { Looks } from "./Looks.tsx";
import { part } from "./part.ts";
import type { Grade } from "./picture.ts";
import { ear } from "./sound.ts";
import { begin, change, commit, get, picked, preview, set, time, use, touched, unpin, useEdit, type Note } from "./store.ts";
import { Pauses } from "./Speech.tsx";
import { clock, isRows, long, sample, short, sourceAt, spans, said, speedAt, total, type Clip, type Row, type Span } from "./time.ts";
import { scope } from "./Viewer.tsx";

export const near = (a: number, b: number) => Math.abs(a - b) < 21;
/** The rows of a value with this value at this moment. */
export function withKey(rows: unknown, ms: number, value: number, rest: number): Row[] {
  const had: Row[] = isRows(rows) ? rows : [],
    at = had.findIndex((r) => near(r[0], ms)),
    v = Number(value.toFixed(4));
  if (at >= 0) return had.map((r, i) => (i === at ? ([r[0], v, ...r.slice(2)] as Row) : r));
  return [...(had.length ? had : ms > 40 ? [[0, rest] as Row] : []), [Math.round(ms), v, "in-out"] as Row].sort((a, b) => a[0] - b[0]);
}

interface Drag {
  value: number;
  min: number;
  max: number;
  rest: number;
  step?: number;
  onDrag: (v: number) => Command[];
  why: string;
}
/** A number you change by dragging: across the width it is drawn in, or a fifth as fast with Shift. Double-click for the start value. */
function useDrag({ value, min, max, rest, step = 0.01, onDrag, why }: Drag) {
  const from = useRef<{ x: number; v: number; wide: number; moved: boolean }>(null);
  const clean = (v: number) => Number((Math.round(Math.max(min, Math.min(max, v)) / step) * step).toFixed(4)),
    once = (v: number) => change(why, onDrag(clean(v)));
  return {
    once,
    hold: {
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, v: value, wide: e.currentTarget.querySelector(".rail")?.clientWidth || 320, moved: false };
        begin();
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        const f = from.current;
        if (!f) return;
        const dx = e.clientX - f.x;
        if (!f.moved && Math.abs(dx) < 3) return;
        f.moved = true;
        preview(onDrag(clean(f.v + ((dx * (e.shiftKey ? 0.2 : 1)) / f.wide) * (max - min))));
      },
      onPointerUp: () => {
        from.current = null;
        commit(why);
      },
      onDoubleClick: () => once(rest),
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        const way = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
        if (way) {
          e.preventDefault();
          e.stopPropagation();
          once(value + way * step * (e.shiftKey ? 10 : 1));
        }
      },
    },
  };
}

/** The number in "106%" or "+0.29", to type over. What is typed is read back on the same scale as it is shown. */
const read = (shown: string) => Number(shown.replace(/[^\d.-]/g, ""));
type Keyed = "none" | "some" | "here";
interface RowProps extends Drag {
  label: string;
  show?: (v: number) => string;
  keyed?: Keyed;
  onKey?: () => void;
  byClaude?: boolean;
  mark?: React.ReactNode;
  paint?: string;
}
/** A value with an end to it is a line with a handle on it, filled from where the value starts. One without an end, such as a position, is a field with its sign in front (`mark`). Either way the whole of it can be dragged. */
export function SlideRow({ label, show = (v) => v.toFixed(2), keyed, onKey, byClaude, mark, paint, ...d }: RowProps) {
  const { value, min, max, rest } = d,
    { once, hold } = useDrag(d),
    [typing, type] = useState(false);
  // Something that can go both ways starts at its nought. Something that only grows starts at its least.
  const share = (v: number) => Math.max(0, Math.min(1, (v - min) / (max - min))),
    r = share(rest),
    from = Math.abs(r - 0.5) < 0.02 ? 0.5 : min < 0 && rest === 0 ? r : 0,
    to = share(value),
    changed = Math.abs(value - rest) > 1e-6;
  const said = show(value).replace("-", "\u2212"),
    box = `${label} value`,
    pct = (v: number) => `${(v * 100).toFixed(2)}%`;
  return (
    <div
      className={mark ? "field" : "row"}
      data-row={label}
      data-claude={byClaude && changed}
      data-changed={changed}
      data-typing={typing}
      title={mark ? label : undefined}
    >
      <div
        className="slide"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={show(value)}
        {...hold}
      >
        {mark ? (
          <i className="sign">{mark}</i>
        ) : (
          <>
            <span>
              {label}
              {byClaude && changed && <i className="touch" title="Claude changed this" />}
            </span>
            <i className="line" aria-hidden="true">
              {from > 0 && <i className="middle" style={{ left: pct(from) }} />}
              <i className="rail" style={{ background: paint && `linear-gradient(90deg, ${paint})` }}>
                {!paint && <i className="fill" style={{ left: pct(Math.min(from, to)), right: pct(1 - Math.max(from, to)) }} />}
              </i>
              <i className="knob" style={{ left: pct(to) }} />
            </i>
          </>
        )}
      </div>
      {typing ? (
        <input
          autoFocus
          defaultValue={read(show(value))}
          aria-label={box}
          onFocus={(e) => e.target.select()}
          onBlur={() => type(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
              const v = read(e.currentTarget.value),
                low = read(show(min)),
                high = read(show(max));
              if (e.currentTarget.value.trim() && Number.isFinite(v)) once(min + ((v - low) / (high - low)) * (max - min));
              type(false);
            }
            if (e.key === "Escape") type(false);
          }}
        />
      ) : (
        <button className="value" tabIndex={-1} aria-label={`Type the ${label.toLowerCase()}`} onClick={() => type(true)}>
          {said}
        </button>
      )}
      {onKey && (
        <button
          className="key"
          data-key={keyed}
          title={keyed === "here" ? "Take out this key" : "Key it here"}
          aria-label={keyed === "here" ? `Take out the ${label} key` : `Key ${label} here`}
          onClick={onKey}
        >
          <Icon name="key" size={12} />
        </button>
      )}
    </div>
  );
}
const folded = new Map<string, boolean>([["Fine tuning", true]]);
/** One group of settings. Press its name to fold it away; it stays folded for the next thing you pick. */
export function Part({
  name,
  bare,
  children,
  extra,
}: {
  name: string;
  /** the page is already called this */ bare?: boolean;
  children: React.ReactNode;
  extra?: React.ReactNode;
}) {
  const [, redraw] = useState(0),
    shut = folded.get(name) ?? false;
  if (bare)
    return (
      <section className="part bare" data-part={name}>
        {extra && <div className="again">{extra}</div>}
        {children}
      </section>
    );
  return (
    <section className="part" data-part={name} data-shut={shut}>
      <header>
        <h3>
          <button
            aria-expanded={!shut}
            onClick={() => {
              folded.set(name, !shut);
              redraw((n) => n + 1);
            }}
          >
            {name}
            <Icon name="chevron" size={12} />
          </button>
        </h3>
        {!shut && extra}
      </header>
      {!shut && children}
    </section>
  );
}
/** On or off. The word is part of the switch, so either can be pressed. */
export function Switch({ label, on, flip }: { label: string; on: boolean; flip: () => void }) {
  return (
    <button className="switch-row" role="switch" aria-checked={on} onClick={flip}>
      <span>{label}</span>
      <i className="flip">
        <i />
      </i>
    </button>
  );
}
const turned = new Map<string, string>();
/** The settings of one thing, a page at a time, so that a page is short enough to see whole. The page you were on stays for the next thing of its kind. */
function Pages({ of, all }: { of: string; all: { name: string; icon: IconName; used?: boolean; body: React.ReactNode }[] }) {
  const [, redraw] = useState(0),
    k = Math.max(
      0,
      all.findIndex((p) => p.name === turned.get(of)),
    ),
    go = (i: number) => {
      turned.set(of, all[i]!.name);
      redraw((n) => n + 1);
    };
  if (all.length < 2) return <>{all[0]?.body}</>;
  return (
    <>
      <div
        className="pages"
        role="tablist"
        data-many={all.length > 3}
        style={{ "--n": all.length, "--k": k } as React.CSSProperties}
        onKeyDown={(e) => {
          const way = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (way) {
            e.stopPropagation();
            e.preventDefault();
            const i = (k + way + all.length) % all.length;
            go(i);
            (e.currentTarget.children[i + 1] as HTMLElement).focus();
          }
        }}
      >
        <i aria-hidden="true" />
        {all.map((p, i) => (
          <button key={p.name} role="tab" aria-selected={i === k} tabIndex={i === k ? 0 : -1} data-used={p.used} onClick={() => go(i)}>
            <Icon name={p.icon} size={15} />
            {p.name}
          </button>
        ))}
      </div>
      <div className="page" key={all[k]!.name}>
        {all[k]!.body}
      </div>
    </>
  );
}
/** The playhead inside the panel, in whole frames, so a playing video doesn't redraw it more than it must. */
export function useNow(): number {
  const [t, at] = useState(time.get());
  useEffect(() => time.watch((ms) => at((was) => (get().playing && Math.abs(was - ms) < 120 && ms > was ? was : ms))), []);
  return t;
}

export function Inspector() {
  const s = use((x) => x.sel),
    edit = useEdit(),
    panel = useRef<HTMLDivElement>(null);
  // Something else that is picked shows from its name down.
  useEffect(() => {
    panel.current?.scrollTo(0, 0);
  }, [s]);
  const shot = picked({ ...get(), sel: s, project: { ...get().project, edit } }),
    [list, id] = (s ?? "").split("/");
  const lay = list === "over" ? edit.over?.find((x) => x.id === id) : undefined,
    laid = lay && { clip: lay, start: lay.at, ms: long(lay, edit.canvas.fps), end: lay.at + long(lay, edit.canvas.fps) };
  const scene = list === "titles" ? edit.titles?.find((x) => x.id === id) : undefined;
  const sound = list === "sounds" ? edit.sounds?.find((x) => x.id === id) : undefined;
  const seam = list === "transitions" ? edit.transitions?.find((x) => x.id === id) : undefined;
  const open = use((x) => x.notes.find((n) => n.id === x.note && n.text));
  const also = use((x) => x.also);
  if (open)
    return (
      <div className="inspector">
        <Said note={open} />
      </div>
    );
  return (
    <div className="inspector" ref={panel}>
      {also.length ? (
        <Many edit={edit} items={[s!, ...also]} />
      ) : s === "music" && edit.music ? (
        <Song edit={edit} />
      ) : shot ? (
        <Shot shot={shot} edit={edit} />
      ) : laid ? (
        <Shot shot={laid} edit={edit} over />
      ) : scene ? (
        <Title key={scene.id} scene={scene} edit={edit} />
      ) : sound ? (
        <Heard sound={sound} />
      ) : seam ? (
        <Joined t={seam} edit={edit} />
      ) : (
        <Whole edit={edit} />
      )}
    </div>
  );
}

const FRAME = [
  { k: "scale", label: "Scale", mark: "Scale", min: 0.5, max: 2.5, rest: 1, show: (v: number) => `${Math.round(v * 100)}%` },
  {
    k: "x",
    label: "Position X",
    mark: "X",
    min: -0.5,
    max: 0.5,
    rest: 0,
    step: 0.0005,
    show: (v: number) => String(Math.round(v * get().project.edit.canvas.w)),
  },
  { k: "rotate", label: "Rotation", mark: "Rotate", min: -45, max: 45, rest: 0, step: 0.1, show: (v: number) => `${v.toFixed(1)}°` },
  {
    k: "y",
    label: "Position Y",
    mark: "Y",
    min: -0.5,
    max: 0.5,
    rest: 0,
    step: 0.0005,
    show: (v: number) => String(Math.round(v * get().project.edit.canvas.h)),
  },
  { k: "opacity", label: "Opacity", mark: undefined, min: 0, max: 1, rest: 1, show: (v: number) => `${Math.round(v * 100)}%` },
] as const;
const X = FRAME[1],
  Y = FRAME[3];

function Shot({ shot, edit, over }: { shot: Span; edit: Edit; over?: boolean }) {
  const t = useNow(),
    c: Clip = shot.clip,
    into = Math.max(0, Math.min(shot.ms, t - shot.start)),
    keys = (c.keys ?? {}) as Record<string, unknown>,
    at = `${over ? "over" : "clips"}/${c.id}`;
  const name = use((s) => s.footage[c.source]?.name ?? c.source),
    open = use((s) => s.open === c.id),
    claude = use((s) => touched(s, at).join(" ")).split(" ");
  const put = (k: string, rows: Row[] | undefined): Command[] => {
    const next = { ...keys, [k]: rows };
    if (!rows) delete next[k];
    return [{ do: "set", at, values: { keys: Object.keys(next).length ? next : null } } as unknown as Command];
  };
  const speed = typeof c.speed === "number" ? c.speed : c.speed ? undefined : 1;
  const about = use((s) => s.footage[c.source]),
    db = c.gain_db ?? 0;
  return (
    <>
      <header className="who pictured">
        {about && (
          <i className="face">
            <Film clip={c} ms={shot.ms} width={64} height={48} about={about} />
          </i>
        )}
        <div>
          <h2>
            <span>{name}</span>
          </h2>
          <p>
            {over ? "Over the others" : `Shot ${edit.clips.indexOf(c) + 1}`}
            <span>{short(shot.ms)}</span>
          </p>
        </div>
      </header>
      <Pages
        of="shot"
        all={[
          {
            name: "Frame",
            icon: "scale",
            used: !!c.keys || !!c.speed,
            body: (
              <>
                <Part name="Position" bare>
                  <div className="fields">
                    {FRAME.map(({ k, ...f }) => {
                      const rows = keys[k],
                        moving = isRows(rows) && rows.length > 1,
                        here = isRows(rows) && rows.length > 1 && rows.some((r) => near(r[0], into));
                      return (
                        <SlideRow
                          key={k}
                          {...f}
                          value={sample(rows, into, f.rest)}
                          why={`Changed ${f.label.toLowerCase()}`}
                          keyed={here ? "here" : moving ? "some" : "none"}
                          onDrag={(v) => put(k, moving ? withKey(rows, into, v, f.rest) : [[0, v]])}
                          onKey={() => {
                            const left = isRows(rows) ? rows.filter((r) => !near(r[0], into)) : [];
                            change(
                              here ? `Took out a ${f.label.toLowerCase()} key` : `Keyed ${f.label.toLowerCase()}`,
                              put(
                                k,
                                here
                                  ? left.length > 1
                                    ? left
                                    : left.length
                                      ? [[0, left[0]![1]]]
                                      : undefined
                                  : withKey(rows, into, sample(rows, into, f.rest), f.rest),
                              ),
                            );
                            if (!over) set({ open: c.id });
                          }}
                        />
                      );
                    })}
                  </div>
                </Part>
                <Part
                  name="Speed"
                  extra={
                    <>
                      {speed === undefined && (
                        <button
                          className="quiet small"
                          title="Make it one speed"
                          aria-label="Make it one speed"
                          onClick={() => change("Set one speed", [{ do: "set", at, values: { speed: null } }])}
                        >
                          <Icon name="reset" size={14} />
                        </button>
                      )}
                      {!over && (
                        <button
                          className="quiet small"
                          title={open ? "Fold the curves" : "Open the curves"}
                          aria-label="Curves"
                          aria-pressed={open}
                          onClick={() => set({ open: open ? undefined : c.id })}
                        >
                          <Icon name="curve" size={14} />
                        </button>
                      )}
                    </>
                  }
                >
                  {speed === undefined ? (
                    <Ramp shot={shot} into={into} byClaude={claude.includes("speed")} />
                  ) : (
                    <SlideRow
                      label="Rate"
                      value={speed}
                      min={0.1}
                      max={4}
                      rest={1}
                      step={0.05}
                      show={(v) => `${v.toFixed(2)}×`}
                      why="Changed the speed"
                      onDrag={(v) => [{ do: "set", at, values: { speed: v === 1 ? null : v } }]}
                    />
                  )}
                </Part>
                {!over && about?.heard && (
                  <Part name="Sound">
                    <SlideRow
                      label="Volume"
                      value={db}
                      min={-60}
                      max={12}
                      rest={0}
                      step={0.5}
                      show={(v) => (v <= -60 ? "Silent" : `${v > 0 ? "+" : ""}${v} dB`)}
                      why="Changed the shot's volume"
                      onDrag={(v) => [{ do: "set", at, values: { gain_db: v || null } }]}
                    />
                    <Switch
                      label="Heard"
                      on={db > -60}
                      flip={() =>
                        change(db > -60 ? "Silenced the shot" : "Let the shot be heard", [
                          { do: "set", at, values: { gain_db: db > -60 ? -60 : null } },
                        ])
                      }
                    />
                  </Part>
                )}
              </>
            ),
          },
          {
            name: "Colour",
            icon: "colour",
            used: !!c.grade,
            body: (
              <Colour
                bare
                claude={claude.includes("grade")}
                grade={c.grade ?? {}}
                put={(g) => [{ do: "set", at, values: { grade: Object.keys(g).length ? g : null } } as unknown as Command]}
              />
            ),
          },
        ]}
      />
    </>
  );
}

/** How the speed runs along the shot, with where you are on it. Drag along it to look through the shot. */
function Ramp({ shot, into, byClaude }: { shot: Span; into: number; byClaude: boolean }) {
  const W = 260,
    H = 56,
    seen = Array.from({ length: 66 }, (_, i) => speedAt(shot.clip, (i / 65) * (shot.ms - 1))),
    top = Math.max(1.2, ...seen),
    y = (v: number) => H - 3 - (v / top) * (H - 12),
    now = speedAt(shot.clip, Math.min(into, shot.ms - 1)),
    x = (into / shot.ms) * 100;
  const line = seen.map((v, i) => `${i ? "L" : "M"}${((i / 65) * W).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  // Speed lines: one for every equal piece of footage, so where it runs fast they crowd together and where it is slow the paper shows.
  const steps = Array.from({ length: 261 }, (_, i) => sourceAt(shot.clip, (i / 260) * shot.ms)),
    piece = (steps[260]! - steps[0]!) / 46;
  let passed = 0;
  const swift = steps
    .map((v, i) => {
      const n = Math.floor((v - steps[0]!) / piece);
      if (n <= passed) return "";
      passed = n;
      return `M${i} ${H}V${(y(speedAt(shot.clip, Math.min((i / 260) * shot.ms, shot.ms - 1))) + 1).toFixed(1)}`;
    })
    .join("");
  const go = (e: React.PointerEvent<HTMLElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    set({ playing: false });
    time.set(shot.start + Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * (shot.ms - 1));
  };
  return (
    <div
      className="ramp"
      data-claude={byClaude}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        go(e);
      }}
      onPointerMove={(e) => {
        if (e.buttons) go(e);
      }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <path className="even" d={`M0 ${y(1)}H${W}`} />
        <path className="lines" d={swift} />
        <path className="ink" d={line} />
      </svg>
      <i className="here" style={{ left: `${x}%` }} />
      <i className="dot" style={{ left: `${x}%`, top: `${(y(now) / H) * 100}%` }} />
      <output data-side={x > 74 ? "left" : "right"} style={{ left: `${x}%` }}>
        {now.toFixed(2)}×
      </output>
    </div>
  );
}

const signed = (v: number) => `${v > 0 ? "+" : ""}${v}`;
export const TONES = [
  { k: "exposure", label: "Exposure", min: -2, max: 2, rest: 0, show: (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}` },
  { k: "contrast", label: "Contrast", min: 0.5, max: 1.5, rest: 1, show: (v: number) => signed(Math.round((v - 1) * 100)) },
  { k: "highlights", label: "Highlights", min: -100, max: 100, rest: 0, step: 1, show: signed },
  { k: "shadows", label: "Shadows", min: -100, max: 100, rest: 0, step: 1, show: signed },
  { k: "temp", label: "Temperature", min: -100, max: 100, rest: 0, step: 1, show: signed, paint: "#5f7fae, #6b6b6e, #b08d55" },
  { k: "tint", label: "Tint", min: -100, max: 100, rest: 0, step: 1, show: signed, paint: "#5f9273, #6b6b6e, #a06c9b" },
  {
    k: "saturation",
    label: "Saturation",
    min: 0,
    max: 2,
    rest: 1,
    show: (v: number) => `${Math.round(v * 100)}%`,
    paint: "#555558, #77777a 30%, #b0675a",
  },
] as const;
/** The four that most pictures need. The others wait under "Fine tuning". */
const EASY = TONES.filter((t) => ["exposure", "contrast", "temp", "saturation"].includes(t.k));
const WHEELS = [
  { k: "lift", label: "Lift", rest: 0, reach: 0.18 },
  { k: "gamma", label: "Gamma", rest: 1, reach: 0.4 },
  { k: "gain", label: "Gain", rest: 1, reach: 0.3 },
] as const;

function Colour({
  claude,
  bare,
  grade,
  put,
}: {
  claude?: boolean;
  bare?: boolean;
  grade: Grade;
  put: (g: Record<string, unknown>) => Command[];
}) {
  const next = (k: string, v: unknown, rest?: unknown) => {
    const g: Record<string, unknown> = { ...grade, [k]: v };
    if (v === rest || v === undefined) delete g[k];
    return put(g);
  };
  const tone = (t: (typeof TONES)[number]) => ({
    ...t,
    value: grade[t.k] ?? t.rest,
    why: `Changed ${t.label.toLowerCase()}`,
    onDrag: (v: number) => next(t.k, v, t.rest),
  });
  return (
    <Part name="Colour" bare={bare}>
      <Looks grade={grade} put={put} />
      <div className="kin">
        {EASY.map((t) => (
          <SlideRow key={t.k} byClaude={claude && t.k in grade} {...tone(t)} />
        ))}
      </div>
      <Part name="Fine tuning">
        <div className="light">
          <Scope />
          {([3, 0, 2] as const).map((i) => (
            <Zone key={i} {...tone(TONES[i])} />
          ))}
        </div>
        <div className="wheels">
          {WHEELS.map((w) => (
            <Wheel key={w.k} label={w.label} value={grade[w.k]} rest={w.rest} reach={w.reach} onDrag={(v) => next(w.k, v)} />
          ))}
        </div>
        <div className="kin">
          {TONES.filter((t) => !EASY.includes(t)).map((t) => (
            <SlideRow key={t.k} byClaude={claude && t.k in grade} {...tone(t)} />
          ))}
        </div>
      </Part>
    </Part>
  );
}
/** A third of the graph of light. Pull the dark end, the middle or the bright end sideways and that part of the picture follows. */
function Zone({ label, show, ...d }: Drag & { label: string; show: (v: number) => string }) {
  const { hold } = useDrag(d);
  return (
    <i className="zone" aria-hidden="true" {...hold} onKeyDown={undefined}>
      <b>
        {label}
        <output>{show(d.value).replace("-", "−")}</output>
      </b>
    </i>
  );
}

// A push towards a colour, as red, green and blue that add up to nothing, and back again.
const push = (x: number, y: number) =>
  [0, 120, 240].map((d) => {
    const a = (d * Math.PI) / 180;
    return Number((x * Math.cos(a) + y * Math.sin(a)).toFixed(4));
  });
const pull = ([r = 0, g = 0, b = 0]: number[]) => [(2 * r - g - b) / 3, (g - b) / Math.sqrt(3)] as const;
/** Drag the dot towards a colour, and the line under it for how light that part is. */
function Wheel({
  label,
  value,
  rest,
  reach,
  onDrag,
}: {
  label: string;
  value: number | number[] | undefined;
  rest: number;
  reach: number;
  onDrag: (v: number[] | undefined) => Command[];
}) {
  const parts = (Array.isArray(value) ? value : [value ?? rest, value ?? rest, value ?? rest]).map((v) => (v - rest) / reach),
    level = Number((parts.reduce((a, b) => a + b, 0) / 3).toFixed(3)),
    [x, y] = pull(parts),
    from = useRef<{ x: number; y: number; px: number; py: number }>(null),
    low = label.toLowerCase();
  const to = (x: number, y: number, level: number) => {
    const v = push(x, y).map((p) => Number((rest + (p + level) * reach).toFixed(4)));
    return onDrag(v.every((n) => Math.abs(n - rest) < 1e-4) ? undefined : v);
  };
  const { hold } = useDrag({ value: level, min: -1, max: 1, rest: 0, onDrag: (v) => to(x, y, v), why: `Changed how light the ${low} is` });
  return (
    <div className="wheel">
      <div
        className="dial"
        role="application"
        aria-label={`${label} colour`}
        onDoubleClick={() => change(`Cleared the ${low} colour`, to(0, 0, level))}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = { x: e.clientX, y: e.clientY, px: x, py: y };
          begin();
        }}
        onPointerMove={(e) => {
          const f = from.current;
          if (!f) return;
          const far = e.currentTarget.clientWidth * (e.shiftKey ? 2.1 : 0.42);
          let a = f.px + (e.clientX - f.x) / far,
            b = f.py - (e.clientY - f.y) / far;
          const l = Math.hypot(a, b);
          if (l > 1) {
            a /= l;
            b /= l;
          }
          preview(to(a, b, level));
        }}
        onPointerUp={() => {
          from.current = null;
          commit(`Coloured the ${low}`);
        }}
      >
        <b className="hue" />
        <i data-rest={Math.hypot(x, y) < 0.01} style={{ left: `${50 + x * 40}%`, top: `${50 - y * 40}%` }} />
      </div>
      <div
        className="level slide"
        role="slider"
        tabIndex={0}
        aria-label={`${label} light`}
        aria-valuemin={-1}
        aria-valuemax={1}
        aria-valuenow={level}
        {...hold}
      >
        <i className="rail">
          <i className="fill" style={{ left: `${50 + Math.min(0, level) * 50}%`, right: `${50 - Math.max(0, level) * 50}%` }} />
          <i className="knob" style={{ left: `${50 + level * 50}%` }} />
        </i>
      </div>
      <span>{label}</span>
    </div>
  );
}

/** How much of the picture is dark, middling and light, per colour, read off what is on screen. */
function Scope() {
  const out = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const small = document.createElement("canvas");
    small.width = 128;
    small.height = 72;
    const pen = small.getContext("2d", { willReadFrequently: true })!;
    let last = 0;
    const eased = Array.from({ length: 3 }, () => new Float32Array(64));
    const draw = (film: HTMLCanvasElement) => {
      const now = performance.now(),
        c = out.current;
      if (now - last < 70 || !c?.clientWidth || !film.width) return;
      last = now;
      pen.drawImage(film, 0, 0, 128, 72);
      const d = pen.getImageData(0, 0, 128, 72).data,
        w = (c.width = c.clientWidth * 2),
        h = (c.height = c.clientHeight * 2),
        g = c.getContext("2d")!;
      const n = eased.map(() => new Float32Array(64));
      for (let i = 0; i < d.length; i += 4) {
        for (let k = 0; k < 3; k++) n[k]![d[i + k]! >> 2]!++;
      }
      let most = 1;
      const line = (k: number, close: boolean) => {
        const e = eased[k]!,
          at = (i: number) => h - 2 - Math.min(1, (e[Math.max(0, i - 1)]! + 2 * e[i]! + e[Math.min(63, i + 1)]!) / 4 / most) * (h - 4);
        g.beginPath();
        g.moveTo(0, at(0));
        for (let i = 1; i < 64; i++) {
          const x0 = ((i - 1) / 63) * w,
            x1 = (i / 63) * w;
          g.quadraticCurveTo(x0, at(i - 1), (x0 + x1) / 2, (at(i - 1) + at(i)) / 2);
        }
        g.lineTo(w, at(63));
        if (close) {
          g.lineTo(w, h);
          g.lineTo(0, h);
          g.closePath();
        }
      };
      eased.forEach((e, k) => {
        for (let i = 0; i < 64; i++) e[i] = e[i]! * 0.6 + Math.sqrt(n[k]![i]! / 700) * 0.4;
      });
      // A flat sky would run off the top, so the graph shrinks to fit it. Pure black and pure white may still touch the edge.
      most = Math.max(1, ...eased.flatMap((e) => [...e.subarray(2, 62)]));
      // What all three share is grey. A cast stands out of it as a line of its colour.
      const rgb = getComputedStyle(c).color,
        low = Float32Array.from(eased[0]!, (v, i) => Math.min(v, eased[1]![i]!, eased[2]![i]!));
      eased.push(low);
      line(3, true);
      eased.pop();
      g.globalAlpha = 0.18;
      g.fillStyle = rgb;
      g.fill();
      g.globalAlpha = 0.85;
      ["#c4605c", "#5c9c74", "#6385c4"].forEach((colour, k) => {
        g.strokeStyle = colour;
        g.lineWidth = 2;
        g.lineJoin = "round";
        line(k, false);
        g.stroke();
      });
    };
    scope.seen.add(draw);
    return () => {
      scope.seen.delete(draw);
    };
  }, []);
  return <canvas className="scope" ref={out} aria-label="Histogram" />;
}

const count = (v: number) => String(Math.round(v));
function Title({ scene, edit }: { scene: NonNullable<Edit["titles"]>[number]; edit: Edit }) {
  const p = scene.params,
    at = `titles/${scene.id}`,
    counts = p.text.includes("{count}"),
    shown = counts ? said(p) : p.text;
  const put = (v: Record<string, unknown>) => [{ do: "set", at, values: { params: { ...p, ...v } } } as unknown as Command];
  return (
    <>
      <header className="who">
        <textarea
          aria-label="Words"
          rows={1}
          key={`${scene.id} ${p.text}`}
          defaultValue={shown}
          onFocus={(e) => {
            e.target.value = p.text;
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          onBlur={(e) => {
            const next = e.target.value;
            if (next !== p.text) change("Changed the words", put({ text: next }));
            else e.target.value = shown;
          }}
        />
        <p>
          {short(scene.ms)}
          {counts && <span>Counts up</span>}
        </p>
      </header>
      <Pages
        of="layer"
        all={[
          {
            name: "Type",
            icon: "type",
            body: (
              <>
                <Part name="Type" bare>
                  <Lettering scene={scene} />
                </Part>
                {counts && (
                  <Part name="Count">
                    <SlideRow
                      label="From"
                      value={p.count?.from ?? 0}
                      min={0}
                      max={Math.max(1000, (p.count?.to ?? 100) * 2)}
                      rest={0}
                      step={1}
                      show={count}
                      why="Changed where it counts from"
                      onDrag={(v) => put({ count: { ...p.count, from: v } })}
                    />
                    <SlideRow
                      label="To"
                      value={p.count?.to ?? 100}
                      min={0}
                      max={Math.max(1000, (p.count?.to ?? 100) * 2)}
                      rest={100}
                      step={1}
                      show={count}
                      why="Changed where it counts to"
                      onDrag={(v) => put({ count: { ...p.count, to: v } })}
                    />
                  </Part>
                )}
                <Part name="Position">
                  <div className="fields">
                    <SlideRow
                      label="Position X"
                      mark="X"
                      value={p.x ?? 0}
                      min={-0.5}
                      max={0.5}
                      rest={0}
                      step={0.0005}
                      show={X.show}
                      why="Moved it"
                      onDrag={(v) => put({ x: v })}
                    />
                    <SlideRow
                      label="Position Y"
                      mark="Y"
                      value={p.y ?? 0}
                      min={-0.5}
                      max={0.5}
                      rest={0}
                      step={0.0005}
                      show={Y.show}
                      why="Moved it"
                      onDrag={(v) => put({ y: v })}
                    />
                  </div>
                </Part>
              </>
            ),
          },
          { name: "Moves", icon: "curve", used: !!p.enter || !!p.exit, body: <Arriving scene={scene} /> },
        ]}
      />
    </>
  );
}

/** A note and its answer, beside the picture and never on it. */
function Said({ note }: { note: Note }) {
  const fps = get().project.edit.canvas.fps,
    done = () => unpin(note.id);
  return (
    <div className="said">
      <header className="who">
        <h2>
          <span>{note.done ? "Answered" : note.reply ? "Claude answered" : "For Claude"}</span>
          <button className="quiet small" aria-label="Close" onClick={() => set({ note: undefined })}>
            <Icon name="close" size={14} />
          </button>
        </h2>
        <p>At {clock(note.at_ms, fps)}</p>
      </header>
      <p className="big">{note.text}</p>
      {note.reply ? (
        <div className="reply">
          <Spark size={14} />
          <p>{note.reply}</p>
        </div>
      ) : (
        <p className="wait">Claude reads this next time it looks at the project.</p>
      )}
      <button className="pill" onClick={done}>
        {note.reply ? "Settled" : "Delete"}
      </button>
    </div>
  );
}

function Heard({ sound }: { sound: NonNullable<Edit["sounds"]>[number] }) {
  const p = use((s) => s.pack[sound.sound]),
    fps = get().project.edit.canvas.fps;
  return (
    <>
      <header className="who">
        <h2>
          <span>{called(sound.sound)}</span>
        </h2>
        <p>
          {p && short(p.ms)}
          <span>Lands at {clock(sound.at, fps)}</span>
        </p>
      </header>
      <Part
        name="Level"
        extra={
          p && (
            <button className="quiet small" title="Hear it" aria-label="Hear it" onClick={() => void ear.hear(p.url, sound.gain_db)}>
              <Icon name="play" size={13} />
            </button>
          )
        }
      >
        <SlideRow
          label="Volume"
          value={sound.gain_db ?? 0}
          min={-40}
          max={12}
          rest={0}
          step={0.5}
          show={(v) => `${v > 0 ? "+" : ""}${v} dB`}
          why="Changed the volume"
          onDrag={(v) => [{ do: "set", at: `sounds/${sound.id}`, values: { gain_db: v } } as unknown as Command]}
        />
      </Part>
    </>
  );
}

function Joined({ t, edit }: { t: NonNullable<Edit["transitions"]>[number]; edit: Edit }) {
  const move = use((s) => s.moves.find((m) => m.id === t.transition)),
    all = spans(edit),
    i = all.findIndex((s) => s.clip.id === t.after),
    at = `transitions/${t.id}`;
  const put = (values: object) => [{ do: "set", at, values } as unknown as Command];
  return (
    <>
      <header className="who">
        <h2>
          <span>{(move?.name ?? t.transition).replace(/^hj /, "")}</span>
        </h2>
        <p>{move?.use}</p>
      </header>
      {move && all[i + 1] && (
        <div className="joined">
          <Tile move={move} a={all[i]} b={all[i + 1]} big={2} params={t.params} />
        </div>
      )}
      <Part name="Adjust">
        <SlideRow
          label="Length"
          value={t.ms}
          min={80}
          max={2000}
          rest={move?.ms ?? 500}
          step={10}
          show={(v) => `${(v / 1000).toFixed(2)}s`}
          why="Changed how long the transition takes"
          onDrag={(v) => put({ ms: v })}
        />
        {Object.entries(move?.params ?? {})
          .filter(([, p]) => p.type === "float" && p.min !== undefined && p.max !== undefined)
          .map(([k, p]) => (
            <SlideRow
              key={k}
              label={sentence(k)}
              value={Number(t.params[k] ?? p.default)}
              min={p.min!}
              max={p.max!}
              rest={Number(p.default)}
              onDrag={(v) => put({ params: { ...t.params, [k]: v } })}
              why={`Changed the transition's ${sentence(k).toLowerCase()}`}
            />
          ))}
      </Part>
      <button
        className="pill"
        onClick={() => {
          if (change("Took the transition out", part(edit, t.id))) set({ sel: undefined });
        }}
      >
        Take out
      </button>
    </>
  );
}
const sentence = (k: string) => {
  const s = k
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  return s[0]!.toUpperCase() + s.slice(1);
};

const SHAPES = [
  ["Wide", 16, 9],
  ["Upright", 9, 16],
  ["Square", 1, 1],
] as const;
/** The film itself: its shape, how fast it runs, its colour, and what can be done to all that is said in it. */
function Whole({ edit }: { edit: Edit }) {
  const { w, h, fps } = edit.canvas,
    resize = (canvas: Edit["canvas"], why: string) => change(why, [{ do: "set", at: "canvas", values: canvas }]);
  return (
    <>
      <header className="who">
        <p>
          {total(edit) > 0 && <>{clock(total(edit), fps).replace(/^00:/, "")}</>}
          <span>
            {w} × {h}, {fps} fps
          </span>
        </p>
      </header>
      <Part name="Shape">
        <div className="seg shapes" role="radiogroup" aria-label="Shape">
          {SHAPES.map(([name, a, b]) => (
            <button
              key={name}
              role="radio"
              aria-checked={Math.abs(w / h - a / b) < 0.02}
              onClick={() => resize(canvasFor(a, b, fps), `Made the film ${name.toLowerCase()}`)}
            >
              <i className="frame" style={{ aspectRatio: `${a} / ${b}` }} />
              {name}
            </button>
          ))}
        </div>
        <div className="seg" role="radiogroup" aria-label="Frames a second">
          {[24, 30, 60].map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={fps === n}
              onClick={() => resize({ w, h, fps: n }, `Set it to ${n} frames a second`)}
            >
              {n} fps
            </button>
          ))}
        </div>
      </Part>
      <Pauses />
      {edit.clips.length > 0 && (
        <Colour grade={edit.grade ?? {}} put={(g) => [{ do: "set", at: "grade", values: replaced(edit.grade ?? {}, g) }]} />
      )}
    </>
  );
}
/** A setting of the film is set value by value, so the ones that are gone are named. */
const replaced = (was: object, now: object) => ({ ...Object.fromEntries(Object.keys(was).map((k) => [k, null])), ...now });
