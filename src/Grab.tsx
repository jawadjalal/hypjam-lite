// Hands on the picture. Press a title or the shot and move it, pull a corner to size it, pull the knob to turn it, and double-click words to type where they stand.
import { menuAt } from "./Menu.tsx";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Command, Edit } from "../core/index.ts";
import { withKey } from "./Inspector.tsx";
import { boxOf, type, type Box, type Title } from "./letters.ts";
import { Icon } from "./icons.tsx";
import { begin, change, clipAt, commit, get, preview, set, time, use } from "./store.ts";
import { isRows, sample, said, type Row, type Span } from "./time.ts";
import { drag } from "./Timeline.tsx";
import { entitle, settled } from "./Titles.tsx";

/** How near, in screen pixels, a thing has to come to a line to catch on it. */
const NEAR = 7;
type Keys = Record<string, unknown>;
const titlesAt = (edit: Edit, ms: number): Title[] =>
  get().off.includes("titles") ? [] : (edit.titles ?? []).filter((x) => ms >= x.at && ms < x.at + x.ms);
const rad = (deg: number) => (deg * Math.PI) / 180;

/** What a value becomes when it is set by hand: a new key where it already moves, one still value where it doesn't. */
const put = (keys: Keys, k: string, into: number, v: number, rest: number): Row[] | undefined => {
  const rows = keys[k],
    moving = isRows(rows) && rows.length > 1;
  return moving ? withKey(rows, into, v, rest) : Math.abs(v - rest) < 1e-6 ? undefined : [[0, Number(v.toFixed(4))]];
};
function keyed(at: string, keys: Keys, into: number, next: Record<string, [number, number]>): Command {
  const all: Keys = { ...keys };
  for (const [k, [v, rest]] of Object.entries(next)) {
    const rows = put(keys, k, into, v, rest);
    if (rows) all[k] = rows;
    else delete all[k];
  }
  return { do: "set", at, values: { keys: Object.keys(all).length ? all : null } } as unknown as Command;
}

/** One thing that can be held: where it is, and what moving, sizing and turning it does. */
interface Held {
  at: string;
  box: Box;
  move: (dx: number, dy: number) => Command[];
  size: (k: number) => Command[];
  turn: (deg: number) => Command[];
  title?: Title;
}
function holdTitle(x: Title, ms: number, w: number, h: number, full: number): Held {
  const at = `titles/${x.id}`,
    p = x.params,
    keys = (x.keys ?? {}) as Keys,
    into = Math.max(0, ms - x.at),
    grows = isRows(keys.scale),
    params = (v: Keys) => [{ do: "set", at, values: { params: { ...p, ...v } } } as unknown as Command],
    round = (v: number) => Number(v.toFixed(4));
  return {
    at,
    title: x,
    box: boxOf(x, ms, w, h, full),
    move: (dx, dy) => params({ x: round(Number(p.x ?? 0) + dx), y: round(Number(p.y ?? 0) + dy) }),
    size: (k) =>
      grows
        ? [keyed(at, keys, into, { scale: [sample(keys.scale, into, 1) * k, 1] })]
        : params({ size: Math.max(8, Math.round(Number(p.size ?? 96) * k)) }),
    turn: (deg) => [keyed(at, keys, into, { rotate: [deg, 0] })],
  };
}
function holdShot(s: Span, ms: number): Held {
  const at = `clips/${s.clip.id}`,
    keys = (s.clip.keys ?? {}) as Keys,
    into = Math.max(0, Math.min(s.ms, ms - s.start)),
    now = (k: string, rest: number) => sample(keys[k], into, rest),
    scale = now("scale", 1);
  return {
    at,
    box: { x: 0.5 + now("x", 0), y: 0.5 + now("y", 0), w: scale, h: scale, turn: now("rotate", 0) },
    move: (dx, dy) => [keyed(at, keys, into, { x: [now("x", 0) + dx, 0], y: [now("y", 0) + dy, 0] })],
    size: (k) => [keyed(at, keys, into, { scale: [Math.max(0.05, scale * k), 1] })],
    turn: (deg) => [keyed(at, keys, into, { rotate: [deg, 0] })],
  };
}
const inside = (b: Box, x: number, y: number, w: number, h: number) => {
  const dx = (x - b.x) * w,
    dy = (y - b.y) * h,
    c = Math.cos(rad(-b.turn)),
    s = Math.sin(rad(-b.turn));
  return Math.abs(dx * c - dy * s) <= (b.w * w) / 2 + 8 && Math.abs(dx * s + dy * c) <= (b.h * h) / 2 + 8;
};

export function Grab({ w, h }: { w: number; h: number }) {
  const edit = use((s) => s.project.edit),
    sel = use((s) => s.sel),
    typing = use((s) => s.typing),
    tool = use((s) => s.tool),
    playing = use((s) => s.playing),
    before = use((s) => s.before),
    [t, tick] = useState(time.get()),
    [over, hover] = useState<string>(),
    [lines, guide] = useState<{ x?: number; y?: number }>({}),
    [says, tell] = useState<string>(),
    pad = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      time.watch((ms) => {
        if (!get().playing) tick(ms);
      }),
    [],
  );
  useEffect(() => {
    const again = () => tick(time.get() + 1e-4);
    document.fonts.addEventListener("loadingdone", again);
    return () => document.fonts.removeEventListener("loadingdone", again);
  }, []);
  if (playing || before || tool !== "select" || !edit.clips.length || !w) return null;
  const full = edit.canvas.w,
    titles = titlesAt(edit, t),
    shot = clipAt(edit, t),
    on = titles.find((x) => `titles/${x.id}` === sel),
    mine = shot && sel === `clips/${shot.clip.id}`,
    held = on ? holdTitle(on, t, w, h, full) : mine ? holdShot(shot, t) : undefined,
    words = titles.find((x) => x.id === typing);
  const spot = (e: { clientX: number; clientY: number }) => {
    const b = pad.current!.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height] as const;
  };
  const under = (e: { clientX: number; clientY: number }) => {
    const [x, y] = spot(e);
    return titles.findLast((q) => inside(boxOf(q, t, w, h, full), x, y, w, h));
  };
  const done = (why: string) => () => {
    commit(why);
    guide({});
    tell(undefined);
  };

  const move = (e: React.PointerEvent, thing: Held) => {
    begin();
    const b = thing.box,
      others = titles.filter((q) => `titles/${q.id}` !== thing.at).map((q) => boxOf(q, t, w, h, full)),
      title = !!thing.title;
    // What it can line up with: the middle of the picture, a safe edge all round, and the other titles.
    const lineUp = (at: number, half: number, span: number, all: number[]) => {
      let best: { by: number; line: number } | undefined;
      for (const line of all)
        for (const side of title ? [0, -half, half] : [0]) {
          const by = line - (at + side);
          if (Math.abs(by) * span < NEAR && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, line };
        }
      return best;
    };
    const turned = Math.abs(b.turn % 180) > 0.5,
      xs = title ? [0.5, 0.05, 0.95, ...others.flatMap((o) => [o.x, o.x - o.w / 2, o.x + o.w / 2])] : [0.5],
      ys = title ? [0.5, 0.05, 0.95, ...others.map((o) => o.y)] : [0.5];
    drag(
      e,
      (px, py, m) => {
        let dx = px / w,
          dy = py / h;
        if (m.shiftKey) {
          if (Math.abs(px) > Math.abs(py)) dy = 0;
          else dx = 0;
        }
        const x = m.metaKey || m.ctrlKey ? undefined : lineUp(b.x + dx, turned ? 0 : b.w / 2, w, xs),
          y = m.metaKey || m.ctrlKey ? undefined : lineUp(b.y + dy, turned ? 0 : b.h / 2, h, ys);
        if (x) dx += x.by;
        if (y) dy += y.by;
        guide({ x: x?.line, y: y?.line });
        preview(thing.move(dx, dy));
      },
      done("Moved it"),
    );
  };
  const press = (e: React.PointerEvent) => {
    if (e.button) return;
    const hit = under(e);
    if (typing && hit?.id === typing) return;
    (document.activeElement as HTMLElement | null)?.blur();
    if (hit) {
      const at = `titles/${hit.id}`;
      if (get().sel !== at) set({ sel: at, note: undefined });
      move(e, holdTitle(hit, t, w, h, full));
      return;
    }
    if (!shot) return;
    if (!mine) {
      e.stopPropagation();
      set({ sel: `clips/${shot.clip.id}`, note: undefined });
      return;
    }
    move(e, holdShot(shot, t));
  };
  const corner = (e: React.PointerEvent) => {
    if (e.button) return;
    const b = held!.box,
      r = pad.current!.getBoundingClientRect(),
      cx = r.left + b.x * r.width,
      cy = r.top + b.y * r.height,
      from = Math.hypot(e.clientX - cx, e.clientY - cy);
    begin();
    // Only the shot has a size it wants to come back to: as filmed.
    drag(
      e,
      (_x, _y, m) => {
        let k = Math.max(0.05, Math.hypot(m.clientX - cx, m.clientY - cy) / from);
        if (!held!.title && Math.abs(b.w * k - 1) < 0.02) k = 1 / b.w;
        preview(held!.size(k));
        tell(held!.title ? String(Math.round(Number(held!.title.params.size ?? 96) * k)) : `${Math.round(b.w * k * 100)}%`);
      },
      done("Changed the size"),
    );
  };
  const knob = (e: React.PointerEvent) => {
    if (e.button) return;
    const b = held!.box,
      r = pad.current!.getBoundingClientRect(),
      cx = r.left + b.x * r.width,
      cy = r.top + b.y * r.height,
      angle = (m: { clientX: number; clientY: number }) => (Math.atan2(m.clientY - cy, m.clientX - cx) * 180) / Math.PI,
      from = angle(e);
    begin();
    drag(
      e,
      (_x, _y, m) => {
        let deg = b.turn + ((angle(m) - from + 540) % 360) - 180;
        const to = m.shiftKey ? 15 : 90,
          near = Math.round(deg / to) * to;
        if (m.shiftKey || Math.abs(deg - near) < 2) deg = near;
        deg = Number(deg.toFixed(1));
        preview(held!.turn(deg));
        tell(`${deg}°`.replace("-", "−"));
      },
      done("Turned it"),
    );
  };
  const place = (b: Box, room = [0, 0]) => ({
      left: `${b.x * 100}%`,
      top: `${b.y * 100}%`,
      width: `${b.w * w + room[0]!}px`,
      height: `${b.h * h + room[1]!}px`,
      rotate: `${b.turn}deg`,
    }),
    hint = titles.find((x) => x.id === over && `titles/${x.id}` !== sel);
  return (
    <div
      className="grab"
      ref={pad}
      data-over={!!over || !!mine}
      onPointerDown={press}
      onPointerMove={(e) => {
        if (!e.buttons) hover(under(e)?.id);
      }}
      onPointerLeave={() => hover(undefined)}
      onContextMenu={(e) => {
        const hit = under(e);
        set({ sel: hit ? `titles/${hit.id}` : shot ? `clips/${shot.clip.id}` : undefined });
        menuAt(e);
      }}
      onDoubleClick={(e) => {
        const hit = under(e);
        if (hit) set({ typing: hit.id, sel: `titles/${hit.id}` });
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("text/title")) e.preventDefault();
      }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData("text/title");
        if (id) {
          e.preventDefault();
          entitle(id);
        }
      }}
    >
      {lines.x !== undefined && <i className="guide" style={{ left: `${lines.x * 100}%` }} />}
      {lines.y !== undefined && <i className="guide flat" style={{ top: `${lines.y * 100}%` }} />}
      {hint && <i className="hold hint" style={place(boxOf(hint, t, w, h, full), [28, 20])} />}
      {held && !words && (
        <div className="hold" data-shot={!held.title} style={place(held.box, held.title ? [28, 20] : undefined)}>
          {["nw", "ne", "se", "sw"].map((c) => (
            <i key={c} className="corner" data-at={c} onPointerDown={corner} />
          ))}
          <i
            className="knob-turn"
            data-up={held.box.y + held.box.h / 2 > 0.9}
            onPointerDown={knob}
            onDoubleClick={(e) => {
              e.stopPropagation();
              change("Turned it straight", held.turn(0));
            }}
          >
            <Icon name="turn" size={13} />
          </i>
          {says && <output style={{ rotate: `${-held.box.turn}deg` }}>{says}</output>}
        </div>
      )}
      {words && <Words key={words.id} x={words} t={t} w={w} h={h} full={full} />}
    </div>
  );
}

/** Typing right on the picture: the picture draws the words, and this lies over them with nothing but the cursor to see. */
function Words({ x, t, w, h, full }: { x: Title; t: number; w: number; h: number; full: number }) {
  const box = useRef<HTMLTextAreaElement>(null),
    b = boxOf(x, t, w, h, full),
    k = w / full,
    p = x.params,
    size = Number(p.size ?? 96) * k * sample((x.keys as Keys | undefined)?.scale, t - x.at, 1),
    look = type(p, size),
    first = useRef(String(p.text ?? "")),
    out = useRef(false);
  useLayoutEffect(() => {
    const a = box.current!;
    begin();
    a.focus({ preventScroll: true });
    a.select();
    if (t < x.at + settled(x)) time.set(x.at + settled(x));
  }, []);
  const write = (text: string) =>
    preview([
      {
        do: "set",
        at: `titles/${x.id}`,
        values: { params: { ...get().project.edit.titles!.find((q) => q.id === x.id)!.params, text } },
      } as unknown as Command,
    ]);
  const end = (keep: boolean) => {
    if (out.current) return;
    out.current = true;
    const text = box.current!.value.trim();
    if (!keep) preview([]);
    else if (text) write(box.current!.value.replace(/\s+$/, ""));
    else preview([]);
    commit("Changed the words");
    if (keep && !text) {
      change("Took the title out", [{ do: "remove", at: `titles/${x.id}` } as Command]);
      set({ sel: undefined });
    }
    set({ typing: undefined });
  };
  useEffect(() => () => end(true), []);
  return (
    <textarea
      ref={box}
      className="words"
      aria-label="Words"
      spellCheck={false}
      defaultValue={first.current}
      title={said(p)}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        if (e.target.value.trim()) write(e.target.value);
      }}
      onBlur={() => end(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          end(false);
        } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          end(true);
        }
      }}
      style={{
        left: `${b.x * 100}%`,
        top: `${b.y * 100}%`,
        width: Math.max(b.w * w + size, size * 2),
        height: b.h * h + size * 0.5,
        rotate: `${b.turn}deg`,
        font: look.font,
        fontStretch: look.stretch,
        letterSpacing: look.spacing,
        lineHeight: `${(b.h * h) / Math.max(1, Math.round((b.h * h) / (size * 1.1)))}px`,
        textAlign: (p.align as "left" | undefined) ?? "center",
      }}
    />
  );
}
