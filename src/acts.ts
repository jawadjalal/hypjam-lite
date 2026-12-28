// What keys, buttons and the menu under the right button all do to the edit.
import { difference, trim, type Command } from "../core/index.ts";
import { after, carried, copied, pastedAll, without, type Copied } from "./paste.ts";
import { change, clipAt, cut, dragging, get, picked, say, set, time } from "./store.ts";
import { spans, total } from "./time.ts";
import { part } from "./part.ts";

/** Everything that is picked, the one with its settings open first. */
export const all = () => {
  const s = get();
  return s.sel ? [s.sel, ...s.also] : [];
};
const shots = () => {
  const ids = new Set(all());
  return spans(get().project.edit).filter((s) => ids.has(`clips/${s.clip.id}`));
};

/** Splits the shot under the playhead. */
export const split = () => {
  const at = time.get(),
    on = clipAt(get().project.edit, at);
  if (!on) return say("There's no shot here to split");
  if (at - on.start < 1 || on.end - at < 1) return say("Click inside a shot first, then split it there");
  cut("Split the shot", [{ do: "split", at }]);
};
export function remove() {
  const edit = get().project.edit,
    items = all();
  if (!items.length) return;
  if (items[0] === "music") {
    change("Took the music out", [{ do: "set", at: "music", values: { off: true } } as unknown as Command]);
    return;
  }
  if (items.length === 1 && items[0]!.startsWith("transitions/")) {
    if (change("Took the transition out", part(edit, items[0]!.slice(12)))) set({ sel: undefined });
    return;
  }
  try {
    const { commands, along } = without(edit, items),
      gone = items.length;
    if (!change(gone > 1 ? `Took out ${gone} things` : items[0]!.startsWith("clips/") ? "Took the shot out" : "Took it out", commands))
      return;
    set({ sel: undefined, open: undefined });
    if (along) say(`${along} went with it. ⌘Z brings it all back`);
  } catch (e) {
    say((e as Error).message);
  }
}
export const unfold = () => {
  const s = get(),
    id = picked(s)?.clip.id ?? clipAt(s.project.edit, time.get())?.clip.id;
  if (id) set({ open: s.open === id ? undefined : id, sel: `clips/${id}` });
};
export function hop(way: 1 | -1) {
  const t = time.get(),
    cutsAt = [0, ...spans(get().project.edit).map((s) => s.end)];
  time.set((way > 0 ? cutsAt.find((c) => c > t + 1) : cutsAt.findLast((c) => c < t - 1)) ?? t);
}

// ---- Copies.
let board: Copied[] = [],
  look: Look | undefined;
export const holds = () => ({ item: board.length > 0, look: !!look });
const NAMES = { clips: "the shot", titles: "the words", over: "the shot on top", sounds: "the sound" };
const name = (c: Copied[]) => (c.length > 1 ? `${c.length} things` : NAMES[c[0]!.list]);
/** In the order they play, so that they go back in the same way. */
function taken(): Copied[] {
  const edit = get().project.edit,
    where = new Map(spans(edit).map((s) => [s.clip.id, s.start]));
  return all()
    .flatMap((at) => copied(edit, at) ?? [])
    .sort((a, b) => (where.get(a.item.id) ?? a.item.at ?? 0) - (where.get(b.item.id) ?? b.item.at ?? 0));
}
export function copy(): boolean {
  const c = taken();
  if (!c.length) {
    say("Pick something first");
    return false;
  }
  board = c;
  say(`Copied ${name(c)}`);
  return true;
}
export function snip() {
  if (copy()) remove();
}
function put(c: Copied[], ms: number, why: string) {
  try {
    const p = pastedAll(get().project.edit, c, ms);
    if (!change(why, p.commands)) return;
    set({ sel: p.at[0], also: p.at.slice(1), playing: false });
    const t = time.get(),
      long = Number(c[0]!.item.ms ?? 0);
    if (c[0]!.list === "clips") time.set(p.ms + 1);
    else if (t < p.ms || t > p.ms + long) time.set(p.ms + Math.min(400, long / 2));
  } catch (e) {
    say((e as Error).message);
  }
}
export const paste = (ms = time.get()) => (board.length ? put(board, ms, `Pasted ${name(board)}`) : say("Nothing is copied yet"));
export function duplicate() {
  const edit = get().project.edit,
    c = taken();
  if (!c.length) return say("Pick something first");
  // At the end of the film there is no room after it, so it lies on top.
  const at = Math.max(...c.map((x) => after(edit, x)));
  put(c, c[0]!.list !== "clips" && at > total(edit) - 100 ? (c[0]!.item.at ?? 0) : at, `Doubled ${name(c)}`);
}
/** How a shot is coloured, or how a title is set. */
type Look = { of: "clips" | "titles"; values: Record<string, unknown> };
/** Where a title stands and how large it is belong to its look. What it says doesn't. */
const lookOf = (at: string): Look | undefined => {
  const [list, id] = at.split("/"),
    edit = get().project.edit;
  if (list === "clips") {
    const c = edit.clips.find((x) => x.id === id);
    return c && { of: "clips", values: { grade: c.grade ?? null } };
  }
  const t = list === "titles" ? edit.titles?.find((x) => x.id === id) : undefined;
  if (!t) return undefined;
  const { text: _text, count: _count, ...params } = t.params;
  return { of: "titles", values: params };
};
export function copyLook() {
  const l = lookOf(all()[0] ?? "");
  if (!l) return say("Pick a shot or a title first");
  look = structuredClone(l);
  say("Copied its look");
}
export function pasteLook() {
  if (!look) return say("Copy a look first");
  const edit = get().project.edit,
    to = all().filter((x) => x.startsWith(`${look!.of}/`));
  if (!to.length) return say(look.of === "clips" ? "Pick a shot first" : "Pick a title first");
  const commands = to.flatMap((at): Command[] => {
    if (look!.of === "clips")
      return edit.clips.find((c) => `clips/${c.id}` === at)?.grade || look!.values.grade
        ? [{ do: "set", at, values: look!.values } as Command]
        : [];
    const { text, count } = edit.titles!.find((t) => `titles/${t.id}` === at)!.params;
    return [{ do: "set", at, values: { params: { ...look!.values, text, ...(count && { count }) } } } as Command];
  });
  if (commands.length)
    change(
      to.length > 1 ? `Gave ${to.length} ${look.of === "clips" ? "shots" : "titles"} the same look` : "Gave it the same look",
      commands,
    );
}
/** Every shot, or everything of the kind that is picked. */
export function pickAll() {
  const s = get(),
    list = (s.sel?.split("/")[0] ?? "clips") as "clips",
    ids = ((s.project.edit[["clips", "titles", "over", "sounds"].includes(list) ? list : "clips"] ?? []) as { id: string }[]).map(
      (x) => `${list === ("transitions" as string) || list === ("music" as string) ? "clips" : list}/${x.id}`,
    );
  if (ids.length)
    set({
      sel: s.sel && ids.includes(s.sel) ? s.sel : ids[0],
      also: ids.filter((x) => x !== (s.sel && ids.includes(s.sel) ? s.sel : ids[0])),
    });
}
/** A press with ⌘ adds it or lets it go. With ⇧, on a shot, everything from the picked one to this one. */
export function pick(at: string, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): boolean {
  const { sel, also, project } = get();
  if (!sel || !(e.shiftKey || e.metaKey)) return false;
  if (e.shiftKey && at.startsWith("clips/") && sel.startsWith("clips/")) {
    const ids = project.edit.clips.map((c) => `clips/${c.id}`),
      a = ids.indexOf(sel),
      b = ids.indexOf(at);
    set({ sel, also: ids.slice(Math.min(a, b), Math.max(a, b) + 1).filter((x) => x !== sel) });
    return true;
  }
  if (at === sel) set({ sel: also[0], also: also.slice(1) });
  else set({ sel, also: also.includes(at) ? also.filter((x) => x !== at) : [...also, at] });
  return true;
}
/** Moves a shot, with what lies over it. */
export function shift(id: string, to: string | null) {
  try {
    change("Moved the shot", carried(get().project.edit, id, to));
  } catch (e) {
    say((e as Error).message);
  }
}

/** Takes away what lies before or after the playhead in this shot, and closes the gap. */
export function trimTo(edge: "in" | "out") {
  const t = time.get(),
    s = clipAt(get().project.edit, t);
  if (!s) return;
  const from = edge === "in" ? s.start : t,
    to = edge === "in" ? t : s.end;
  if (to - from < 1) return;
  if (cut(edge === "in" ? "Trimmed the start" : "Trimmed the end", [{ do: "remove", from, to }])) {
    time.set(edge === "in" ? from : Math.max(s.start, from - 1));
  }
}
export function slideFrames(key: string, shift: boolean) {
  const step = shift ? 10 : 1;
  if (key === "[" || (shift && key === "{")) return -step;
  if (key === "]" || (shift && key === "}")) return step;
  return 0;
}

/** Slide the picture between its neighbours, keeping both outside cuts fixed. */
export function slideShot(frames: number) {
  if (dragging()) return;
  const s = get(),
    shot = picked(s),
    edit = s.project.edit;
  if (!shot || s.also.length) return say("Pick one shot to slide");
  const by = frames * (1000 / edit.canvas.fps),
    at = time.get();
  try {
    const next = trim(edit, [{ do: "slide", clip: shot.clip.id, by_ms: by }]).edit;
    // Source times round to milliseconds. Reject a retimed edge that lands a frame off.
    const moved = spans(next).find((x) => x.clip.id === shot.clip.id);
    if (!moved || Math.abs(moved.start - shot.start - by) > 0.01 || total(next) !== total(edit))
      return say("These shots can't slide that many frames exactly");
    if (s.playing || s.pace) halt();
    const after = at >= shot.start && at < shot.end ? moved.start + (at - shot.start) : at;
    change("Slid the shot", difference(edit, next), { before: at, after, sel: `clips/${shot.clip.id}` });
  } catch (e) {
    say((e as Error).message);
  }
}

/** Moves what is picked by whole frames. Shots lie end to end, so for one of those its footage moves inside it. */
export function nudge(frames: number) {
  const s = get(),
    one = 1000 / s.project.edit.canvas.fps,
    c = taken();
  if (!c.length) return;
  if (c[0]!.list === "clips") cut("Slipped the shot", [{ do: "slip", clip: c[0]!.item.id, by_ms: Math.round(frames * one) }]);
  else
    change(
      "Moved it a little",
      c
        .filter((x) => x.list !== "clips")
        .map(
          (x) =>
            ({
              do: "set",
              at: `${x.list}/${x.item.id}`,
              values: { at: Math.max(0, Math.round((x.item.at ?? 0) + frames * one)) },
            }) as unknown as Command,
        ),
    );
}
export const speed = (v: number) => {
  const to = shots();
  if (to.length)
    change(
      "Changed the speed",
      to.map((s) => ({ do: "set", at: `clips/${s.clip.id}`, values: { speed: v === 1 ? null : v } }) as Command),
    );
};

// ---- J K L: back, stop and on, and faster with every press. Only the plain speed has sound.
let id = 0;
export function shuttle(way: 1 | -1) {
  const s = get(),
    now = s.playing ? 1 : s.pace,
    next = Math.sign(now) === way ? Math.max(-8, Math.min(8, now * 2)) : way;
  if (!total(s.project.edit)) return;
  cancelAnimationFrame(id);
  if (next === 1) return set({ pace: 0, playing: true });
  set({ playing: false, pace: next });
  let was = performance.now();
  const go = (at: number) => {
    const { pace, project } = get();
    if (!pace) return;
    const to = time.get() + Math.min(100, at - was) * pace;
    was = at;
    time.set(to);
    if (to <= 0 || to >= total(project.edit)) return set({ pace: 0 });
    id = requestAnimationFrame(go);
  };
  id = requestAnimationFrame(go);
}
export const halt = () => {
  cancelAnimationFrame(id);
  set({ playing: false, pace: 0 });
};
/** Plays or pauses, if there is anything to play. */
export const play = () => {
  const s = get();
  if (s.pace) return halt();
  set({ playing: !s.playing && total(s.project.edit) > 0 });
};

/** Lifts a shot out of the row and lays it over the ones that follow, where it was. */
export function layOver() {
  const s = picked(get()),
    edit = get().project.edit;
  if (!s) return say("Pick a shot first");
  const after = spans(edit)
    .filter((x) => x.start >= s.end - 1)
    .reduce((sum, x) => sum + x.ms, 0);
  if (after < 100) return say("There is nothing after it to lie over");
  const { gain_db: _quiet, ...clip } = s.clip;
  const n = (edit.over ?? []).length + 1,
    id = edit.over?.some((o) => o.id === `over-${n}`) ? `over-${n}-${Date.now().toString(36)}` : `over-${n}`;
  const off = trim(edit, [{ do: "remove", from: s.start, to: s.end }]).edit;
  if (
    change("Laid the shot over the others", [
      ...difference(edit, off),
      { do: "add", list: "over", item: { ...clip, id, at: Math.round(s.start) } } as Command,
    ])
  )
    set({ sel: `over/${id}` });
}
