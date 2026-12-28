// Reads a file in the browser: how long it is, a filmstrip, how loud it is and where its beats are. The file never leaves the computer.
import { beats, peaks, type Source } from "../core/index.ts";
import type { Footage } from "./store.ts";

const HEAR_UP_TO = 400e6; // bytes; decoding sound takes the whole file into memory
const RATE = 11025;

const event = (v: HTMLVideoElement, what: string) =>
  new Promise<void>((ok, no) => {
    const late = setTimeout(() => no(new Error("This browser can't read this file")), 20_000);
    v.addEventListener(what, () => (clearTimeout(late), ok()), { once: true });
    v.addEventListener(
      "error",
      () => (clearTimeout(late), no(new Error("This browser can't play this kind of file. MP4 works everywhere"))),
      { once: true },
    );
  });

async function sound(file: Blob): Promise<Pick<Footage, "heard" | "peaks" | "peaksPerSecond" | "beats">> {
  if (file.size > HEAR_UP_TO) return { heard: true };
  try {
    const wave = (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer())).getChannelData(0);
    const loud = peaks(wave, RATE);
    return { heard: loud.some((x) => x > 0.004), peaks: loud, peaksPerSecond: 100, beats: beats(wave, RATE)?.beats };
  } catch {
    return { heard: false }; // It has no sound in it.
  }
}

const CELL = { w: 256, h: 144 };
async function filmstrip(v: HTMLVideoElement): Promise<Pick<Footage, "strip" | "stripFps" | "stripCount">> {
  const n = Math.min(48, Math.max(4, Math.ceil(v.duration * 4)));
  const c = document.createElement("canvas");
  c.width = CELL.w * n;
  c.height = CELL.h;
  const pen = c.getContext("2d")!;
  const k = Math.max(CELL.w / v.videoWidth, CELL.h / v.videoHeight);
  const w = CELL.w / k,
    h = CELL.h / k;
  for (let i = 0; i < n; i++) {
    const there = event(v, "seeked");
    v.currentTime = ((i + 0.5) / n) * v.duration;
    await there;
    pen.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, i * CELL.w, 0, CELL.w, CELL.h);
  }
  return { strip: c.toDataURL("image/jpeg", 0.75), stripFps: n / v.duration, stripCount: n };
}

export const idFor = (name: string, taken: (id: string) => boolean) => {
  const stem =
    name
      .replace(/\.[^.]+$/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "file";
  let id = stem;
  for (let n = 2; taken(id); n++) id = `${stem}-${n}`;
  return id;
};

export async function read(file: File): Promise<{ source: Source; about: Footage }> {
  const url = URL.createObjectURL(file),
    name = file.name.replace(/\.[^.]+$/, ""),
    path = `media/${file.name.replace(/[\\/]/g, "-")}`;
  try {
    if (file.type.startsWith("image/")) {
      const i = new Image();
      i.src = url;
      await i.decode().catch(() => {
        throw new Error("This browser can't read this picture");
      });
      return { source: { kind: "image", path, w: i.naturalWidth, h: i.naturalHeight }, about: { url, name, still: true } };
    }
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    const there = event(v, "loadeddata");
    v.src = url;
    await there;
    if (!Number.isFinite(v.duration)) throw new Error("This file doesn't say how long it is. Convert it to MP4 first");
    const ms = Math.floor(v.duration * 1000);
    if (!v.videoWidth) return { source: { kind: "audio", path, ms }, about: { url, name, ...(await sound(file)) } };
    // Read before the video is let go, because after that it has no size.
    const { videoWidth: w, videoHeight: h } = v;
    const [strip, heard] = await Promise.all([filmstrip(v), sound(file)]);
    v.removeAttribute("src");
    v.load();
    return { source: { kind: "video", path, ms, w, h }, about: { url, name, ...strip, ...heard } };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}
