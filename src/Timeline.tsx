import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { menuAt } from "./Menu.tsx";
import { all as chosen, duplicate, pick, remove, shift as carry, split, trimTo } from "./acts.ts";
import { trimSnap } from "./trimSnap.ts";
import { reach } from "./paste.ts";
import { entitle } from "./Titles.tsx";
import type { Command, Edit } from "../core/index.ts";
import { Curves } from "./Curves.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { called, insert, place } from "./Library.tsx";
import { cutNear, join } from "./Moves.tsx";
import { strip } from "./player.ts";
import {
  begin,
  claudes,
  commit,
  cut,
  cuts,
  dragging,
  get,
  preview,
  say,
  set,
  time,
  use,
  useEdit,
  type Footage,
  type Tool,
} from "./store.ts";
import { long, short, sourceAt, spans, speedAt, total, type Clip, type Span, said } from "./time.ts";
import { gutterOf, useSize } from "./size.ts";
import { Playing, Showing } from "./Transport.tsx";
import { around, moved, overlaps, type Stretch } from "./within.ts";

/** How wide the names of the lanes are. On a phone only their signs fit. */
export let GUTTER = gutterOf();
/** Whether an item at this place is mounted: it is in view, or it is picked or focused. */
type Near = (at: string, left: number, width: number) => boolean;

/** Where a drag likes to land: cuts, beats and the playhead. */
function snap(ms: number, px: number, edit: Edit, skip?: string): number {
  const s = get();
  if (!s.snap) return ms;
  const beats = s.footage[edit.music?.source ?? ""]?.beats ?? [],
    from = edit.music?.in ?? 0;
  const spots = [
    time.get(),
    ...spans(edit)
      .filter((x) => x.clip.id !== skip)
      .flatMap((x) => [x.start, x.end]),
    ...beats.map((b) => b.t - from),
  ];
  const best = spots.reduce((a, b) => (Math.abs(b - ms) < Math.abs(a - ms) ? b : a), Infinity);
  const on = Math.abs(best - ms) * px < 7;
  if (get().caught !== (on ? best : undefined)) set({ caught: on ? best : undefined });
  return on ? best : ms;
}
/** Whether it is picked, by itself or with others. */
const useMine = (at: string) => use((s) => s.sel === at || s.also.includes(at));
/** What a drag has done so far, said right above where it happens. */
const tug = (at: number, says?: string) => {
  const was = get().tug;
  if (was?.says !== says || was?.at !== at) set({ tug: says ? { at, says } : undefined });
};
const frames = (ms: number, edit: Edit) => {
  const n = Math.round((ms * edit.canvas.fps) / 1000);
  return `${n > 0 ? "+" : ""}${n}`;
};
/** Follows the pointer until it is let go. */
export function drag(e: React.PointerEvent, move: (dx: number, dy: number, e: PointerEvent) => void, done?: (moved: boolean) => void) {
  e.stopPropagation();
  if (e.button) return;
  const { clientX, clientY } = e;
  let moved = false;
  const go = (m: PointerEvent) => {
    const dx = m.clientX - clientX,
      dy = m.clientY - clientY;
    if (moved || Math.hypot(dx, dy) > 3) {
      moved = true;
      move(dx, dy, m);
    }
  };
  const end = () => {
    removeEventListener("pointermove", go);
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
    done?.(moved);
    set({ caught: undefined, tug: undefined });
  };
  addEventListener("pointermove", go);
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
}

export function Timeline() {
  useSize();
  GUTTER = gutterOf();
  const edit = useEdit(),
    zoom = use((s) => s.zoom),
    open = use((s) => s.open),
    tool = use((s) => s.tool),
    sel = use((s) => s.sel),
    by = useBy();
  const box = useRef<HTMLDivElement>(null),
    head = useRef<HTMLDivElement>(null),
    [wide, measure] = useState(1200);
  const all = useMemo(() => spans(edit), [edit]),
    end = total(edit),
    fit = useFit(wide, end, zoom),
    px = fit * 2 ** zoom,
    unfolded = all.find((s) => s.clip.id === open);
  const pack = use((s) => s.pack),
    floors = useMemo(() => stack(edit, px, pack), [edit, px, pack]),
    words = useMemo(() => shelve((edit.titles ?? []).map((x) => ({ id: x.id, left: x.at, right: x.at + x.ms }))), [edit]);
  // Only the stretch of the film near the screen is mounted. The focused item stays mounted even when it scrolls away.
  const seen = useRef<Stretch>({ a: 0, b: 2400 }),
    [view, setView] = useState<Stretch>(seen.current),
    focus = useRef<string>(undefined);
  const look = (force = false) => {
    const b = box.current;
    if (!b) return;
    const next = around(b.scrollLeft, b.clientWidth, GUTTER);
    if (force || moved(seen.current, next, b.clientWidth)) {
      seen.current = next;
      setView(next);
    }
  };
  const near: Near = (at, left, width) => at === sel || at === focus.current || overlaps(view, left, width);
  // On a phone it is put away behind another panel, and has no width then.
  useLayoutEffect(() => {
    const o = new ResizeObserver(() => {
      const w = box.current!.clientWidth;
      if (w <= GUTTER) return;
      measure(w);
      look(true);
    });
    o.observe(box.current!);
    look(true);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    const b = box.current!,
      on = { passive: true } as const;
    let frame = 0;
    const scrolled = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          look();
          veil();
        });
    };
    const inside = (e: FocusEvent) => {
        focus.current = (e.target as HTMLElement).closest?.("[data-at]")?.getAttribute("data-at") ?? undefined;
      },
      outside = () => {
        focus.current = undefined;
      };
    b.addEventListener("scroll", scrolled, on);
    b.addEventListener("focusin", inside);
    b.addEventListener("focusout", outside);
    return () => {
      cancelAnimationFrame(frame);
      b.removeEventListener("scroll", scrolled);
      b.removeEventListener("focusin", inside);
      b.removeEventListener("focusout", outside);
    };
  }, []);
  // Scrolled away to the left, the playhead goes behind the names of the lanes.
  const scale = useRef(px);
  scale.current = px;
  const veil = () => {
    if (!head.current || !box.current) return;
    const x = time.get() * scale.current - box.current.scrollLeft;
    head.current.style.visibility = x < -1 ? "hidden" : "";
  };
  useEffect(
    () =>
      time.watch((ms) => {
        const b = box.current;
        if (head.current) {
          head.current.style.transform = `translateX(${GUTTER + ms * px}px)`;
          veil();
        }
        if (b && get().playing) {
          const x = ms * px - b.scrollLeft,
            room = b.clientWidth - GUTTER,
            last = total(get().project.edit) * px - room + 40;
          if (x < 0 || (x > room - 80 && b.scrollLeft < last - 41)) b.scrollLeft = Math.max(0, Math.min(last, ms * px - 80));
        }
      }),
    [px],
  );
  // Zoom stays on the spot under the pointer.
  const hold = useRef<{ ms: number; x: number }>(null),
    pinch = useRef<{ apart: number; zoom: number; ms: number }>(undefined),
    was = useRef(px);
  useLayoutEffect(() => {
    const b = box.current!,
      room = b.clientWidth - GUTTER,
      x = time.get() * was.current - b.scrollLeft,
      seen = x >= 0 && x <= room;
    // Zoomed any other way, it stays on the playhead, or on the middle where that is out of sight.
    const h =
      hold.current ??
      (was.current === px ? null : seen ? { ms: time.get(), x } : { ms: (b.scrollLeft + room / 2) / was.current, x: room / 2 });
    was.current = px;
    // Past the end there is nothing to see, and a film that fits starts at its start.
    if (h) {
      b.scrollLeft = Math.max(0, Math.min(h.ms * px - h.x, total(get().project.edit) * px - room + 40));
      hold.current = null;
    }
  }, [px]);
  // A new scale moves everything, and may not scroll at all, so the stretch is remade here.
  useLayoutEffect(() => look(true), [px]);
  // A shot opens wide enough to work on its curves, and folding it brings the whole film back.
  const wasAt = useRef<{ zoom: number; left: number }>(null);
  useLayoutEffect(() => {
    const b = box.current!,
      s = open ? spans(get().project.edit).find((x) => x.clip.id === open) : undefined;
    if (!s) {
      const w = wasAt.current;
      wasAt.current = null;
      if (w) {
        hold.current = { ms: 0, x: -w.left };
        set({ zoom: w.zoom });
      }
      return;
    }
    const to = Math.max(0, Math.min(6, Math.log2(((b.clientWidth - GUTTER) * 0.62) / (s.ms * fit))));
    if (to <= get().zoom) return;
    wasAt.current ??= { zoom: get().zoom, left: b.scrollLeft };
    hold.current = { ms: s.start, x: (b.clientWidth - GUTTER) * 0.19 };
    set({ zoom: to });
  }, [open]);
  useEffect(() => {
    const b = box.current!,
      wheel = (e: WheelEvent) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const x = e.clientX - b.getBoundingClientRect().left - GUTTER;
        hold.current = { ms: (x + b.scrollLeft) / px, x };
        set({ zoom: Math.max(0, Math.min(6, get().zoom - e.deltaY * 0.01)) });
      };
    // Two fingers do the same: the moment between them stays between them.
    const two = (e: TouchEvent) => {
      const [p, q] = [e.touches[0]!, e.touches[1]!];
      return {
        apart: Math.max(20, Math.abs(p.clientX - q.clientX)),
        x: (p.clientX + q.clientX) / 2 - b.getBoundingClientRect().left - GUTTER,
      };
    };
    const press = (e: TouchEvent) => {
      if (e.touches.length !== 2) {
        pinch.current = undefined;
        return;
      }
      const t = two(e);
      pinch.current = { apart: t.apart, zoom: get().zoom, ms: (t.x + b.scrollLeft) / px };
    };
    const spread = (e: TouchEvent) => {
      const from = pinch.current;
      if (e.touches.length !== 2 || !from) return;
      e.preventDefault();
      const t = two(e);
      hold.current = { ms: from.ms, x: t.x };
      set({ zoom: Math.max(0, Math.min(6, from.zoom + Math.log2(t.apart / from.apart))) });
    };
    b.addEventListener("wheel", wheel, { passive: false });
    b.addEventListener("touchstart", press, { passive: true });
    b.addEventListener("touchmove", spread, { passive: false });
    return () => {
      b.removeEventListener("wheel", wheel);
      b.removeEventListener("touchstart", press);
      b.removeEventListener("touchmove", spread);
    };
  }, [px]);
  const msAt = (x: number) => {
    const b = box.current!;
    return (x - b.getBoundingClientRect().left - GUTTER + b.scrollLeft) / px;
  };
  const scrub = (e: React.PointerEvent) => {
    if (e.button) return;
    const go = (x: number) => time.set(Math.round((snap(msAt(x), px, edit) * edit.canvas.fps) / 1000) * (1000 / edit.canvas.fps));
    set({ playing: false });
    go(e.clientX);
    drag(e, (_x, _y, m) => go(m.clientX));
  };
  const drop = (e: React.DragEvent) => {
    const id = e.dataTransfer.getData("text/source"),
      sound = e.dataTransfer.getData("text/sound"),
      move = e.dataTransfer.getData("text/move"),
      title = e.dataTransfer.getData("text/title");
    set({ caught: undefined });
    if (id || sound || move || title) e.preventDefault();
    if (title) entitle(title, msAt(e.clientX), false);
    if (move) join(move, msAt(e.clientX));
    if (id) insert(id, msAt(e.clientX));
    if (sound) place(sound, Math.round(snap(msAt(e.clientX), px, edit)));
  };
  return (
    <section className="timeline" aria-label="Timeline" data-tool={tool}>
      <Deck sel={sel} />
      <div
        className="scroll"
        ref={box}
        onDragOver={(e) => {
          if (e.dataTransfer.types.some((t) => t === "text/source" || t === "text/sound" || t === "text/move" || t === "text/title"))
            e.preventDefault();
          if (e.dataTransfer.types.includes("text/move")) {
            const at = all[cutNear(edit, msAt(e.clientX))]?.end;
            if (at !== get().caught) set({ caught: at });
          }
        }}
        onDragLeave={() => set({ caught: undefined })}
        onDrop={drop}
      >
        <div
          className="lanes"
          style={{ width: GUTTER + end * px + 40 }}
          onContextMenu={(e) => menuAt(e, msAt(e.clientX))}
          onPointerDown={(e) => {
            if (!e.button && !(e.target as HTMLElement).closest(".item, .gut, .curves")) {
              set({ sel: undefined });
              scrub(e);
            }
          }}
        >
          <Ruler px={px} end={end} fps={edit.canvas.fps} view={view} onScrub={scrub} />
          <Lane name="Titles" kind="titles" rows={1 + Math.max(0, ...words.values())} tall={WORDS}>
            {(edit.titles ?? [])
              .filter((x) => near(`titles/${x.id}`, x.at * px, x.ms * px - 2))
              .map((x) => (
                <Word key={x.id} scene={x} floor={words.get(x.id) ?? 0} px={px} edit={edit} />
              ))}
          </Lane>
          {!!edit.over?.length && (
            <Lane name="Overlay" kind="over">
              {edit.over.map((b) => (
                <Over key={b.id} item={b} px={px} edit={edit} near={near} />
              ))}
            </Lane>
          )}
          <Shots all={all} px={px} edit={edit} msAt={msAt} near={near} />
          {unfolded && <Curves key={unfolded.clip.id} shot={unfolded} px={px} />}
          {!!edit.sounds?.length && (
            <Lane name="Sounds" kind="sounds" rows={1 + Math.max(...floors.values())}>
              {edit.sounds
                .filter((x) => {
                  const p = pack[x.sound],
                    w = Math.max(6, heard(p) * px);
                  return near(`sounds/${x.id}`, x.at * px - (p?.hit ?? 0) * px, w + letters(called(x.sound)) + 6);
                })
                .map((x) => (
                  <Hit key={x.id} sound={x} floor={floors.get(x.id) ?? 0} px={px} edit={edit} byClaude={by.has(`sounds/${x.id}`)} />
                ))}
            </Lane>
          )}
          <Music edit={edit} px={px} end={end} />
          <i className="after" style={{ left: GUTTER + end * px }} />
          <Caught px={px} />
          <Tug px={px} />
          <div className="head" ref={head} />
        </div>
      </div>
    </section>
  );
}

/** On top of the timeline: what the hand does, what plays the film, and how close you are. */
function Deck({ sel }: { sel: string | undefined }) {
  const tool = use((s) => s.tool),
    size = useSize(),
    some = !!sel && sel !== "music" && !sel.startsWith("transitions/"),
    shot = !!sel?.startsWith("clips/"),
    phone = size === "phone";
  return (
    <div className="deck">
      <div className="hand">
        {!phone && (
          <div className="set tools" role="toolbar" aria-label="Tools">
            {KIT.map(([id, icon, title]) => (
              <button
                key={id}
                className="quiet"
                title={title}
                aria-label={title.split("  ")[0]}
                aria-pressed={tool === id}
                onClick={() => set({ tool: id })}
              >
                <Icon name={icon} />
              </button>
            ))}
          </div>
        )}
        <div className="set does" role="toolbar" aria-label="Edit">
          <Do icon="split" name="Split" title="Split at the playhead  S" act={split} />
          {phone && <Do name="Trim start" act={() => trimTo("in")} off={!shot} />}
          {phone && <Do name="Trim end" act={() => trimTo("out")} off={!shot} />}
          <Do icon="twice" name="Duplicate" title="Duplicate  ⌘D" act={duplicate} off={!some} />
          <Do icon="trash" name="Delete" title="Delete  ⌫" act={remove} off={!sel} />
        </div>
      </div>
      {!phone && <Playing />}
      {!phone && (
        <div className="sight">
          <Showing />
          <Closer />
        </div>
      )}
    </div>
  );
}
const KIT: [Tool, IconName, string][] = [
  ["select", "select", "Select and move  V"],
  ["blade", "blade", "Cut where you click  B"],
  ["slip", "slip", "Slide the footage inside a shot  Y"],
  ["comment", "comment", "Leave a note for Claude  C"],
];
const Do = ({ icon, name, title, act, off }: { icon?: IconName; name: string; title?: string; act: () => void; off?: boolean }) => (
  <button className="does-one" title={title} disabled={off} onClick={() => act()}>
    {icon && <Icon name={icon} />}
    <span>{name}</span>
  </button>
);

/** How many pixels a moment takes when the whole film is in sight. It holds still while the film gets a little longer or shorter, or every cut would move everything under the hand. */
function useFit(wide: number, end: number, zoom: number): number {
  const had = useRef({ fit: 0, zoom: -1 }),
    h = had.current,
    room = Math.max(60, wide - GUTTER - 40),
    now = room / Math.max(1000, end),
    full = h.fit * end;
  if (!h.fit || (zoom === 0 && !dragging() && (h.zoom !== 0 || full > room + 24 || full < room * 0.72))) h.fit = now;
  h.zoom = zoom;
  return h.fit;
}
/** What the hand is doing, in frames. */
function Tug({ px }: { px: number }) {
  const t = use((s) => s.tug);
  return t ? (
    <output className="tug" style={{ left: GUTTER + t.at * px }}>
      {t.says}
    </output>
  ) : null;
}

/** The line that says what a drag has caught on. */
function Caught({ px }: { px: number }) {
  const at = use((s) => s.caught);
  return at === undefined ? null : <i className="caught" style={{ left: GUTTER + at * px }} />;
}

export const closer = (by: number) => set({ zoom: Math.max(0, Math.min(6, get().zoom + by)) });
function Closer() {
  const snapping = use((s) => s.snap),
    zoom = use((s) => s.zoom);
  return (
    <div className="closer">
      <button
        className="quiet"
        title="Catch on cuts and beats  N"
        aria-label="Snap"
        aria-pressed={snapping}
        onClick={() => set({ snap: !snapping })}
      >
        <Icon name="snap" size={16} />
      </button>
      <button className="quiet small" title="See more of the film  −" aria-label="Zoom out" onClick={() => closer(-1)}>
        <Icon name="minus" size={13} />
      </button>
      <input
        className="zoom"
        type="range"
        min={0}
        max={6}
        step={0.01}
        value={zoom}
        aria-label="Zoom"
        onChange={(e) => set({ zoom: Number(e.target.value) })}
        style={{ "--to": `${(zoom / 6) * 100}%` } as React.CSSProperties}
      />
      <button className="quiet small" title="Come closer  =" aria-label="Zoom in" onClick={() => closer(1)}>
        <Icon name="plus" size={13} />
      </button>
    </div>
  );
}

/** From one row of titles, or of sounds, to the next. */
const WORDS = 28,
  SOUNDS = 30;
const MARKS: Record<string, IconName> = { titles: "type", over: "layer", sounds: "sound", music: "music" };
function Lane({
  name,
  kind,
  rows = 1,
  tall = SOUNDS,
  children,
}: {
  name: string;
  kind: string;
  rows?: number;
  tall?: number;
  children: React.ReactNode;
}) {
  const off = use((s) => s.off.includes(kind)),
    heard = kind === "sounds" || kind === "music";
  const flip = () => set({ off: off ? get().off.filter((k) => k !== kind) : [...get().off, kind] });
  return (
    <div className={`lane ${kind}`} data-off={off} style={rows > 1 ? { height: rows * tall - 4 } : undefined}>
      <div className="gut">
        <i className="mark">
          <Icon name={MARKS[kind]!} size={16} />
        </i>
        <span>{name}</span>
        <button
          className="quiet small switch"
          role="switch"
          aria-checked={!off}
          aria-label={`${heard ? "Hear" : "See"} ${name.toLowerCase()}`}
          title={
            off ? (heard ? "Silent. Press to hear it" : "Hidden. Press to see it") : heard ? "Press to silence it" : "Press to hide it"
          }
          onClick={flip}
        >
          <Icon name={heard ? (off ? "mute" : "sound") : off ? "eyeoff" : "eye"} size={15} />
        </button>
      </div>
      <div className="track">{children}</div>
    </div>
  );
}

function Ruler({
  px,
  end,
  fps,
  view,
  onScrub,
}: {
  px: number;
  end: number;
  fps: number;
  view: Stretch;
  onScrub: (e: React.PointerEvent) => void;
}) {
  const [under, tuck] = useState(""),
    notes = use((s) => s.notes),
    whole = [1, 2, 5, 10, 15].filter((f) => Number.isInteger(fps / f)).map((f) => (f * 1000) / fps),
    step = [...whole, 1000, 2000, 5000, 10000, 30000, 60000, 300000].find((s) => s * px > 74) ?? 600000,
    marks = Math.floor(end / step) + 1;
  // A note under the pen steps aside, so both can be seen and pressed.
  const track = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      time.watch((ms) =>
        tuck(
          notes
            .filter((n) => Math.abs(n.at_ms - ms) * px < 12)
            .map((n) => n.id)
            .join(" "),
        ),
      ),
    [notes, px],
  );
  const label = (ms: number) =>
    `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}${step < 1000 ? `:${String(Math.round(((ms % 1000) * fps) / 1000)).padStart(2, "0")}` : ""}`;
  // Only the marks in view are built. Each mark is one span, and a long film has hundreds.
  const first = Math.max(0, Math.floor(view.a / (step * px))),
    last = Math.min(marks - 1, Math.ceil(view.b / (step * px)));
  return (
    <div className="ruler" onPointerDown={onScrub}>
      <div className="gut" />
      <div className="track" ref={track} style={{ "--step": `${(step * px) / 5}px` } as React.CSSProperties}>
        {Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => first + k).map((i) => (
          <span key={i} style={{ left: i * step * px }}>
            {label(i * step)}
          </span>
        ))}
        {notes.map((n) => (
          <button
            key={n.id}
            className="flag"
            data-done={n.done}
            data-under={under.split(" ").includes(n.id)}
            style={{ left: n.at_ms * px }}
            aria-label={`Note: ${n.text}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              time.set(n.at_ms);
              set({ note: n.id, playing: false });
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** What Claude touched and nobody has said yes to. */
function useBy(): Set<string> {
  const project = use((s) => s.project),
    kept = use((s) => s.kept);
  return useMemo(() => new Set(claudes({ project, kept } as Parameters<typeof claudes>[0]).flatMap((e) => e.touched)), [project, kept]);
}

// ---- The shots.

function Shots({ all, px, edit, msAt, near }: { all: Span[]; px: number; edit: Edit; msAt: (x: number) => number; near: Near }) {
  const sel = use((s) => s.sel),
    also = use((s) => s.also),
    open = use((s) => s.open),
    tool = use((s) => s.tool),
    by = useBy();
  const [lift, setLift] = useState<{ id: string; dx: number; to: number }>(),
    [knife, setKnife] = useState<number>();
  const from = lift ? all.findIndex((s) => s.clip.id === lift.id) : -1;
  /** While a shot is held, the others make room for it. */
  const shift = (i: number) =>
    !lift || i === from ? 0 : i > from && i <= lift.to ? -all[from]!.ms * px : i < from && i >= lift.to ? all[from]!.ms * px : 0;
  const grab = (e: React.PointerEvent, s: Span, i: number) => {
    if (e.button) return;
    if (tool === "blade") {
      e.stopPropagation();
      const at = snap(msAt(e.clientX), px, edit, s.clip.id);
      cut("Cut the shot", [{ do: "split", at }]);
      return;
    }
    if (tool === "comment") {
      e.stopPropagation();
      time.set(msAt(e.clientX));
      return say("Now click the spot in the picture");
    }
    if (pick(`clips/${s.clip.id}`, e)) return e.stopPropagation();
    // What moves inside the shot can only be seen while the shot is on the screen.
    if (tool === "slip" && (time.get() < s.start || time.get() >= s.end)) time.set(s.start + s.ms / 2);
    set({ sel: `clips/${s.clip.id}`, panel: undefined, ...(tool === "slip" && { playing: false }) });
    if (tool === "slip") {
      begin();
      const start = edit,
        [low, high] = reach(start, s.clip.id, "slip");
      return drag(
        e,
        (dx) => {
          const want = Math.round((-dx / px) * speedAt(s.clip, 0)),
            by = Math.max(low, Math.min(high, want)),
            c = by ? cuts(start, [{ do: "slip", clip: s.clip.id, by_ms: by }]) : [];
          if (c && preview(c)) tug(s.start + s.ms / 2, by === want ? frames(by, start) : by < 0 ? "First frame" : "Last frame");
        },
        () => commit("Slipped the shot"),
      );
    }
    drag(
      e,
      (dx) => {
        const middle = s.start + s.ms / 2 + dx / px,
          others = all.filter((_, n) => n !== i);
        let to = others.findIndex(
          (o) => middle < o.start + o.ms / 2 - (all.indexOf(o) > i ? s.ms : 0) + (all.indexOf(o) > i ? s.ms / 2 : -0),
        );
        if (to < 0) to = others.length;
        setLift({ id: s.clip.id, dx, to });
      },
      (moved) => {
        // A press on a shot that isn't showing goes to it, so what you set is what you see.
        if (!moved) {
          const t = time.get();
          if (t < s.start || t >= s.end) time.set(Math.max(s.start, Math.min(s.end - 1, msAt(e.clientX))));
          return;
        }
        setLift((l) => {
          if (l && l.to !== i) {
            const rest = all.filter((_, n) => n !== i);
            queueMicrotask(() => carry(s.clip.id, l.to ? rest[l.to - 1]!.clip.id : null));
          }
          return undefined;
        });
      },
    );
  };
  return (
    <div
      className="lane shots"
      onPointerMove={(e) => {
        if (tool === "blade") setKnife(snap(msAt(e.clientX), px, edit));
      }}
      onPointerLeave={() => setKnife(undefined)}
    >
      <div className="gut">
        <i className="mark">
          <Icon name="film" size={16} />
        </i>
        <span>Picture</span>
      </div>
      <div className="track">
        {all.map((s, i) => {
          const held = lift?.id === s.clip.id,
            x = s.start * px + (held ? lift.dx : shift(i)),
            w = Math.max(2, s.ms * px - 1);
          // A shot that is not in view is not built, unless it is open or held.
          if (!held && open !== s.clip.id && !near(`clips/${s.clip.id}`, x, w)) return null;
          return (
            <Shot
              key={s.clip.id}
              s={s}
              px={px}
              picked={sel === `clips/${s.clip.id}` || also.includes(`clips/${s.clip.id}`)}
              open={open === s.clip.id}
              n={i + 1}
              byClaude={by.has(`clips/${s.clip.id}`)}
              held={held}
              edit={edit}
              x={x}
              sliding={!!lift && lift.id !== s.clip.id}
              onGrab={(e) => grab(e, s, i)}
            />
          );
        })}
        {(edit.transitions ?? []).map((t) => {
          const i = all.findIndex((s) => s.clip.id === t.after);
          if (!(i >= 0 && all[i + 1] && !lift)) return null;
          const w = Math.max(16, t.ms * px),
            cut = all[i]!.end;
          return near(`transitions/${t.id}`, cut * px - w - 2, 2 * w + 4) ? (
            <Seam key={t.id} t={t} cut={cut} px={px} byClaude={by.has(`transitions/${t.id}`)} />
          ) : null;
        })}
        {tool === "blade" && knife !== undefined && <i className="knife" style={{ left: knife * px }} />}
        <Beats all={all} px={px} edit={edit} near={near} />
      </div>
    </div>
  );
}
/** The beats of the music, under the shots. One that a cut lands on is lit, so you can see the rhythm of the edit. */
function Beats({ all, px, edit, near }: { all: Span[]; px: number; edit: Edit; near: Near }) {
  const m = edit.music,
    beats = use((s) => (m?.source ? s.footage[m.source]?.beats : undefined)),
    end = total(edit),
    cutsAt = useMemo(() => all.slice(1).map((s) => s.start), [all]);
  return (
    <>
      {(beats ?? [])
        .map((b) => ({ ...b, at: b.t - (m?.in ?? 0) }))
        .filter((b) => b.at > 0 && b.at < end && near("", b.at * px, 4))
        .map((b) => {
          const hit = cutsAt.some((c) => Math.abs(c - b.at) < 45);
          return (
            <i
              key={b.t}
              className="beat"
              data-hit={hit}
              title={hit ? "This cut lands on the beat" : "A beat"}
              style={{ left: b.at * px }}
            />
          );
        })}
    </>
  );
}

function Shot({
  s,
  n,
  px,
  x,
  picked,
  open,
  byClaude,
  held,
  sliding,
  edit,
  onGrab,
}: {
  s: Span;
  n: number;
  px: number;
  x: number;
  picked: boolean;
  open: boolean;
  byClaude: boolean;
  held: boolean;
  sliding: boolean;
  edit: Edit;
  onGrab: (e: React.PointerEvent) => void;
}) {
  const about = use((st) => st.footage[s.clip.source]),
    w = Math.max(2, s.ms * px - 1),
    id = s.clip.id;
  const trim = (edge: "in" | "out") => (e: React.PointerEvent) => {
    if (e.button) return;
    set({ sel: `clips/${id}`, playing: false });
    begin();
    const start = edit,
      k = edit.clips.findIndex((c) => c.id === id),
      left = edit.clips[edge === "in" ? k - 1 : k],
      right = edit.clips[edge === "in" ? k : k + 1];
    const own = reach(start, id, edge),
      other = edge === "in" ? left && reach(start, left.id, "out") : right && reach(start, right.id, "in");
    const song = start.music?.source,
      { footage } = get();
    const pickTrim = trimSnap(start, s, edge, (song && footage[song]?.beats) || [], time.get(), footage[s.clip.source]?.words);
    drag(
      e,
      (dx, _dy, m) => {
        const hit = pickTrim(dx / px, px, m, get().snap);
        const at = edge === "in" ? s.start : s.end,
          want = hit?.by ?? dx / px;
        if (get().caught !== hit?.at) set({ caught: hit?.at });
        // It stops where the footage does, on both sides when the cut itself is moved.
        const low = Math.max(own[0], m.altKey && other ? other[0] : -Infinity),
          high = Math.min(own[1], m.altKey && other ? other[1] : Infinity),
          by = Math.max(low, Math.min(high, want)),
          out = by > want ? edge === "in" || m.altKey : edge === "out" || m.altKey;
        const limit = by !== want && out ? (edge === "in" ? "First frame" : "Last frame") : undefined;
        if (Math.abs(by) < 500 / start.canvas.fps) {
          preview([]);
          return tug(at, hit?.label ?? limit ?? "0");
        }
        const c = cuts(start, [m.altKey ? { do: "roll", at, by_ms: by } : { do: "ripple", clip: id, edge, by_ms: by }]);
        if (!c || !preview(c)) {
          set({ caught: undefined, tug: undefined });
          return;
        }
        const fixed = edge === "in" && !m.altKey,
          cutAt = fixed ? at : at + by;
        time.set(edge === "in" ? cutAt + 1 : Math.max(0, cutAt - 45));
        tug(cutAt, hit?.label ?? limit ?? frames(fixed ? -by : by, start));
      },
      (moved) => {
        commit(edge === "in" ? "Trimmed the start" : "Trimmed the end");
        if (moved && Array.isArray(s.clip.speed))
          say("This shot's speed changes along the way, so it can be trimmed shorter but not longer");
      },
    );
  };
  return (
    <div
      className="item shot"
      data-at={`clips/${id}`}
      tabIndex={0}
      role="button"
      aria-label={about?.name ?? id}
      aria-pressed={picked}
      data-open={open}
      data-held={held}
      data-sliding={sliding}
      style={{ width: w, transform: `translateX(${x}px)` }}
      onPointerDown={onGrab}
      onDoubleClick={() => set({ open: open ? undefined : id })}
      onFocus={() => {}}
    >
      <div className="film">
        {about &&
          (w < SLIVER && about.strip ? (
            <Sliver clip={s.clip} ms={s.ms} about={about} />
          ) : (
            <Film clip={s.clip} ms={s.ms} width={w} about={about} />
          ))}
      </div>
      {/* The mark that Claude was here never goes: before the number, then instead of it, then as a line along the foot. */}
      {byClaude && w <= 28 && <i className="mine" title="Claude changed this" />}
      {w > (byClaude ? 28 : n > 9 ? 29 : 22) && (
        <span className="name" title={byClaude ? "Claude changed this" : undefined} data-claude={byClaude}>
          {byClaude && <i className="touch" />}
          {(!byClaude || w > 42) && <b>{n}</b>}
          {about && w > about.name.length * 5.6 + 40 && <span>{about.name}</span>}
        </span>
      )}
      <i className="edge in" onPointerDown={trim("in")} />
      <i className="edge out" onPointerDown={trim("out")} />
    </div>
  );
}

/** A transition lies over its cut, as wide as it is long. Pull an end to make it longer. */
function Seam({ t, cut, px, byClaude }: { t: NonNullable<Edit["transitions"]>[number]; cut: number; px: number; byClaude: boolean }) {
  const at = `transitions/${t.id}`,
    sel = use((s) => s.sel === at),
    swap = use((s) => s.moves.find((m) => m.id === t.transition)?.swap ?? 0.5),
    w = Math.max(16, t.ms * px);
  const pull = (side: 1 | -1) => (e: React.PointerEvent) => {
    if (e.button) return;
    set({ sel: at, playing: false });
    begin();
    drag(
      e,
      (dx) =>
        preview([
          {
            do: "set",
            at,
            values: { ms: Math.max(80, Math.min(5000, Math.round(t.ms + (side * dx) / px / (side > 0 ? 1 - swap : swap)))) },
          } as Command,
        ]),
      () => commit("Changed how long the transition takes"),
    );
  };
  return (
    <div
      className="item seam"
      data-at={at}
      role="button"
      tabIndex={0}
      aria-label="Transition"
      aria-pressed={sel}
      data-claude={byClaude}
      style={{ width: w, transform: `translateX(${cut * px - w * swap - 1}px)`, "--cut": `${swap * 100}%` } as React.CSSProperties}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (!e.button) {
          set({ sel: at, panel: undefined, playing: false });
          time.set(cut);
        }
      }}
    >
      <b>
        <Icon name="join" size={10} />
      </b>
      <i className="edge in" onPointerDown={pull(-1)} />
      <i className="edge out" onPointerDown={pull(1)} />
    </div>
  );
}

/** How tall the shots lie. */
const TALL = 64;
/** Below this many pixels a shot is a sliver. */
const SLIVER = 24;
/** One picture of a filmstrip, made once however many shots show it. */
const tiles = new Map<string, string>();
function tile(url: string, n: number, k: number, film: HTMLImageElement): string {
  const key = `${url} ${k}`,
    known = tiles.get(key);
  if (known) return known;
  const cw = film.naturalWidth / n,
    c = document.createElement("canvas");
  c.height = 144;
  c.width = Math.max(1, Math.round((144 * cw) / film.naturalHeight));
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(film, k * cw, 0, cw, film.naturalHeight, 0, 0, c.width, c.height);
  const url2 = c.toDataURL("image/jpeg", 0.85);
  tiles.set(key, url2);
  return url2;
}
/** A long film seen whole has hundreds of shots a few pixels wide. A canvas each would stall the screen, so they share pictures. */
function Sliver({ clip, ms, about }: { clip: Clip; ms: number; about: Footage }) {
  const film = strip(about.strip!),
    [, loaded] = useState(film.complete && film.naturalWidth > 0);
  useEffect(() => {
    if (film.complete && film.naturalWidth) return loaded(true);
    const on = () => loaded(true);
    film.addEventListener("load", on, { once: true });
    return () => film.removeEventListener("load", on);
  }, [film]);
  if (!film.complete || !film.naturalWidth) return null;
  const n = about.stripCount ?? 1,
    k = Math.max(0, Math.min(n - 1, Math.floor((sourceAt(clip, ms / 2) / 1000) * (about.stripFps ?? 1)))),
    picture = tile(about.strip!, n, k, film);
  const size = `${(TALL * film.naturalWidth) / n / film.naturalHeight}px 100%`;
  return <i className="still" style={{ backgroundImage: `url(${picture})`, backgroundSize: size, backgroundPosition: "center" }} />;
}

/** The frames that really play there, slow parts and all. */
export function Film({
  clip,
  ms,
  width,
  about,
  height = TALL,
}: {
  clip: Clip;
  ms: number;
  width: number;
  about: Footage;
  height?: number;
}) {
  const out = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = out.current!,
      film = about.strip || about.still ? strip(about.strip ?? about.url) : undefined;
    if (!film) return;
    const draw = () => {
      const k = Math.min(2, 16000 / width),
        w = (c.width = Math.round(width * k)),
        h = (c.height = height * k),
        g = c.getContext("2d")!,
        n = about.stripCount ?? 1,
        cw = film.naturalWidth / n,
        ch = film.naturalHeight,
        one = (h * cw) / ch;
      g.imageSmoothingQuality = "high";
      // A photo fills its shot, unless that would leave only a thin slice of it.
      if (about.still && w < one * 2.6) {
        const k = Math.max(w / cw, h / ch);
        g.drawImage(film, (cw - w / k) / 2, (ch - h / k) / 2, w / k, h / k, 0, 0, w, h);
        return;
      }
      // A shot narrower than one picture shows the middle of it, where the thing that was filmed usually is.
      if (w < one) {
        const cell = Math.min(n - 1, Math.floor((sourceAt(clip, ms / 2) / 1000) * (about.stripFps ?? 1))),
          part = (cw * w) / one;
        g.drawImage(film, cell * cw + (cw - part) / 2, 0, part, ch, 0, 0, w, h);
        return;
      }
      // Whole pictures only: they give a little at the sides, or at the top and foot, so that they fill the shot exactly.
      const count = Math.max(1, Math.round(w / one)),
        wide = w / count,
        k0 = Math.max(wide / cw, h / ch),
        sw = Math.min(cw - 1, wide / k0),
        sh = h / k0;
      for (let i = 0; i < count; i++) {
        const at = sourceAt(clip, ((i + 0.5) / count) * ms),
          cell = Math.min(n - 1, Math.floor((at / 1000) * (about.stripFps ?? 1)));
        g.drawImage(film, cell * cw + (cw - sw) / 2, (ch - sh) / 2, sw, sh, i * wide, 0, wide + 0.5, h);
      }
    };
    if (film.complete && film.naturalWidth) draw();
    else film.addEventListener("load", draw, { once: true });
    return () => film.removeEventListener("load", draw);
  }, [clip, ms, width, about, height]);
  return <canvas ref={out} />;
}

// ---- What lies above and below.

const slide = (e: React.PointerEvent, at: string, from: number, px: number, edit: Edit, why: string) => {
  if (e.button) return;
  if (pick(at, e)) return e.stopPropagation();
  // Things that are picked together move together. A press without a drag picks this one alone.
  const group = chosen().includes(at) && get().also.length ? chosen().filter((x) => /^(titles|over|sounds)/.test(x)) : [at];
  if (group.length < 2) set({ sel: at });
  set({ panel: undefined });
  begin();
  const starts = group.map((x) => {
      const [list, id] = x.split("/") as ["sounds", string];
      return [x, edit[list]!.find((y) => y.id === id)!.at] as const;
    }),
    first = Math.min(...starts.map((x) => x[1]));
  drag(
    e,
    (dx) => {
      const by = Math.max(-first, Math.round(snap(from + dx / px, px, edit)) - from);
      if (preview(starts.map(([x, was]) => ({ do: "set", at: x, values: { at: Math.round(was + by) } }) as Command)))
        tug(from + by, frames(by, edit));
    },
    (moved) => {
      commit(group.length > 1 ? `Moved ${group.length} things` : why);
      if (!moved && group.length > 1) set({ sel: at });
    },
  );
};
function Word({ scene, floor, px, edit }: { scene: NonNullable<Edit["titles"]>[number]; floor: number; px: number; edit: Edit }) {
  const at = `titles/${scene.id}`,
    sel = useMine(at),
    text = said(scene.params) || scene.id;
  const pull = (edge: "in" | "out") => (e: React.PointerEvent) => {
    if (e.button) return;
    set({ sel: at });
    begin();
    const end = scene.at + scene.ms;
    drag(
      e,
      (dx) => {
        const to = Math.round(snap((edge === "in" ? scene.at : end) + dx / px, px, edit)),
          from = edge === "in" ? Math.max(0, Math.min(end - 100, to)) : scene.at,
          ms = edge === "in" ? end - from : Math.max(100, to - scene.at);
        if (preview([{ do: "set", at, values: { at: from, ms } } as Command]))
          tug(edge === "in" ? from : from + ms, `${(ms / 1000).toFixed(2)}s`);
      },
      () => commit("Changed how long the words stay"),
    );
  };
  // Picking words that aren't on the screen goes to them, or what is set about them couldn't be seen.
  const seen = () => {
    const t = time.get();
    if (!get().playing && (t < scene.at || t >= scene.at + scene.ms)) time.set(scene.at + scene.ms / 2);
  };
  return (
    <div
      className="item word"
      data-at={at}
      role="button"
      tabIndex={0}
      aria-pressed={sel}
      style={{ width: scene.ms * px - 2, transform: `translate(${scene.at * px}px, ${floor * WORDS}px)` }}
      onPointerDown={(e) => slide(e, at, scene.at, px, edit, "Moved the words")}
      onClick={seen}
    >
      <span>{text}</span>
      <i className="edge in" onPointerDown={pull("in")} />
      <i className="edge out" onPointerDown={pull("out")} />
    </div>
  );
}
function Over({ item, px, edit, near }: { item: NonNullable<Edit["over"]>[number]; px: number; edit: Edit; near: Near }) {
  const at = `over/${item.id}`,
    sel = useMine(at),
    about = use((s) => s.footage[item.source]),
    ms = long(item, edit.canvas.fps),
    w = ms * px - 2;
  if (!near(at, item.at * px, w)) return null;
  return (
    <div
      className="item shot small"
      data-at={at}
      role="button"
      tabIndex={0}
      aria-label={about?.name}
      aria-pressed={sel}
      style={{ width: w, transform: `translateX(${item.at * px}px)` }}
      onPointerDown={(e) => slide(e, at, item.at, px, edit, "Moved the shot on top")}
    >
      <div className="film">{about && <Film clip={item} ms={ms} width={w} about={about} height={32} />}</div>
    </div>
  );
}
/** Things that would lie on top of each other go one under the other, up to three deep. */
function shelve(items: { id: string; left: number; right: number }[]): Map<string, number> {
  const rows: number[] = [],
    out = new Map<string, number>();
  for (const x of items.toSorted((a, b) => a.left - b.left)) {
    let i = rows.findIndex((end) => end <= x.left);
    if (i < 0) i = rows.length < 3 ? rows.length : rows.indexOf(Math.min(...rows));
    rows[i] = x.right;
    out.set(x.id, i);
  }
  return out;
}
/** A sound ends where the last of it can be heard. */
const heard = (p: { ms: number; shape: number[] } | undefined) =>
  p ? (p.ms * (p.shape.findLastIndex((v) => v > 0.03) + 1)) / p.shape.length : 400;
const letters = (name: string) => name.length * 6 + 16;
/** The whole name where there is room, or else its first word, as a comic would letter it. */
const lettered = (sound: string, room: number) => {
  const all = called(sound).replace(/ \d+$/, ""),
    one = all.split(" ")[0]!;
  return letters(all) <= room ? all : letters(one) <= room ? one : undefined;
};
/** Each sound takes the room of itself, and of its name where that has to stand beside it. */
const stack = (edit: Edit, px: number, pack: Record<string, { ms: number; hit: number; shape: number[] }>) =>
  shelve(
    (edit.sounds ?? []).map((s) => {
      const p = pack[s.sound],
        left = (s.at - (p?.hit ?? 0)) * px,
        w = Math.max(6, heard(p) * px);
      return { id: s.id, left, right: left + w + 3 };
    }),
  );
/** A sound at its true length, lying so that its hit is on the moment it belongs to. */
function Hit({
  sound,
  floor,
  px,
  edit,
  byClaude,
}: {
  floor: number;
  sound: NonNullable<Edit["sounds"]>[number];
  px: number;
  edit: Edit;
  byClaude: boolean;
}) {
  const at = `sounds/${sound.id}`,
    sel = useMine(at),
    p = use((s) => s.pack[sound.sound]),
    w = Math.max(6, heard(p) * px),
    hit = (p?.hit ?? 0) * px,
    name = lettered(sound.sound, w),
    fits = !!name;
  const loud = 10 ** ((sound.gain_db ?? 0) / 20),
    all = p?.shape ?? [],
    most = Math.max(0.01, ...all),
    one = ((p?.ms ?? 400) * px) / Math.max(1, all.length);
  // Upright strokes, as loud as they are tall. Under a name they stay below it.
  const tall = fits ? 9 : 18,
    bars = Array.from({ length: Math.max(1, Math.floor((w - 6) / 3)) }, (_, i) => {
      const x = 3 + i * 3,
        v = Math.max(0, ...all.slice(Math.floor((x - 2) / one), Math.ceil((x + 2) / one))) / most;
      return `M${x} 23v${(-Math.max(0.01, v * tall * Math.min(1, 0.45 + 0.55 * loud))).toFixed(1)}`;
    }).join("");
  return (
    <div
      className="item hit"
      title={fits ? undefined : called(sound.sound)}
      data-at={at}
      role="button"
      tabIndex={0}
      aria-pressed={sel}
      aria-label={called(sound.sound)}
      data-claude={byClaude}
      style={{ width: w, transform: `translate(${sound.at * px - hit}px, ${floor * SOUNDS}px)` }}
      onPointerDown={(e) => slide(e, at, sound.at, px, edit, "Moved the sound")}
    >
      <svg width={w} height="26" aria-hidden="true">
        <path className="body" d={bars} />
      </svg>
      {byClaude && fits && <i className="touch" />}
      <span
        data-in={fits}
        style={{ left: fits ? (byClaude ? 16 : 7) + Math.max(0, hit - sound.at * px, name && hit + letters(name) < w ? hit : 0) : w + 6 }}
      >
        {name ?? called(sound.sound).replace(/ \d+$/, "")}
      </span>
    </div>
  );
}
/** The sound itself, one stroke for each moment of it. */
export function Shape({ of }: { of: string }) {
  const p = use((s) => s.pack[of]);
  if (!p) return null;
  return (
    <svg className="shape" width={p.shape.length * 2.5} height="16" viewBox={`0 0 ${p.shape.length * 2.5} 16`} aria-hidden="true">
      <path
        d={p.shape.map((v, i) => `M${i * 2.5 + 0.7} ${8 - 0.4 - v * 7}V${8 + 0.4 + v * 7}`).join("")}
        stroke="currentColor"
        strokeWidth="1.2"
      />
    </svg>
  );
}

function Music({ edit, px, end }: { edit: Edit; px: number; end: number }) {
  const m = edit.music,
    about = use((s) => (m?.source ? s.footage[m.source] : undefined)),
    out = useRef<HTMLCanvasElement>(null),
    theme = use((s) => s.theme),
    sel = use((s) => s.sel === "music"),
    from = m?.in ?? 0,
    width = end * px - 2;
  useEffect(() => {
    const c = out.current,
      peaks = about?.peaks;
    if (!c || !peaks || width < 1) return;
    const k = Math.min(2, 16000 / width),
      w = (c.width = Math.round(width * k)),
      h = (c.height = 36 * k),
      g = c.getContext("2d")!,
      per = about.peaksPerSecond ?? 100;
    // Upright strokes on the floor of the lane, each the loudest moment it covers.
    const step = 3 * k;
    g.strokeStyle = getComputedStyle(c).color;
    g.lineWidth = 1.25 * k;
    for (let x = step; x < w - k * 3; x += step) {
      const a = ((((x - step / 2) / w) * end + from) / 1000) * per,
        b = ((((x + step / 2) / w) * end + from) / 1000) * per;
      let top = 0;
      for (let j = Math.max(0, Math.floor(a)); j <= b; j++) top = Math.max(top, peaks[j] ?? 0);
      const v = top ** 0.75;
      g.beginPath();
      g.moveTo(x, h - 4 * k);
      g.lineTo(x, h - 4 * k - Math.max(0.01, v * h * 0.55));
      g.stroke();
    }
  }, [about, width, end, from, theme]);
  // With no shots yet there is no length to draw it along.
  if (!about || width < 1) return null;
  const top = Math.max(0, (get().project.edit.sources[m!.source!]?.ms ?? Infinity) - Math.min(end, 1000));
  // Pulling it along moves the song under the film. The beats are drawn on it, so one can be laid right on a cut.
  const slip = (e: React.PointerEvent) => {
    if (e.button) return;
    e.stopPropagation();
    set({ sel: "music", panel: undefined });
    begin();
    drag(
      e,
      (dx) => {
        const to = Math.round(Math.max(0, Math.min(top, from - dx / px)));
        if (preview([{ do: "set", at: "music", values: { in: to } } as unknown as Command]))
          tug(time.get(), to ? `From ${short(to)}` : "From its start");
      },
      () => commit("Moved the song under the film"),
    );
  };
  return (
    <Lane name="Music" kind="music">
      <div
        className="item song"
        data-at="music"
        data-silent={m!.off}
        role="button"
        tabIndex={0}
        aria-label={`Music: ${about.name}`}
        aria-pressed={sel}
        style={{ width }}
        onPointerDown={slip}
      >
        <b>{about.name}</b>
        <canvas ref={out} />
        {(about.beats ?? [])
          .filter((b) => b.strong && b.t - from >= 0 && b.t - from < end)
          .map((b) => (
            <i key={b.t} style={{ left: (b.t - from) * px }} />
          ))}
      </div>
    </Lane>
  );
}
