// How words look and move: their font, colour and side, the plate behind them, and how they arrive and leave.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Command, Edit } from "../core/index.ts";
import { font, FONTS } from "./fonts.ts";
import { Icon } from "./icons.tsx";
import { near, Part, SlideRow, Switch, withKey } from "./Inspector.tsx";
import { isRows, sample, type Row } from "./time.ts";
import { boxOf, letter, WAYS, type Title } from "./letters.ts";
import { change, commit, begin, preview, touched, use, get, time } from "./store.ts";
import { settled } from "./Titles.tsx";

type Scene = NonNullable<Edit["titles"]>[number];
type Look = Record<string, unknown>;
/** The scene with some of its settings changed. A set replaces all of them, so the rest goes along. */
const put = (scene: Scene, v: Look) => {
  const params: Look = { ...scene.params, ...v };
  for (const k of Object.keys(v)) if (v[k] === undefined) delete params[k];
  return [{ do: "set", at: `titles/${scene.id}`, values: { params } } as unknown as Command];
};

const same = (a: string, b: string) => a.toLowerCase().replace(/ display$/, "") === b.toLowerCase().replace(/ display$/, "");
/** Every font as itself. Folded, it is the one in use. */
function Font({ scene }: { scene: Scene }) {
  const now = String(scene.params.font ?? "Bricolage Grotesque"),
    [open, unfold] = useState(false),
    list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: "center" });
  }, [open]);
  return (
    <div className="font" data-open={open}>
      <button className="font-now" aria-expanded={open} aria-label={`Font: ${now}`} onClick={() => unfold(!open)}>
        <span style={{ fontFamily: font(now) }}>{now}</span>
        <Icon name="chevron" size={12} />
      </button>
      {open && (
        <div className="fonts" ref={list} role="radiogroup" aria-label="Font">
          {FONTS.map((f) => (
            <button
              key={f}
              role="radio"
              aria-checked={same(f, now)}
              style={{ fontFamily: font(f) }}
              onClick={() => {
                if (!same(f, now)) change("Changed the font", put(scene, { font: f }));
              }}
            >
              {f}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const hex = (v: unknown, or: string) => (typeof v === "string" && /^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7) : or);
/** Ink, paper, and any other colour. The one in use is ringed. */
function Ink({ label, value, why, make }: { label: string; value: string; why: string; make: (v: string) => Command[] }) {
  const now = value.toUpperCase(),
    any = useRef<HTMLInputElement>(null),
    other = now !== "#FFFFFF" && now !== "#0A0A0A";
  // The computer's own colour window tells us when it is closed with "change", which React hears as every move of the pen.
  useEffect(() => {
    const i = any.current!,
      end = () => commit(why);
    i.addEventListener("change", end);
    return () => i.removeEventListener("change", end);
  }, [why]);
  return (
    <div className="ink-row">
      <span>{label}</span>
      {[
        ["#FFFFFF", "White"],
        ["#0A0A0A", "Black"],
      ].map(([v, name]) => (
        <button
          key={v}
          className="dab"
          aria-label={name}
          title={name}
          aria-pressed={now === v}
          style={{ background: v }}
          onClick={() => {
            if (now !== v) change(why, make(v!));
          }}
        />
      ))}
      <label className="dab any" title="Any colour" data-on={other} style={other ? { background: now } : undefined}>
        {!other && <Icon name="plus" size={12} />}
        <input
          ref={any}
          type="color"
          aria-label={`${label}, any`}
          value={now.toLowerCase()}
          onClick={() => begin()}
          onInput={(e) => preview(make(e.currentTarget.value.toUpperCase()))}
        />
      </label>
    </div>
  );
}

const SIDES = ["left", "center", "right"] as const;
/** The words stay where they are when the side they are set from changes: only later words fall differently. */
function sided(scene: Scene, to: (typeof SIDES)[number]): Command[] {
  const { w, h } = get().project.edit.canvas,
    x = scene as unknown as Title,
    b = boxOf(x, x.at + settled(x), w, h, w),
    pad =
      (((scene.params.box as { pad?: number[] } | undefined)?.pad?.[0] ?? (scene.params.box ? 0.35 : 0)) *
        Number(scene.params.size ?? 96)) /
      w;
  return put(scene, {
    align: to,
    x: Number((b.x - 0.5 + (to === "left" ? pad - b.w / 2 : to === "right" ? b.w / 2 - pad : 0)).toFixed(4)),
  });
}

/** A value of a title that can move over time, such as how far it is turned. */
function Moving({
  scene,
  k,
  into,
  rest,
  byClaude,
  ...row
}: {
  scene: Scene;
  k: "rotate" | "opacity" | "scale";
  into: number;
  rest: number;
  byClaude: boolean;
  label: string;
  min: number;
  max: number;
  step?: number;
  show: (v: number) => string;
}) {
  const keys = scene.keys ?? {},
    rows = keys[k] as Row[] | undefined,
    moving = isRows(rows) && rows.length > 1,
    here = moving && rows.some((r) => near(r[0], into)),
    name = row.label.toLowerCase();
  const put = (next: Row[] | undefined): Command[] => {
    const all = { ...keys, [k]: next };
    if (!next) delete all[k];
    return [{ do: "set", at: `titles/${scene.id}`, values: { keys: Object.keys(all).length ? all : null } } as unknown as Command];
  };
  const key = () => {
    if (!here) return change(`Keyed ${name}`, put(withKey(rows, into, sample(rows, into, rest), rest)));
    const left = rows.filter((r) => !near(r[0], into));
    return change(`Took out a ${name} key`, put(left.length > 1 ? left : left[0] && left[0][1] !== rest ? [[0, left[0][1]]] : undefined));
  };
  return (
    <SlideRow
      {...row}
      rest={rest}
      value={sample(rows, into, rest)}
      why={`Changed ${name}`}
      byClaude={byClaude}
      keyed={here ? "here" : moving ? "some" : "none"}
      onKey={key}
      onDrag={(v) => put(moving ? withKey(rows, into, v, rest) : v === rest ? undefined : [[0, v]])}
    />
  );
}

export function Lettering({ scene }: { scene: Scene }) {
  const p = scene.params,
    side = String(p.align ?? "center"),
    plate = p.box as Look | undefined,
    claude = use((s) => touched(s, `titles/${scene.id}`).join(" ")).split(" "),
    [t, tick] = useState(time.get());
  useEffect(
    () =>
      time.watch((ms) => {
        if (!get().playing) tick(ms);
      }),
    [],
  );
  const moving = { scene, into: Math.max(0, Math.min(scene.ms, t - scene.at)), byClaude: claude.includes("keys") };
  return (
    <>
      <Font scene={scene} />
      <SlideRow
        label="Size"
        value={Number(p.size ?? 120)}
        min={20}
        max={500}
        rest={120}
        step={1}
        show={(v) => String(v)}
        why="Changed the size"
        onDrag={(v) => put(scene, { size: v })}
      />
      <SlideRow
        label="Weight"
        value={Number(p.weight ?? 700)}
        min={100}
        max={900}
        rest={700}
        step={10}
        show={(v) => String(v)}
        why="Changed the weight"
        onDrag={(v) => put(scene, { weight: v })}
      />
      <SlideRow
        label="Spacing"
        value={Number(p.spacing ?? -0.035)}
        min={-0.1}
        max={0.6}
        rest={-0.035}
        step={0.005}
        show={(v) => v.toFixed(3)}
        why="Changed the spacing"
        onDrag={(v) => put(scene, { spacing: v })}
      />
      <Moving {...moving} k="rotate" label="Rotate" min={-180} max={180} rest={0} step={0.5} show={(v) => `${Math.round(v)}°`} />
      <Moving {...moving} k="opacity" label="Opacity" min={0} max={1} rest={1} show={(v) => `${Math.round(v * 100)}%`} />
      <div className="sides" role="radiogroup" aria-label="Set from">
        {SIDES.map((s) => (
          <button
            key={s}
            role="radio"
            aria-checked={side === s}
            aria-label={s === "center" ? "Middle" : s === "left" ? "Left" : "Right"}
            title={s === "center" ? "Middle" : s === "left" ? "Left" : "Right"}
            onClick={() => {
              if (side !== s) change("Changed the side", sided(scene, s));
            }}
          >
            <svg viewBox="0 0 20 14" aria-hidden="true">
              {[16, 10, 14].map((w, i) => (
                <path key={i} d={`M${s === "left" ? 2 : s === "right" ? 18 - w : 10 - w / 2} ${2 + i * 5}h${w}`} />
              ))}
            </svg>
          </button>
        ))}
      </div>
      <Ink label="Colour" value={hex(p.fill, "#FFFFFF")} why="Changed the colour" make={(v) => put(scene, { fill: v })} />
      <Switch
        label="Box"
        on={!!plate}
        flip={() =>
          change(
            plate ? "Took the box away" : "Put a box behind it",
            put(
              scene,
              plate
                ? { box: undefined, ...(hex(p.fill, "#FFFFFF").toUpperCase() === "#0A0A0A" && { fill: "#FFFFFF" }) }
                : {
                    box: { fill: "#FFFFFF", pad: [0.42, 0.26], radius: 0.12 },
                    ...(hex(p.fill, "#FFFFFF").toUpperCase() === "#FFFFFF" && { fill: "#0A0A0A" }),
                  },
            ),
          )
        }
      />
      {plate && (
        <>
          <Ink
            label="Box colour"
            value={hex(plate.fill, "#FFFFFF")}
            why="Changed the box"
            make={(v) => put(scene, { box: { ...plate, fill: v } })}
          />
          <SlideRow
            label="Corners"
            value={Number(plate.radius ?? 0)}
            min={0}
            max={1}
            rest={0}
            show={(v) => `${Math.round(v * 100)}%`}
            why="Changed the box"
            onDrag={(v) => put(scene, { box: { ...plate, radius: v } })}
          />
        </>
      )}
    </>
  );
}

const W = 168,
  H = 96;
/** One way to arrive or leave, played under the hand by the title's own letters. */
function Way({ id, look, leaving, on, pick }: { id: string; look: Look; leaving: boolean; on: boolean; pick: () => void }) {
  const out = useRef<HTMLCanvasElement>(null),
    x = useMemo<Title>(
      () => ({ id, at: 0, ms: 1500, params: { ...look, [leaving ? "exit" : "enter"]: id === "none" ? undefined : id } }),
      [id, look, leaving],
    );
  useEffect(() => {
    const c = out.current!.getContext("2d")!,
      button = out.current!.closest("button")!,
      rest = 750;
    let frame = 0,
      began = 0,
      over = false;
    const draw = (ms: number) => {
      const b = boxOf(x, rest, W, H, 1920);
      c.clearRect(0, 0, W, H);
      letter(c, x, ms, W, H, 1920 / Math.min(0.66 / b.w, 0.4 / b.h));
    };
    const go = (now: number) => {
      began ||= now;
      const ms = leaving ? rest + ((now - began) % 1100) : (now - began) % 1300;
      draw(leaving ? Math.min(1499, ms) : Math.min(rest, ms));
      frame = over ? requestAnimationFrame(go) : 0;
      if (!over) draw(rest);
    };
    const start = () => {
        over = true;
        began = 0;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(go);
      },
      stop = () => {
        over = false;
      },
      again = () => {
        if (!over) draw(rest);
      };
    draw(rest);
    button.addEventListener("pointerenter", start);
    button.addEventListener("pointerleave", stop);
    button.addEventListener("focus", start);
    button.addEventListener("blur", stop);
    document.fonts.addEventListener("loadingdone", again);
    return () => {
      over = false;
      cancelAnimationFrame(frame);
      button.removeEventListener("pointerenter", start);
      button.removeEventListener("pointerleave", stop);
      button.removeEventListener("focus", start);
      button.removeEventListener("blur", stop);
      document.fonts.removeEventListener("loadingdone", again);
    };
  }, [x, leaving]);
  return (
    <button className="way" role="radio" aria-checked={on} onClick={pick}>
      <canvas ref={out} width={W} height={H} aria-hidden="true" />
      <span>{id}</span>
    </button>
  );
}
const BY = [
  ["all", "Whole"],
  ["line", "Lines"],
  ["word", "Words"],
  ["letter", "Letters"],
] as const;
export function Arriving({ scene }: { scene: Scene }) {
  const p = scene.params,
    [leaving, turn] = useState(false),
    key = leaving ? "exit" : "enter",
    now = p[key],
    by = String(p.by ?? "word");
  const look = useMemo<Look>(
    () => ({
      text: "Aa",
      font: p.font,
      weight: p.weight,
      italic: p.italic,
      stretch: p.stretch,
      size: 200,
      spacing: p.spacing,
      by: "letter",
      fill: "#fff",
    }),
    [p.font, p.weight, p.italic, p.stretch, p.spacing],
  );
  const pick = (id: string) => {
    if (!change(leaving ? "Changed how it leaves" : "Changed how it arrives", put(scene, { [key]: id === "none" ? undefined : id })))
      return;
    // It plays right away, or you would have to look for it.
    time.set(leaving ? Math.max(scene.at, scene.at + scene.ms - 1000) : scene.at);
  };
  return (
    <Part name="Moves" bare>
      <div className="seg" role="radiogroup" aria-label="Which end">
        {(["Arrives", "Leaves"] as const).map((n, i) => (
          <button key={n} role="radio" aria-checked={leaving === !!i} onClick={() => turn(!!i)}>
            {n}
          </button>
        ))}
      </div>
      <div className="ways" role="radiogroup" aria-label={leaving ? "How it leaves" : "How it arrives"}>
        {["none", ...Object.keys(WAYS)].map((id) => (
          <Way key={id} id={id} look={look} leaving={leaving} on={now === undefined ? id === "none" : now === id} pick={() => pick(id)} />
        ))}
      </div>
      <div className="seg by" role="radiogroup" aria-label="One at a time">
        {BY.map(([id, n]) => (
          <button
            key={id}
            role="radio"
            aria-checked={by === id}
            onClick={() => {
              if (by !== id) change("Changed what moves together", put(scene, { by: id }));
            }}
          >
            {n}
          </button>
        ))}
      </div>
    </Part>
  );
}
