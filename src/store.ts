// Everything the screen shows. The edit only ever changes through the core's commands, the same ones an agent uses.
import { useSyncExternalStore } from "react";
import {
  addSource,
  apply,
  difference,
  open,
  standing as stands,
  trim,
  undo as undoChange,
  type Command,
  type Cut,
  type Edit,
  type Project,
  type Word,
} from "../core/index.ts";
import type { Move } from "./picture.ts";
import type { Hit } from "./sound.ts";
import { spans, total } from "./time.ts";

/** What the screen knows about a file besides what the edit says. */
export interface Footage {
  url: string;
  name: string;
  /** a photo */ still?: boolean;
  /** has sound worth playing */ heard?: boolean;
  strip?: string;
  stripFps?: number;
  stripCount?: number;
  peaks?: number[];
  peaksPerSecond?: number;
  beats?: { t: number; strong: boolean }[];
  /** what is said, once somebody has listened */ words?: Word[];
}
export interface Note {
  id: string;
  at_ms: number;
  point?: [number, number];
  text: string;
  who: "you" | "claude";
  reply?: string;
  done?: boolean;
}
export type Tool = "select" | "blade" | "slip" | "comment";
/** The project folder, when Hypjam Lite runs on this computer. */
export interface Room {
  name: string;
  folder: string;
  /** the line that connects an agent */ connect: string;
}
/** What a person did, on its way to the project folder. */
export type Did = { id: string; why: string; commands: Command[] } | { id: string; undo: string };
export interface Shown {
  name: string;
  project: Project;
  footage: Record<string, Footage>;
  pack: Record<string, Hit>;
  moves: Move[];
  notes: Note[];
  kept: string[];
  /** What is picked, such as "clips/glide". */ sel: string | undefined;
  /** What is picked besides it. */ also: string[];
  /** What a drag has done so far, and where. */ tug?: { at: number; says: string } | undefined;
  /** The shot whose curves are unfolded under it. */ open: string | undefined;
  tool: Tool;
  playing: boolean;
  loop: boolean;
  snap: boolean;
  zoom: number;
  note: string | undefined;
  panel: "export" | undefined;
  library: boolean;
  /** The settings, where the window is too narrow to always show them. */ side: boolean;
  theme: "dark" | "light";
  before: boolean;
  bin: "claude" | "footage" | "sounds" | "moves" | "titles";
  /** The title you are typing in, on the picture. */ typing?: string;
  flash: string | undefined;
  /** The file being read just now, and how many are left to go. */
  reading: { name: string; at: number; of: number } | undefined;
  full: boolean;
  /** How fast it runs by J and L, below nothing backwards. Nothing while it stands or plays. */ pace: number;
  /** The sheet of keys is open. */ keys: boolean;
  /** The menu under the right button, and where. */ menu:
    { x: number; y: number; on: "shot" | "words" | "over" | "song" | "sound" | "join" | "none"; ms?: number } | undefined;
  /** Tracks switched off while you work. The edit itself keeps them. */ off: string[];
  /** The moment a drag has caught on, for the line that shows it. */ caught: number | undefined;
  /** How far the video being made is, from 0 to 1. */ recording: number | undefined;
  /** The project folder this window is working on, when there is one. */ room: Room | undefined;
  /** What Claude is doing just now. */ busy: string | undefined;
}

let state: Shown;
const heard = new Set<() => void>();
export const get = () => state;
/** Picking something puts an open note away, unless the same press opens one. */
export const set = (next: Partial<Shown>) => {
  const patch = { ...(next.sel && { note: undefined }), ...("sel" in next && state?.also.length && { also: [] }), ...next };
  // Nothing new: tell nobody, so the screen does not draw the same thing again.
  if (state && (Object.keys(patch) as (keyof Shown)[]).every((k) => Object.is(state[k], patch[k]))) return;
  state = { ...state, ...patch };
  heard.forEach((f) => f());
};
const listen = (f: () => void) => {
  heard.add(f);
  return () => {
    heard.delete(f);
  };
};
export function use<T>(pick: (s: Shown) => T): T {
  return useSyncExternalStore(listen, () => pick(state));
}
export const useEdit = () => use((s) => s.project.edit);

// ---- The playhead moves sixty times a second, so it is told to those who draw it and not through React.
let now = 0;
// A slide can stop playback far from the selected shot. Only follow again on a new seek.
let heldSelection: string | undefined;
const watchers = new Set<(ms: number) => void>();
export const time = {
  get: () => now,
  set(ms: number, keep?: string) {
    heldSelection = keep;
    now = Math.max(0, Math.min(total(state.project.edit), ms));
    watchers.forEach((f) => f(now));
  },
  watch(f: (ms: number) => void) {
    watchers.add(f);
    f(now);
    return () => {
      watchers.delete(f);
    };
  },
};

export const YOU = { kind: "person", id: "you" } as const;
let count = 0;
const fresh = () => `you-${Date.now().toString(36)}-${++count}`;
let flashing = 0;
export function say(text: string) {
  set({ flash: text });
  clearTimeout(flashing);
  flashing = window.setTimeout(() => set({ flash: undefined }), 3200);
}

// ---- A drag shows its result all the way, and is one change when let go.
let base: Project | undefined;
/** Set by live.ts: carries what a person did to the project folder. */
export const wire: { did?: (d: Did) => void; kept?: (ids: string[], on: boolean) => void; note?: (n: Note | string) => void } = {};
let arrived: Project | undefined;
/** The project changed somewhere else. A drag that is going on is left alone until it ends. */
export function receive(p: Project) {
  if (base) {
    arrived = p;
    return;
  }
  arrived = undefined;
  const gone = state.open && !p.edit.clips.some((c) => c.id === state.open);
  set({ project: p, ...(gone && { open: undefined }) });
  time.set(now, heldSelection);
}
const caughtUp = () => {
  if (arrived) receive(arrived);
};
export const dragging = () => !!base;
/** One thing the person did, whatever it was, and how to go back and forth over it. Each says whether it worked. */
interface Step {
  back: () => boolean;
  again: () => boolean;
}
let did: Step[] = [],
  ahead: Step[] = [];
const step = (s: Step) => {
  did.push(s);
  ahead = [];
};
export function begin() {
  base = state.project;
}
/** Shows the commands on top of where the drag began. Says whether they fit. */
export function preview(commands: Command[]): boolean {
  if (!base) return false;
  if (!commands.length) {
    set({ project: base });
    return true;
  }
  const r = apply(base, { id: "drag", by: YOU, basedOn: base.rev, why: "drag", commands });
  if (r.ok) set({ project: r.project });
  return r.ok;
}
export function commit(why: string) {
  if (!base) return;
  const from = base,
    commands = difference(from.edit, state.project.edit);
  base = undefined;
  set({ project: from });
  if (commands.length) change(why, commands);
  else caughtUp();
}
/** Makes the change and says which one it was. */
function make(why: string, commands: Command[]): string | undefined {
  const p = arrived ?? state.project,
    id = fresh(),
    r = apply(p, { id, by: YOU, basedOn: p.rev, why, commands });
  if (!r.ok) {
    say(r.error.message);
    caughtUp();
    return undefined;
  }
  arrived = undefined;
  set({ project: r.project });
  wire.did?.({ id, why, commands });
  time.set(now, heldSelection);
  return id;
}
/** Takes one change back, yours or Claude's. */
function unmake(change: string): boolean {
  const id = fresh(),
    r = undoChange(state.project, YOU, id, { change });
  if (!r.ok) {
    say(r.error.message);
    return false;
  }
  wire.did?.({ id, undo: change });
  set({ project: r.project });
  time.set(now, heldSelection);
  return true;
}
export function change(why: string, commands: Command[], cursor?: { before: number; after: number; sel: string }): boolean {
  let id = make(why, commands);
  if (!id) return false;
  const restore = (side: "before" | "after") => {
    if (!cursor) return;
    set({ sel: cursor.sel });
    time.set(cursor[side], cursor.sel);
  };
  restore("after");
  step({
    back: () => {
      if (!unmake(id!)) return false;
      restore("before");
      return true;
    },
    again: () => {
      const next = make(why, commands);
      if (!next) return false;
      id = next;
      restore("after");
      return true;
    },
  });
  return true;
}
export function cuts(edit: Edit, list: Cut[]): Command[] | undefined {
  try {
    return difference(edit, trim(edit, list).edit);
  } catch {
    return undefined;
  }
}
export function cut(why: string, list: Cut[]): boolean {
  try {
    return change(why, difference(state.project.edit, trim(state.project.edit, list).edit));
  } catch (e) {
    say((e as Error).message);
    return false;
  }
}
// A project is never changed in place, so what it works out once can be kept for as long as the project lives.
const standingOf = new WeakMap<Project, Project["log"]>();
const standing = (p: Project) => {
  let out = standingOf.get(p);
  if (!out) standingOf.set(p, (out = stands(p)));
  return out;
};
/** Keeps one answer per project and per kept list. Both are replaced on change and never mutated, so the same two give the same answer. */
function memo<T extends object>(f: (p: Project, kept: string[]) => T) {
  const seen = new WeakMap<Project, WeakMap<string[], T>>();
  return (p: Project, kept: string[]): T => {
    let by = seen.get(p);
    if (!by) seen.set(p, (by = new WeakMap()));
    let out = by.get(kept);
    if (!out) by.set(kept, (out = f(p, kept)));
    return out;
  };
}
/** Takes back the last thing you did: a change, a yes or a no to Claude. Work from an earlier visit comes after that. */
export function back() {
  const s = did.pop();
  if (s) {
    if (s.back()) ahead.push(s);
    else did.push(s);
    return;
  }
  const last = standing(state.project).findLast((e) => e.change.by.kind === "person");
  if (!last) return say("Nothing left to take back");
  const { why, commands } = last.change;
  let id = last.change.id;
  if (unmake(id))
    ahead.push({
      back: () => unmake(id),
      again: () => {
        const next = make(why, commands);
        if (next) id = next;
        return !!next;
      },
    });
}
export function forward() {
  const s = ahead.pop();
  if (!s) return;
  if (s.again()) did.push(s);
  else ahead.push(s);
}

// ---- What Claude did, and what the person thinks of it.
const claudesOf = memo((p, kept) => standing(p).filter((e) => e.change.by.kind === "agent" && !kept.includes(e.change.id)));
export const claudes = (s: Shown) => claudesOf(s.project, s.kept);
/** The settings of one thing that Claude changed and nobody has said yes to, such as "speed". */
export const touched = (s: Shown, at: string): string[] =>
  claudes(s).flatMap((e) =>
    e.change.commands.flatMap((c) => (c.do === "set" && c.at === at ? Object.keys(c.values).filter((k) => k !== "in" && k !== "out") : [])),
  );
const hold = (ids: string[], on: boolean) => {
  set({ kept: on ? [...state.kept, ...ids] : state.kept.filter((k) => !ids.includes(k)) });
  wire.kept?.(ids, on);
  return true;
};
export const keep = (...ids: string[]) => {
  hold(ids, true);
  step({ back: () => hold(ids, false), again: () => hold(ids, true) });
};
/** Takes back what Claude did. Changing your mind puts it back in as your own change, since by then you want it. */
export function reject(...ids: string[]) {
  const gone = ids.flatMap((id) => state.project.log.filter((e) => e.change.id === id)),
    out: { why: string; commands: Command[]; id: string }[] = [];
  let all = true;
  for (const e of gone)
    if (unmake(e.change.id)) out.unshift({ why: e.change.why, commands: e.change.commands, id: e.change.id });
    else {
      all = false;
      break;
    }
  if (out.length)
    step({
      back: () => {
        for (const e of out) {
          const id = make(e.why, e.commands);
          if (!id) return false;
          e.id = id;
        }
        return true;
      },
      again: () => out.toReversed().every((e) => unmake(e.id)),
    });
  return all;
}
/** The edit before and after each of these changes, as if they were made one by one now. */
export function replayed(
  p: Project,
  entries: ReturnType<typeof claudes>,
): { why: string; id: string; at: string | undefined; from: Edit; to: Edit }[] {
  const out: ReturnType<typeof replayed> = [];
  for (const e of entries.toReversed()) {
    const to = p.edit,
      r = undoChange(p, YOU, `peek-${e.change.id}`, { change: e.change.id });
    if (!r.ok) continue;
    p = r.project;
    out.unshift({ why: e.change.why, id: e.change.id, at: e.touched[0], from: p.edit, to });
  }
  return out;
}
/** The edit as it was before what Claude did and nobody has kept yet. */
const withoutOf = memo((p, kept): Edit => {
  let q = p;
  for (const e of claudesOf(p, kept).toReversed()) {
    const r = undoChange(q, YOU, `peek-${e.change.id}`, { change: e.change.id });
    if (r.ok) q = r.project;
  }
  return q.edit;
});
export const without = (s: Shown): Edit => withoutOf(s.project, s.kept);

/** Notes go through here, so that they also reach the project folder. */
export function pinned(n: Note) {
  set({ notes: [...state.notes.filter((x) => x.id !== n.id), n] });
  if (n.text) wire.note?.(n);
}
export function unpin(id: string) {
  set({ notes: state.notes.filter((n) => n.id !== id), note: undefined });
  wire.note?.(id);
}

const blank = {
  sel: undefined,
  also: [],
  open: undefined,
  tool: "select",
  playing: false,
  loop: false,
  snap: true,
  zoom: 0,
  note: undefined,
  panel: undefined,
  library: true,
  side: false,
  before: false,
  flash: undefined,
  reading: undefined,
  full: false,
  recording: undefined,
  room: undefined,
  busy: undefined,
  off: [],
  caught: undefined,
  pace: 0,
  keys: false,
  menu: undefined,
} as const;
/** Everything the window starts with. */
export function start(first: Pick<Shown, "name" | "project" | "footage" | "pack" | "moves"> & Partial<Shown>) {
  did = [];
  ahead = [];
  heldSelection = undefined;
  state = { ...blank, also: [], off: [], notes: [], kept: [], theme: "dark", bin: "footage", ...first };
}
export const opened = (edit: unknown): Project => {
  const r = open(edit);
  if (!r.ok) throw new Error(r.error.message);
  return r.project;
};
/** Calls `f` with the state whenever the work itself has changed, and not when something is only picked or played. */
export function onWork(f: (s: Shown) => void) {
  let last = state;
  return listen(() => {
    if (
      base ||
      (last.project === state.project &&
        last.notes === state.notes &&
        last.kept === state.kept &&
        last.footage === state.footage &&
        last.name === state.name)
    )
      return;
    last = state;
    f(state);
  });
}
export function bring(id: string, source: unknown, about: Footage) {
  const r = addSource(state.project, id, source);
  if (!r.ok) throw new Error(r.error.message);
  set({ project: r.project, footage: { ...state.footage, [id]: about } });
}

export const clipAt = (edit: Edit, ms: number) => {
  const all = spans(edit);
  return all.find((s) => ms < s.end - 0.5) ?? all.at(-1);
};
export const picked = (s: Shown) => {
  const [list, id] = (s.sel ?? "").split("/");
  return list === "clips" ? spans(s.project.edit).find((x) => x.clip.id === id) : undefined;
};
export function followPlayhead() {
  const s = get(),
    had = picked(s),
    t = time.get();
  if (
    !had ||
    s.sel === heldSelection ||
    s.also.length ||
    s.open ||
    s.busy ||
    s.playing ||
    dragging() ||
    (t >= had.start - 1 && t <= had.end + 1)
  )
    return;
  const shot = clipAt(s.project.edit, t);
  if (shot) set({ sel: `clips/${shot.clip.id}` });
}
