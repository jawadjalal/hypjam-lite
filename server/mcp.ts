// The tools an agent edits with. Every one names the project folder, so one agent can work on many videos at once.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  captions,
  Command,
  difference,
  heard,
  length,
  places,
  Refused,
  silences,
  standing,
  trim,
  type Cut,
  type Edit,
  type Project,
  type Result,
  type Word,
} from "../core/index.ts";
import "../src/time.ts"; // teaches the cutting room how keys ease, so a move that is cut in two goes on where it was
import { Library, pathTo, wordsOf } from "./about.ts";
import { closeChrome, Studio } from "./chrome.ts";
import { Folder, Wrong } from "./folder.ts";
import { serve, type Served } from "./http.ts";
import { listen } from "./listen.ts";
import { LOCAL, run } from "./run.ts";

type Part = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
interface Out {
  content: Part[];
  isError?: boolean;
  [k: string]: unknown;
}
const text = (...lines: (string | false | undefined)[]): Out => ({ content: [{ type: "text", text: lines.filter(Boolean).join("\n") }] });
const s = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

interface Bench {
  folder: Folder;
  studio: Studio;
  library: Library;
  window?: Served;
}
const benches = new Map<string, Bench>();
function bench(path: string | undefined): Bench {
  const root = resolve(path ?? process.cwd());
  let b = benches.get(root);
  if (!b) {
    const folder = new Folder(root);
    benches.set(root, (b = { folder, studio: new Studio(folder), library: new Library(folder) }));
  }
  return b;
}
const words = (f: Folder, edit: Edit) => Object.fromEntries(Object.keys(edit.sources).map((id) => [id, wordsOf(f, id)]));
const pack = <T>(name: string) => JSON.parse(readFileSync(pathTo("public", "pack", name), "utf8")) as T;
const sounds = () => Object.entries(pack<Record<string, { use: string }>>("sounds.json")),
  moves = () => pack<{ id: string; use: string; ms: number }[]>("transitions.json");

/** What the video is now, short enough to read after every change. */
function shots(edit: Edit): string {
  const at = places(edit);
  return edit.clips
    .map((c, i) => {
      const more = [c.speed !== undefined && "speed", c.keys && "keys", c.grade && "grade", c.gain_db !== undefined && `${c.gain_db} dB`]
        .filter(Boolean)
        .join(", ");
      return `${Math.round(at[i]![0])}-${Math.round(at[i]![1])} clips/${c.id}: ${c.source} ${c.in}-${c.out}${more && ` (${more})`}`;
    })
    .join("\n");
}
/** A pack sound or transition that doesn't exist would be silently missing from the film. */
function unknown(edit: Edit): string[] {
  const have = new Set(sounds().map(([id]) => id)),
    cuts = new Set(moves().map((m) => m.id));
  return [
    ...(edit.sounds ?? []).filter((x) => !have.has(x.sound)).map((x) => `sounds/${x.id} asks for "${x.sound}", which isn't in the pack`),
    ...(edit.transitions ?? [])
      .filter((x) => !cuts.has(x.transition))
      .map((x) => `transitions/${x.id} asks for "${x.transition}", which isn't in the pack`),
  ];
}
function done(r: Result, says?: string): Out {
  if (!r.ok)
    return {
      ...text(
        `Refused: ${r.error.message}`,
        r.error.code === "changed_since" && "Somebody changed this since you last looked. Call look, then try again.",
      ),
      isError: true,
    };
  const odd = [...r.warnings, ...unknown(r.project.edit)];
  return text(
    says ?? `Done, revision ${r.project.rev}.`,
    r.touched.length > 0 && r.touched.length < 40 && `Touched: ${r.touched.join(", ")}`,
    `The video is ${s(length(r.project.edit))} long.`,
    odd.length > 0 && `Check this: ${odd.join("; ")}`,
  );
}

const folder = z.string().optional().describe("The project folder, with the footage in it. Left out, the folder you run in");
const why = z.string().min(1).max(200).describe('One plain sentence for the person, such as "Cut on the drum hit"');
const answers = z.string().optional().describe("The id of the note this answers");
const ms = z.number().min(0);
const CUT = z.discriminatedUnion("do", [
  z.strictObject({ do: z.literal("split"), at: ms }),
  z.strictObject({ do: z.literal("remove"), from: ms, to: ms }).describe("Takes this stretch out and closes the gap"),
  z
    .strictObject({ do: z.literal("insert"), at: ms, source: z.string(), in: ms, out: ms })
    .describe("Puts footage in and moves the rest along. in and out are moments of the footage"),
  z
    .strictObject({ do: z.literal("ripple"), clip: z.string(), edge: z.enum(["in", "out"]), by_ms: z.number() })
    .describe("Makes one end longer or shorter, and everything after it moves along"),
  z.strictObject({ do: z.literal("roll"), at: ms, by_ms: z.number() }).describe("Moves the cut nearest to at"),
  z
    .strictObject({ do: z.literal("slip"), clip: z.string(), by_ms: z.number() })
    .describe("Shows another part of the same footage in the same place"),
  z
    .strictObject({ do: z.literal("slide"), clip: z.string(), by_ms: z.number() })
    .describe("Moves a shot between its neighbours, which make room"),
]);
const fresh = () => `claude-${Date.now().toString(36)}-${randomBytes(2).toString("hex")}`;
const even = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => Math.round(from + ((i + 0.5) * (to - from)) / n));

/** Frames of a file, side by side. */
async function footageSheet(file: string, at: number[], [w, h]: [number, number], still: boolean): Promise<Buffer> {
  const jpeg = ["-frames:v", "1", "-q:v", "3", "-f", "mjpeg", "-"];
  if (still) return run("ffmpeg", ["-v", "error", "-nostdin", ...LOCAL, "-i", file, "-vf", "scale='min(1280,iw)':-2", ...jpeg]);
  const n = at.length,
    across = Math.min(w >= h ? 4 : 8, n),
    wide = w >= h ? 360 : 200,
    tall = 2 * Math.round((wide * h) / w / 2);
  const inputs = at.flatMap((t) => ["-ss", (t / 1000).toFixed(3), ...LOCAL, "-i", file]),
    cells = at.map((_, i) => `[${i}:v:0]scale=${wide}:${tall},setsar=1[c${i}]`).join(";");
  if (n === 1) return run("ffmpeg", ["-v", "error", "-nostdin", ...inputs, "-vf", "scale='min(1280,iw)':-2", ...jpeg]);
  const spots = at.map((_, i) => `${(i % across) * wide}_${Math.floor(i / across) * tall}`).join("|");
  return run("ffmpeg", [
    "-v",
    "error",
    "-nostdin",
    ...inputs,
    "-filter_complex",
    `${cells};${at.map((_, i) => `[c${i}]`).join("")}xstack=inputs=${n}:layout=${spots}:fill=black[o]`,
    "-map",
    "[o]",
    ...jpeg,
  ]);
}

export async function mcp() {
  const guide = () => readFileSync(pathTo("GUIDE.md"), "utf8");
  const server = new McpServer(
    { name: "hypjam-lite", version: "0.1.0" },
    {
      instructions:
        "Edits videos in a project folder: footage in, a finished MP4 out. Call guide once before your first edit, then look. After every round of changes, call see and really look at the frames. Each change is one undoable step, and the person may be editing at the same time in the window.",
    },
  );
  /** Every tool takes a folder, says in the window what it is doing, and turns a failure into a sentence. */
  const tool = <S extends z.ZodRawShape>(
    name: string,
    says: string,
    description: string,
    shape: S,
    reads: boolean,
    f: (b: Bench, a: z.infer<z.ZodObject<S>>) => Promise<Out>,
  ) =>
    server.registerTool(
      name,
      {
        description,
        inputSchema: { folder, ...shape },
        annotations: { readOnlyHint: reads, destructiveHint: false, openWorldHint: false },
      },
      (async (args: { folder?: string }) => {
        try {
          const b = bench(args.folder);
          b.folder.tell(says);
          return await f(b, args as z.infer<z.ZodObject<S>>);
        } catch (e) {
          if (!(e instanceof Wrong || e instanceof Refused)) console.error(e);
          return { ...text(`Refused: ${(e as Error).message}`), isError: true };
        }
      }) as never,
    );

  server.registerTool(
    "guide",
    {
      description:
        "How to edit well here: the edit format with examples, the sounds, transitions and fonts there are, and the traps. Read it once before your first edit.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      text(
        guide(),
        "\n## Sounds in the pack",
        ...sounds().map(([id, x]) => `- ${id}: ${x.use}`),
        "\n## Transitions in the pack",
        ...moves().map((m) => `- ${m.id} (${m.ms} ms): ${m.use}`),
      ),
  );

  tool(
    "look",
    "Reading the edit",
    "What is in the project now: the footage, every shot with its time, titles, sounds, open notes from the person and what they have picked. full gives edit.json itself.",
    { full: z.boolean().optional() },
    true,
    async (b, { full }) => {
      const p = await b.folder.read(),
        { edit } = p;
      b.folder.agent.read = p.rev;
      if (full) return text(JSON.stringify(edit));
      const gone = new Set(p.log.flatMap((e) => e.undoes ?? [])),
        said = new Set(standing(p).flatMap((e) => (e.change.answers ? [e.change.answers] : [])));
      const notes = b.folder.notes().filter((n) => n.who === "you" && !said.has(n.id)),
        picked = b.folder.selection() as { sel?: string; at?: number } | null;
      const theirs = p.log.filter((e) => e.change.by.kind === "person" && !gone.has(e.change.id) && !e.undoes).slice(-5),
        refused = p.log.filter((e) => e.undoes && e.change.by.kind === "person").slice(-5);
      const list = (name: string, rows: string[]) => rows.length > 0 && `\n${name}\n${rows.join("\n")}`;
      return text(
        `${b.folder.name}: ${edit.canvas.w}x${edit.canvas.h}, ${edit.canvas.fps} frames a second, ${s(length(edit))}, revision ${p.rev}`,
        list(
          "Footage",
          Object.entries(edit.sources).map(
            ([id, x]) =>
              `${id}: ${x.kind}${x.w ? ` ${x.w}x${x.h}` : ""}${x.ms ? ` ${x.ms} ms` : ""}${wordsOf(b.folder, id)?.length ? `, ${wordsOf(b.folder, id)!.length} words heard` : ""}`,
          ),
        ) || "\nThere is no footage. Ask the person to put videos in the folder.",
        list(
          "Shots, in ms of the video, with the part of the footage they show",
          edit.clips.length ? [shots(edit)] : ["none yet. Put the first ones in with change"],
        ),
        list(
          "Laid over them",
          (edit.over ?? []).map((x) => `${x.at} over/${x.id}: ${x.source} ${x.in}-${x.out}`),
        ),
        list(
          "Titles",
          (edit.titles ?? []).map((t) => `${t.at}-${t.at + t.ms} titles/${t.id}: "${t.params.text}"`),
        ),
        list(
          "Sounds",
          (edit.sounds ?? []).map((x) => `${x.at} sounds/${x.id}: ${x.sound}`),
        ),
        list(
          "Transitions",
          (edit.transitions ?? []).map((x) => `transitions/${x.id}: ${x.transition} after ${x.after}, ${x.ms} ms`),
        ),
        edit.music?.source && `\nMusic: ${edit.music.source} from ${edit.music.in ?? 0} ms${edit.music.off ? ", switched off" : ""}`,
        list(
          "Notes from the person. Answer each with a change that names it in answers",
          notes.map(
            (n) =>
              `${n.id} at ${Math.round(n.at_ms)} ms${n.point ? `, pointing at ${n.point.map((x) => Math.round(x * 100)).join("%, ")}% of the picture` : ""}: ${n.text}`,
          ),
        ),
        list(
          "What the person changed last. Don't undo it unasked",
          theirs.map((e) => e.change.why),
        ),
        list(
          "What the person took back. Don't do it again",
          refused.map((e) => p.log.find((x) => e.undoes!.includes(x.change.id))?.change.why ?? e.change.why),
        ),
        picked?.sel && `\nThe person has picked ${picked.sel}.`,
      );
    },
  );

  tool(
    "see",
    "Looking at the picture",
    "Shows frames. Without source, the finished video as it is now, with titles, colour and transitions. With source, a file of the footage. Give the moments in at_ms, or from and to for frames spread evenly between them.",
    {
      source: z.string().optional(),
      at_ms: z.array(ms).min(1).max(24).optional(),
      from: ms.optional(),
      to: ms.optional(),
      count: z.int().min(1).max(24).optional(),
    },
    true,
    async (b, a) => {
      const { edit } = await b.folder.read(),
        src = a.source === undefined ? undefined : edit.sources[a.source],
        end = a.source === undefined ? length(edit) : (src?.ms ?? 0);
      const at = a.at_ms ?? even(a.from ?? 0, Math.min(end, a.to ?? end), a.count ?? 12);
      if (a.source !== undefined) {
        const file = b.folder.file(a.source, edit);
        if (src!.kind === "audio") throw new Wrong(`${a.source} has no picture. Use listen`);
        const safe = at.map((t) => Math.max(0, Math.min(end - 80, t))),
          pic = await footageSheet(file, safe, [src!.w!, src!.h!], src!.kind === "image");
        return {
          content: [
            { type: "image", data: pic.toString("base64"), mimeType: "image/jpeg" },
            {
              type: "text",
              text:
                src!.kind === "image"
                  ? `The picture ${a.source}`
                  : `${a.source}, row by row, at these ms of the footage: ${safe.map(Math.round).join(", ")}`,
            },
          ],
        };
      }
      const wide = edit.canvas.w >= edit.canvas.h,
        few = at.length <= 2,
        pic = await b.studio.sheet(at, few ? 2 : wide ? 3 : 6, few ? (wide ? 900 : 540) : wide ? 480 : 240);
      return {
        content: [
          { type: "image", data: pic.toString("base64"), mimeType: "image/jpeg" },
          { type: "text", text: `The video at ${at.join(", ")} ms` },
        ],
      };
    },
  );

  tool(
    "listen",
    "Listening",
    "What is heard in a file: every word with its time (worked out on this computer, the first time takes a while), or for music the beats. Times are ms of the file.",
    { source: z.string(), from: ms.optional(), to: ms.optional() },
    true,
    async (b, { source, from = 0, to = Infinity }) => {
      const { edit } = await b.folder.read(),
        src = edit.sources[source];
      b.folder.file(source, edit);
      await b.library.learn(source, edit);
      const about = b.library.all(edit)[source]!,
        inside = (t: number) => t >= from && t <= to;
      if (!about.peaks) return text(`${source} has no sound.`);
      // A song has steady beats. Somebody talking hasn't.
      if (src!.kind === "audio" && about.beats?.length) {
        const all = about.beats.map((x) => ({ ...x, t: Math.round(x.t) })).filter((x) => inside(x.t));
        const loud = Array.from({ length: Math.ceil(about.peaks.length / 200) }, (_, i) =>
          Math.min(1, Math.max(...about.peaks!.slice(i * 200, i * 200 + 200))).toFixed(2),
        );
        return text(
          `Beats of ${source}, * is the first of a bar as far as the bass says:`,
          all.map((x) => `${x.t}${x.strong ? "*" : ""}`).join(" "),
          `\nHow loud it is, 0 to 1, every 2 s: ${loud.join(" ")}`,
        );
      }
      const w: Word[] = await listen(b.folder, edit, source);
      return text(
        w.length
          ? w
              .filter((x) => inside(x[1]))
              .map(([t, a]) => `[${a}] ${t}`)
              .join(" ")
          : `Nobody says anything in ${source}.`,
      );
    },
  );

  const worked = async (
    b: Bench,
    why: string,
    answers: string | undefined,
    says: (was: Edit, now: Edit) => string,
    f: (edit: Edit) => Edit,
  ) => {
    let line = "";
    const r = await b.folder.work(fresh(), "agent", why, answers, (edit) => {
      const now = f(edit);
      line = says(edit, now);
      return difference(edit, now);
    });
    return done(r, line);
  };

  tool(
    "cut",
    "Cutting",
    "Cuts the video without doing sums: titles and sounds stay on their moments. All times are ms of the video as it was before this call, also with several cuts at once.",
    { cuts: z.array(CUT).min(1).max(200), why, answers },
    false,
    async (b, a) =>
      worked(
        b,
        a.why,
        a.answers,
        (_, now) => `Done. The shots now:\n${shots(now)}`,
        (edit) => trim(edit, a.cuts as Cut[]).edit,
      ),
  );

  tool(
    "change",
    "Making a change",
    "Adds, sets, removes or moves things in edit.json: shots, titles, sounds, transitions, music, colour, keyframes. All of it happens or none, as one undoable step. The format is in guide.",
    { commands: z.array(Command).min(1).max(1000), why, answers },
    false,
    async (b, a) =>
      done(await b.folder.change({ id: fresh(), by: "agent", why: a.why, commands: a.commands, ...(a.answers && { answers: a.answers }) })),
  );

  const hear = async (b: Bench) => {
    const { edit } = await b.folder.read();
    for (const id of new Set(edit.clips.filter((c) => (c.gain_db ?? 0) > -60).map((c) => c.source)))
      if (edit.sources[id]!.kind === "video") await listen(b.folder, edit, id);
    const all = words(b.folder, edit);
    if (!heard(edit, all).length) throw new Wrong("Nobody says anything in the shots on the timeline");
    return all;
  };
  tool(
    "tighten",
    "Taking out the pauses",
    "Takes out the silences and the ums between words.",
    {
      longest_ms: z.number().min(150).max(5000).optional().describe("Silences shorter than this stay. 450 if left out"),
      fillers: z.boolean().optional().describe("Also take out um and uh. Yes if left out"),
      answers,
    },
    false,
    async (b, a) => {
      const all = await hear(b);
      return worked(
        b,
        "Took the pauses out",
        a.answers,
        (was, now) => `Took out ${s(length(was) - length(now))}. The shots now:\n${shots(now)}`,
        (edit) => {
          const cuts = silences(edit, all, { longest: a.longest_ms, fillers: a.fillers });
          return cuts.length ? trim(edit, cuts).edit : edit;
        },
      );
    },
  );
  tool(
    "captions",
    "Writing the captions",
    "Writes captions as titles named cap-1, cap-2 and so on, in place of the ones there were. Style them all with params, the same fields as a title's.",
    {
      params: z.record(z.string(), z.json()).optional().describe('Such as {"font":"Anton","size":90,"y":0.3,"fill":"#FFE14A"}'),
      words: z.int().min(1).max(12).optional().describe("Most words at once. 4 if left out"),
      answers,
    },
    false,
    async (b, a) => {
      const all = await hear(b);
      return worked(
        b,
        "Put captions on it",
        a.answers,
        (_, now) =>
          `Captions:\n${now
            .titles!.filter((t) => /^cap-\d+$/.test(t.id))
            .map((t) => `${t.at} titles/${t.id}: ${t.params.text}`)
            .join("\n")}\nThe words were heard by a small model, so read them for mistakes.`,
        (edit) => ({
          ...edit,
          titles: [
            ...(edit.titles ?? []).filter((t) => !/^cap-\d+$/.test(t.id)),
            ...captions(edit, all, { ...(a.params && { params: a.params }), ...(a.words && { words: a.words }) }),
          ],
        }),
      );
    },
  );

  tool(
    "undo",
    "Taking a change back",
    "Takes back your last change, or the one you name.",
    { change: z.string().optional() },
    false,
    async (b, a) => {
      const r = await b.folder.undo(fresh(), "agent", a.change);
      return done(r, r.ok ? `Taken back. The shots now:\n${shots(r.project.edit)}` : undefined);
    },
  );

  tool(
    "render",
    "Making the MP4",
    "Makes the finished video, an MP4 any phone or website plays, in the folder's exports. Takes from less than the video's length to several times it, depending on the computer.",
    { name: z.string().max(80).optional() },
    true,
    async (b, a) => {
      const stem =
          (a.name ?? b.folder.name)
            .replace(/\.mp4$/i, "")
            .replace(/[^\p{L}\p{N} ._-]/gu, "-")
            .replace(/^\.+/, "") || "video",
        dir = join(b.folder.root, "exports");
      mkdirSync(dir, { recursive: true });
      let to = join(dir, `${stem}.mp4`);
      for (let n = 2; existsSync(to); n++) to = join(dir, `${stem}-${n}.mp4`);
      const r = await b.studio.film(to, (x) => b.folder.tell(`Making the MP4, ${Math.round(x * 100)}%`));
      return text(`${to}`, `${s(r.ms)} of video, made in ${s(r.took)}.`);
    },
  );

  tool(
    "open",
    "Opening the window",
    "Opens the editor's window for the person to watch and edit along, and gives its address.",
    {},
    true,
    async (b) => {
      b.window ??= await serve(b.folder);
      return text(`The window for ${b.folder.name} is at ${b.window.url}. Give the person this link. It works while you are running.`);
    },
  );

  const stop = async () => {
    await closeChrome();
    for (const b of benches.values()) rmSync(b.folder.own("busy.json"), { force: true });
    process.exit(0);
  };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
  process.stdin.on("close", () => void stop());
  await server.connect(new StdioServerTransport());
}
