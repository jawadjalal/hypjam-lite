// What a file is, and what the window needs to show it: a filmstrip, how loud it is, its beats, and a copy a browser can play.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { beats, canvasFor, peaks, type Edit, type Word } from "../core/index.ts";
import type { Folder } from "./folder.ts";
import { converting, LOCAL, pcm, reading, run, whole } from "./run.ts";

export interface Probe {
  kind: "video" | "audio" | "image";
  ms?: number;
  w?: number;
  h?: number;
  fps?: number;
  sound: boolean;
  /** whether a browser can play it as it is */ plays: boolean;
}
export interface About {
  url: string;
  name: string;
  still?: boolean;
  heard?: boolean;
  strip?: string;
  stripFps?: number;
  stripCount?: number;
  peaks?: number[];
  peaksPerSecond?: number;
  beats?: { t: number; strong: boolean }[];
  words?: Word[];
}

interface Stream {
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  avg_frame_rate?: string;
  side_data_list?: { rotation?: number }[];
  disposition?: { attached_pic?: number };
}

export async function probe(file: string): Promise<Probe> {
  const j = JSON.parse(
    (await run("ffprobe", ["-v", "error", ...LOCAL, "-show_streams", "-show_format", "-of", "json", file])).toString(),
  ) as { streams: Stream[]; format: { format_name: string; duration?: string } };
  const v = j.streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic),
    a = j.streams.find((s) => s.codec_type === "audio"),
    ms = Math.floor(Number(j.format.duration ?? 0) * 1000);
  const image = /\.(jpe?g|png|webp)$/i.test(file);
  if (!v && !a) throw new Error(`${basename(file)} has no picture and no sound in it`);
  if (!v) return { kind: "audio", ms, sound: true, plays: /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(file) };
  // A phone films lying down and says how to turn it.
  const turned = Math.abs(v.side_data_list?.find((x) => x.rotation)?.rotation ?? 0) % 180 === 90,
    [w, h] = turned ? [v.height!, v.width!] : [v.width!, v.height!];
  if (image) return { kind: "image", w, h, sound: false, plays: true };
  const [n = 0, d = 1] = (v.avg_frame_rate ?? "").split("/").map(Number);
  const picture = /^(vp8|vp9|av1)$/.test(v.codec_name) || (v.codec_name === "h264" && /^yuvj?420p$/.test(v.pix_fmt ?? "")),
    sound = !a || /^(aac|mp3|opus|vorbis|flac)$/.test(a.codec_name);
  return {
    kind: "video",
    ms,
    w,
    h,
    fps: d ? n / d : 30,
    sound: !!a,
    plays: picture && sound && /^(mov|matroska,webm)/.test(j.format.format_name) && !/\.mkv$/i.test(file),
  };
}

/** The usual frame rate nearest to the footage's. */
export function canvasOf(p: Probe): Edit["canvas"] {
  const fps = [24, 25, 30, 50, 60].reduce((a, b) => (Math.abs(b - (p.fps ?? 30)) < Math.abs(a - (p.fps ?? 30)) ? b : a));
  return canvasFor(p.w!, p.h!, fps);
}

/** Frames larger than this are too slow to jump between, so a smaller copy is used, also in the finished video. */
const MOST = 1920;
const TALL = 144;

export class Library {
  private known = new Map<string, About>();
  private going = new Map<string, Promise<void>>();
  /** Goes up whenever something more is known. */
  turn = 0;
  readonly folder: Folder;
  constructor(folder: Folder) {
    this.folder = folder;
    mkdirSync(folder.own("screen"), { recursive: true });
  }

  /** Everything known by now. The rest is being worked out. */
  all(edit: Edit): Record<string, About> {
    return Object.fromEntries(
      Object.keys(edit.sources).map((id) => {
        const path = edit.sources[id]!.path,
          about = this.known.get(id),
          words = wordsOf(this.folder, id);
        if (!about) void this.learn(id, edit).catch((e: Error) => console.error(`${path}: ${e.message}`));
        return [
          id,
          {
            ...(about ?? {
              url: "",
              name: basename(path, extname(path)),
              ...(edit.sources[id]!.kind === "image" && { still: true, url: `./media/${id}` }),
            }),
            ...(words && { words }),
          },
        ];
      }),
    );
  }
  async ready(edit: Edit) {
    await Promise.all(Object.keys(edit.sources).map((id) => this.learn(id, edit)));
  }

  learn(id: string, edit: Edit): Promise<void> {
    let job = this.going.get(id);
    if (!job)
      this.going.set(
        id,
        (job = this.look(id, edit).then((a) => {
          this.known.set(id, a);
          this.turn++;
        })),
      );
    return job;
  }
  /** The file the window plays: the footage, or the copy made of it. */
  played(id: string, edit: Edit): string {
    const file = this.folder.file(id, edit),
      copy = this.folder.own("screen", `${keyOf(file)}.mp4`);
    return existsSync(copy) ? copy : file;
  }

  private async look(id: string, edit: Edit): Promise<About> {
    const file = this.folder.file(id, edit),
      key = keyOf(file),
      kept = this.folder.own("screen", `${key}.json`);
    if (existsSync(kept)) return JSON.parse(readFileSync(kept, "utf8")) as About;
    const p = await probe(file),
      out: About = { url: `./media/${id}`, name: basename(file, extname(file)), ...(p.kind === "image" && { still: true }) };
    await Promise.all([
      p.kind === "video" &&
        reading(async () => {
          const seconds = Math.max(0.1, p.ms! / 1000),
            wide = 2 * Math.round((TALL * p.w!) / p.h! / 2),
            n = Math.max(1, Math.min(Math.floor(16000 / wide), 60, Math.ceil(seconds * 4)));
          await whole(this.folder.own("screen", `${key}.jpg`), (tmp) =>
            run("ffmpeg", [
              "-v",
              "error",
              "-nostdin",
              "-y",
              ...LOCAL,
              "-i",
              file,
              "-an",
              "-vf",
              `fps=${(n / seconds).toFixed(6)},scale=${wide}:${TALL},tpad=stop_mode=clone:stop=${n},tile=${n}x1`,
              "-frames:v",
              "1",
              "-q:v",
              "4",
              tmp,
            ]),
          );
          Object.assign(out, { strip: `./strip/${key}.jpg`, stripCount: n, stripFps: n / seconds });
        }),
      p.kind === "video" &&
        (!p.plays || Math.max(p.w!, p.h!) > MOST) &&
        converting(() =>
          whole(this.folder.own("screen", `${key}.mp4`), (tmp) =>
            run("ffmpeg", [
              "-v",
              "error",
              "-nostdin",
              "-y",
              ...LOCAL,
              "-i",
              file,
              "-map",
              "0:v:0",
              "-map",
              "0:a:0?",
              "-vf",
              `scale='if(gt(iw,ih),min(iw,${MOST}),-2)':'if(gt(iw,ih),-2,min(ih,${MOST}))',format=yuv420p`,
              "-c:v",
              "libx264",
              "-preset",
              "veryfast",
              "-crf",
              "18",
              "-g",
              "15",
              "-c:a",
              "aac",
              "-b:a",
              "192k",
              "-movflags",
              "+faststart",
              tmp,
            ]),
          ),
        ),
      p.sound &&
        reading(async () => {
          const wave = await pcm(file, 11025),
            loud = peaks(wave, 11025).map((x) => Math.round(x * 1000) / 1000);
          // Beats are only looked for in music. In talk they would be made up.
          Object.assign(out, {
            heard: loud.some((x) => x > 0.004),
            peaks: loud,
            peaksPerSecond: 100,
            ...(p.kind === "audio" && { beats: beats(wave, 11025)?.beats }),
          });
        }),
    ]);
    writeFileSync(kept, JSON.stringify(out));
    return out;
  }
}
/** The same file is only looked at once. A changed one gets a new key. */
export function keyOf(file: string): string {
  const s = statSync(file);
  return createHash("sha256").update(`1 ${file} ${s.size} ${s.mtimeMs}`).digest("hex").slice(0, 16);
}

export function wordsOf(folder: Folder, id: string): Word[] | undefined {
  const file = folder.own("words", `${id}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Word[]) : undefined;
}
export function saveWords(folder: Folder, id: string, words: Word[]) {
  const file = folder.own("words", `${id}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(words));
}
export const pathTo = (...p: string[]) => join(import.meta.dirname, "..", ...p);
