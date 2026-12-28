// Copies of what is on the timeline. Pure: takes an edit and says which commands put the copy in.
import { apply, difference, open, trim, type Command, type Edit } from "../core/index.ts";
import { long as lasts, spans, type Clip } from "./time.ts";

export type List = "clips" | "titles" | "over" | "sounds";
/** One thing that was copied, as it was then. */
export interface Copied {
  list: List;
  item: { id: string; at?: number } & Record<string, unknown>;
}

export function copied(edit: Edit, at: string | undefined): Copied | undefined {
  const [list, id] = (at ?? "").split("/") as [List, string];
  if (!["clips", "titles", "over", "sounds"].includes(list)) return undefined;
  const item = (edit[list] as Copied["item"][] | undefined)?.find((x) => x.id === id);
  return item && { list, item };
}

/** Where the edit goes on after this thing: what a second one of it would follow. */
export function after(edit: Edit, c: Copied): number {
  if (c.list === "clips") return spans(edit).find((s) => s.clip.id === c.item.id)?.end ?? 0;
  return Math.round((c.item.at ?? 0) + (c.list === "over" ? lasts(c.item as unknown as Clip, edit.canvas.fps) : Number(c.item.ms ?? 500)));
}

/** Nobody means to leave less than this of a shot. */
const CLOSE = 150;
/** Puts the copy at `ms`. A shot goes in right there, or at a cut that is close by, and everything after it moves on, titles and sounds too. Everything else lies where it is told. */
export function pasted(edit: Edit, c: Copied, ms: number): { commands: Command[]; at: string; ms: number } {
  const had = new Set((edit[c.list] as { id: string }[] | undefined)?.map((x) => x.id)),
    stem = c.item.id.replace(/-\d+$/, "").slice(0, 56);
  let n = 2;
  while (had.has(`${stem}-${n}`)) n++;
  const item = structuredClone(c.item),
    id = `${stem}-${n}`;
  item.id = id;
  if (c.list !== "clips") {
    item.at = Math.max(0, Math.round(ms));
    return { commands: [{ do: "add", list: c.list, item } as unknown as Command], at: `${c.list}/${id}`, ms: item.at };
  }
  if (!edit.clips.length) return { commands: [{ do: "add", list: "clips", item } as unknown as Command], at: `clips/${id}`, ms: 0 };
  const cuts = [0, ...spans(edit).map((s) => s.end)],
    near = cuts.reduce((a, b) => (Math.abs(b - ms) < Math.abs(a - ms) ? b : a)),
    at = Math.abs(near - ms) < CLOSE || ms > cuts.at(-1)! ? near : ms,
    clip = item as unknown as Clip,
    long = Math.round(lasts(clip, edit.canvas.fps));
  // A plain stretch as long as the copy makes the room, whatever its speed is, and then the copy itself takes its place.
  const room = {
      ...edit,
      sources: {
        ...edit.sources,
        [clip.source]: { ...edit.sources[clip.source]!, ms: Math.max(edit.sources[clip.source]?.ms ?? 0, long) },
      },
    },
    old = new Set(edit.clips.map((x) => x.id));
  const made = trim(room, [{ do: "insert", at, source: clip.source, in: 0, out: long }]).edit;
  // Going in inside a shot makes two new ones: the copy, and the rest of that shot, which may have taken the name.
  const all = spans(made),
    place = all.findIndex((s) => !old.has(s.clip.id) && Math.abs(s.start - at) < 2),
    taken = new Set(made.clips.flatMap((x, i) => (i === place ? [] : [x.id])));
  while (taken.has(clip.id)) clip.id = `${stem}-${++n}`;
  const next = { ...made, sources: edit.sources, clips: made.clips.map((x, i) => (i === place ? clip : x)) };
  return { commands: difference(edit, next), at: `clips/${clip.id}`, ms: at };
}

/** What commands make of an edit, when they fit it. */
function made(edit: Edit, commands: Command[]): Edit {
  const p = open(edit);
  if (!p.ok) throw new Error(p.error.message);
  const r = apply(p.project, { id: "try", by: { kind: "person", id: "you" }, basedOn: p.project.rev, why: "try", commands });
  if (!r.ok) throw new Error(r.error.message);
  return r.project.edit;
}
/** Puts several copies in, as far from each other as they were. Shots go one after the other. */
export function pastedAll(edit: Edit, all: Copied[], ms: number): { commands: Command[]; at: string[]; ms: number } {
  const shots = all.filter((c) => c.list === "clips"),
    rest = all.filter((c) => c.list !== "clips"),
    first = Math.min(...rest.map((c) => c.item.at ?? 0)),
    at: string[] = [],
    added: Command[] = [];
  let now = edit,
    next = ms,
    from = ms;
  shots.forEach((c, i) => {
    const p = pasted(now, c, next);
    now = made(now, p.commands);
    at.push(p.at);
    if (!i) from = p.ms;
    next = spans(now).find((s) => `clips/${s.clip.id}` === p.at)!.end;
  });
  const cuts = difference(edit, now);
  for (const c of rest) {
    const p = pasted(now, c, (shots.length ? from : ms) + (c.item.at ?? 0) - first);
    now = made(now, p.commands);
    added.push(...p.commands);
    at.push(p.at);
  }
  return { commands: [...cuts, ...added], at, ms: from };
}

const LISTS = ["titles", "over", "sounds"] as const;
type Timed = { id: string; at: number };
/** Moves a shot to after another one, or to the start. What lies over a shot goes where that shot goes: titles, sounds and all. */
export function carried(edit: Edit, id: string, to: string | null): Command[] {
  const move = { do: "move", at: `clips/${id}`, after: to } as Command,
    was = spans(edit),
    now = new Map(spans(made(edit, [move])).map((s) => [s.clip.id, s.start]));
  // A sound that leads into a cut by a breath belongs to the shot it announces.
  const over = (ms: number) => was.find((s) => ms + 80 >= s.start && ms + 80 < s.end);
  return [
    move,
    ...LISTS.flatMap((list) =>
      ((edit[list] ?? []) as Timed[]).flatMap((x) => {
        const s = over(x.at),
          by = s ? Math.round(now.get(s.clip.id)! - s.start) : 0;
        return by ? [{ do: "set", at: `${list}/${x.id}`, values: { at: Math.max(0, x.at + by) } } as unknown as Command] : [];
      }),
    ),
  ];
}
/** Takes shots out and closes the gaps, and everything else that is named. Also says what went along with the shots. */
export function without(edit: Edit, items: string[]): { commands: Command[]; along: string } {
  const all = spans(edit),
    shots = all.filter((s) => items.includes(`clips/${s.clip.id}`)),
    cutOut = shots.length
      ? trim(
          edit,
          shots.map((s) => ({ do: "remove" as const, from: s.start, to: s.end })),
        ).edit
      : edit;
  const own = (list: "titles" | "over" | "sounds") =>
    ((edit[list] ?? []) as Timed[]).filter(
      (x) => !items.includes(`${list}/${x.id}`) && !((cutOut[list] ?? []) as Timed[]).some((y) => y.id === x.id),
    ).length;
  const next = {
    ...cutOut,
    ...Object.fromEntries(
      (["titles", "over", "sounds", "transitions"] as const)
        .filter((l) => cutOut[l])
        .map((l) => [l, (cutOut[l] as Timed[]).filter((x) => !items.includes(`${l}/${x.id}`))]),
    ),
  } as Edit;
  const said = [
    [own("titles"), "title"],
    [own("over"), "shot on top"],
    [own("sounds"), "sound"],
  ]
    .filter(([n]) => n)
    .map(([n, name]) => `${n} ${name}${n === 1 ? "" : name === "shot on top" ? "" : "s"}`);
  return { commands: difference(edit, next), along: said.join(" and ") };
}

/** How far an end of a shot, or its footage inside it, can go before there is no more footage. In ms of the video. */
export function reach(edit: Edit, id: string, how: "in" | "out" | "slip"): [number, number] {
  const s = spans(edit).find((x) => x.clip.id === id)!,
    c = s.clip,
    frame = 1000 / edit.canvas.fps,
    most = edit.sources[c.source]?.ms ?? Infinity,
    plain = !Array.isArray(c.speed),
    rate = typeof c.speed === "number" ? c.speed : 1;
  if (how === "slip") return [-c.in, most - c.out];
  const inside = Math.max(0, s.ms - 2 * frame),
    more = plain ? (how === "in" ? c.in : most - c.out) / rate : 0,
    whole = Number.isFinite(more) ? Math.floor(more / frame + 0.01) * frame : more;
  return how === "in" ? [-whole, inside] : [-inside, whole];
}
