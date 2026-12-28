// The edit format. One JSON document says everything the finished video is; nothing else is saved anywhere.
// People change it on the timeline and agents change it through the same commands (project.ts).
import { z } from "zod";
import { land } from "./land.ts";

export const Id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, "lowercase letters, numbers, - and _, at most 64");
const Ms = z.int().min(0);
const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "six digits, such as #FFD93B");
const Db = z.number().min(-60).max(12);

export const RelPath = z
  .string()
  .min(1)
  .refine((p) => !/^([/\\]|[a-z]:)|(^|[/\\])\.\.([/\\]|$)/i.test(p), "must stay inside the project folder");

export const Source = z.strictObject({
  kind: z.enum(["video", "image", "audio"]),
  /** Inside the project folder. */
  path: RelPath,
  ms: Ms.optional(),
  w: z.int().min(1).optional(),
  h: z.int().min(1).optional(),
});
export type Source = z.infer<typeof Source>;

/** How a value moves into a key: by name, or as the four numbers of a CSS cubic-bezier. */
export const EASES = ["linear", "hold", "in", "out", "in-out", "soft", "overshoot", "spring"] as const;
const Ease = z.union([z.enum(EASES), z.tuple([z.number().min(0).max(1), z.number(), z.number().min(0).max(1), z.number()])]);

const inOrder = (rows: readonly (readonly [number, ...unknown[]])[]) => rows.every((r, i) => !i || r[0] > rows[i - 1]![0]);
/** Keyframes: [ms after the item starts, value, how it gets there]. */
const Rows = z
  .array(z.union([z.tuple([Ms, z.number()]), z.tuple([Ms, z.number(), Ease])]))
  .min(1)
  .max(200)
  .refine(inOrder, "rows must be in order of time");

/** x and y are shares of the picture away from its middle: 0.5 is half a screen. */
export const Keys = z.strictObject({
  x: Rows.optional(),
  y: Rows.optional(),
  scale: Rows.optional(),
  rotate: Rows.optional(),
  opacity: Rows.optional(),
});

const Rate = z.number().min(0.1).max(8);
/** One speed, or a ramp: [share of the footage from 0 to 1, speed there]. */
const Speed = z.union([
  Rate,
  z
    .array(z.tuple([z.number().min(0).max(1), Rate]))
    .min(2)
    .max(20)
    .refine((r) => r[0]![0] === 0 && r.at(-1)![0] === 1 && inOrder(r), "a ramp runs from share 0 to share 1, in order"),
]);

const Wheel = z.union([z.number(), z.tuple([z.number(), z.number(), z.number()])]);
export const Grade = z.strictObject({
  exposure: z.number().min(-2).max(2).optional(),
  contrast: z.number().min(0.5).max(1.5).optional(),
  highlights: z.number().min(-100).max(100).optional(),
  shadows: z.number().min(-100).max(100).optional(),
  temp: z.number().min(-100).max(100).optional(),
  tint: z.number().min(-100).max(100).optional(),
  saturation: z.number().min(0).max(2).optional(),
  lift: Wheel.optional(),
  gamma: Wheel.optional(),
  gain: Wheel.optional(),
});

const footage = {
  id: Id,
  source: Id,
  /** Which part of the footage it takes, in ms of the footage. */
  in: Ms,
  out: Ms,
  speed: Speed.optional(),
  keys: Keys.optional(),
  grade: Grade.optional(),
};
/** A shot. Shots play one after the other in the order of the list, so they have no start time of their own. */
export const Clip = z.strictObject({ ...footage, /** its own sound; -60 is silent */ gain_db: Db.optional() });
/** A shot laid over the others, without its sound. */
export const Over = z.strictObject({ ...footage, at: Ms });

export const ARRIVALS = ["fade", "rise", "mask", "pop", "slam", "type", "drop"] as const;
const Away = z.strictObject({
  x: z.number().optional(),
  y: z.number().optional(),
  scale: z.number().optional(),
  rotate: z.number().optional(),
  opacity: z.number().optional(),
});
const Arrive = z.union([
  z.enum(ARRIVALS),
  z.strictObject({
    away: Away,
    ms: z.int().min(1).max(5000).optional(),
    stagger: z.number().min(0).max(1000).optional(),
    ease: Ease.optional(),
    mask: z.boolean().optional(),
    order: z.enum(["start", "end", "center"]).optional(),
  }),
]);

export const Look = z.strictObject({
  /** {count} in the text stands for a number that runs. */
  text: z.string().max(400),
  font: z.string().max(60).optional(),
  /** Pixels of the finished video. */
  size: z.number().min(8).max(1000).optional(),
  weight: z.number().min(100).max(900).optional(),
  stretch: z.number().min(50).max(200).optional(),
  italic: z.boolean().optional(),
  spacing: z.number().min(-0.2).max(2).optional(),
  line: z.number().min(0.5).max(3).optional(),
  fill: Hex.optional(),
  box: z
    .strictObject({
      fill: Hex.optional(),
      opacity: z.number().min(0).max(1).optional(),
      pad: z.tuple([z.number(), z.number()]).optional(),
      radius: z.number().min(0).max(1).optional(),
    })
    .optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  x: z.number().min(-1).max(1).optional(),
  y: z.number().min(-1).max(1).optional(),
  /** The widest a line gets, as a share of the picture. */
  width: z.number().min(0.05).max(1).optional(),
  /** Shrinks to stay on its lines. */
  fit: z.boolean().optional(),
  /** What moves together when it arrives. */
  by: z.enum(["all", "line", "word", "letter"]).optional(),
  enter: Arrive.optional(),
  exit: Arrive.optional(),
  count: z
    .strictObject({
      from: z.number().optional(),
      to: z.number().optional(),
      at: Ms.optional(),
      ms: Ms.optional(),
      ease: Ease.optional(),
      decimals: z.int().min(0).max(6).optional(),
      commas: z.boolean().optional(),
    })
    .optional(),
});
export const Title = z.strictObject({ id: Id, at: Ms, ms: z.int().min(40), params: Look, keys: Keys.optional() });

/** `at` is the moment it lands, not the moment the file starts. */
export const Sound = z.strictObject({ id: Id, sound: Id, at: Ms, gain_db: Db.optional() });
export const Transition = z.strictObject({
  id: Id,
  /** It lies over the cut after this shot. */
  after: Id,
  transition: Id,
  ms: z.int().min(80).max(5000),
  params: z.record(z.string(), z.union([z.number(), z.boolean(), z.array(z.number()).max(4)])).default({}),
});
export const Music = z.strictObject({
  source: Id.optional(),
  /** Where in the song it starts. */
  in: Ms.optional(),
  gain_db: Db.optional(),
  /** How far it drops while somebody talks. Needs to know the words (see `listen`). */
  duck_db: z.number().min(-40).max(0).optional(),
  off: z.boolean().optional(),
});

const side = z.int().min(64).max(1920).multipleOf(2);
export const Edit = z.strictObject({
  version: z.literal(1),
  canvas: z.strictObject({ w: side, h: side, fps: z.int().min(12).max(60) }),
  sources: z.record(Id, Source),
  clips: z.array(Clip),
  over: z.array(Over).optional(),
  titles: z.array(Title).optional(),
  sounds: z.array(Sound).optional(),
  transitions: z.array(Transition).optional(),
  music: Music.nullish(),
  /** The colour of the whole video. A shot's own grade comes on top. */
  grade: Grade.nullish(),
});
export type Edit = z.infer<typeof Edit>;
export type Clip = Edit["clips"][number];
export type Title = NonNullable<Edit["titles"]>[number];

export const LISTS = ["clips", "over", "titles", "sounds", "transitions"] as const;
export const SETTINGS = ["canvas", "music", "grade"] as const;
export type List = (typeof LISTS)[number];

/** What a schema can't say: names that must exist, and moments that must lie inside the footage. */
export function problems(edit: Edit): string[] {
  const out: string[] = [];
  for (const list of LISTS) {
    const seen = new Set<string>();
    for (const x of edit[list] ?? []) {
      if (seen.has(x.id)) out.push(`${list}/${x.id} is there twice`);
      seen.add(x.id);
    }
  }
  for (const list of ["clips", "over"] as const)
    for (const c of edit[list] ?? []) {
      const s = Object.hasOwn(edit.sources, c.source) ? edit.sources[c.source] : undefined;
      if (!s) out.push(`${list}/${c.id} uses the source "${c.source}", which isn't there`);
      else if (s.kind === "audio") out.push(`${list}/${c.id} needs a picture, and ${c.source} is only sound`);
      else if (s.kind === "video" && s.ms !== undefined && c.out > s.ms)
        out.push(`${list}/${c.id} ends at ${c.out}, but ${c.source} is only ${s.ms} ms long`);
      if (c.out <= c.in) out.push(`${list}/${c.id}: out must be after in`);
    }
  const song = edit.music?.source;
  if (song && !Object.hasOwn(edit.sources, song)) out.push(`music uses the source "${song}", which isn't there`);
  const cuts = new Set<string>();
  for (const t of edit.transitions ?? []) {
    const i = edit.clips.findIndex((c) => c.id === t.after);
    if (i < 0) out.push(`transitions/${t.id} comes after "${t.after}", which isn't there`);
    else if (i === edit.clips.length - 1) out.push(`transitions/${t.id} comes after the last shot, so there is nothing to go to`);
    if (cuts.has(t.after)) out.push(`two transitions lie on the cut after ${t.after}`);
    cuts.add(t.after);
  }
  return out;
}

/** What is allowed but probably not meant. */
export function warnings(edit: Edit): string[] {
  const end = land(edit).reduce((_, l) => l.start + l.frames, 0) * (1000 / edit.canvas.fps);
  const late = (["over", "titles", "sounds"] as const).flatMap((list) =>
    (edit[list] ?? []).filter((x) => x.at >= end).map((x) => `${list}/${x.id}`),
  );
  return end && late.length ? [`after the end of the video (${Math.round(end)} ms), so never seen or heard: ${late.join(", ")}`] : [];
}

/** The shape a film starts with, from its first footage: wide, upright or square. */
export function canvasFor(w: number, h: number, fps = 30): Edit["canvas"] {
  const shape = w / h;
  return {
    ...(shape > 1.2 ? { w: 1920, h: 1080 } : shape < 0.85 ? { w: 1080, h: 1920 } : { w: 1080, h: 1080 }),
    fps: Math.max(12, Math.min(60, Math.round(fps))),
  };
}
