// Makes the video in the browser one frame at a time, so a slow computer takes longer and never drops a frame.
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { duckAt } from "../core/index.ts";
import { fontsOf } from "./fonts.ts";
import type { Player } from "./player.ts";
import { DUCK, ear, gain, talking } from "./sound.ts";
import { get, set, time } from "./store.ts";
import { sourceAt, spans, speedAt, total } from "./time.ts";

const RATE = 48000;
const PICTURE = [
    ["avc1.640034", "avc"],
    ["avc1.4d0034", "avc"],
    ["vp09.00.51.08", "vp9"],
    ["av01.0.13M.08", "av1"],
  ] as const,
  SOUND = [
    ["mp4a.40.2", "aac"],
    ["opus", "opus"],
  ] as const;

/** Everything heard, mixed at once. */
export async function mix(end: number): Promise<AudioBuffer> {
  const {
      project: { edit },
      footage,
      pack,
    } = get(),
    room = new OfflineAudioContext(2, Math.max(1, Math.ceil((end / 1000) * RATE)), RATE);
  const lay = async (
    url: string,
    at: number,
    from: number,
    long: number | undefined,
    set: (level: AudioParam, rate: AudioParam) => void,
  ) => {
    const file = await ear.load(url).catch(() => undefined);
    if (!file) return;
    const v = room.createBufferSource(),
      g = room.createGain();
    v.buffer = file;
    v.connect(g).connect(room.destination);
    set(g.gain, v.playbackRate);
    const late = Math.max(0, -at);
    v.start(Math.max(0, at) / 1000, (from + late) / 1000);
    if (long !== undefined) v.stop((at + long) / 1000);
  };
  const music = edit.music,
    song = music?.source && !music.off ? footage[music.source] : undefined,
    said = talking(edit, footage);
  await Promise.all([
    song &&
      lay(song.url, 0, music!.in ?? 0, undefined, (level) => {
        if (!said.length) {
          level.value = gain(music!.gain_db);
          return;
        }
        for (let t = 0; t <= end; t += 30)
          level.setValueAtTime(gain((music!.gain_db ?? 0) + duckAt(said, t, music!.duck_db ?? DUCK)), t / 1000);
      }),
    ...(edit.sounds ?? [])
      .filter((s) => pack[s.sound])
      .map((s) =>
        lay(pack[s.sound]!.url, s.at - pack[s.sound]!.hit, 0, undefined, (level) => {
          level.value = gain(s.gain_db);
        }),
      ),
    ...spans(edit)
      .filter((s) => footage[s.clip.source]?.heard && gain(s.clip.gain_db))
      .map(({ clip, start, ms, end }) =>
        lay(footage[clip.source]!.url, start, clip.in, ms, (level, rate) => {
          // Four thousandths of a second in and out, or every cut in the middle of a sound would click.
          const loud = gain(clip.gain_db),
            soft = Math.min(4, ms / 4);
          level.setValueAtTime(0, start / 1000);
          level.linearRampToValueAtTime(loud, (start + soft) / 1000);
          level.setValueAtTime(loud, (end - soft) / 1000);
          level.linearRampToValueAtTime(0, end / 1000);
          if (Array.isArray(clip.speed)) for (let t = 0; t < ms; t += 50) rate.setValueAtTime(speedAt(clip, t), (start + t) / 1000);
          else rate.value = clip.speed ?? 1;
        }),
      ),
  ]);
  const all = await room.startRendering(),
    sides = [0, 1].map((c) => all.getChannelData(c));
  let top = 0;
  for (const d of sides) for (const x of d) top = Math.max(top, Math.abs(x));
  // Sounds landing on top of each other can go past full. Then all of it comes down together, so nothing crackles.
  if (top > 0.98) for (const d of sides) for (let i = 0; i < d.length; i++) d[i]! *= 0.98 / top;
  return all;
}

/** The finished video, nothing if it was stopped, or a failure where this browser can't make one. */
export async function film(player: Player): Promise<Blob | undefined> {
  if (!("VideoEncoder" in window && "AudioEncoder" in window))
    throw new Error("This browser can't make video files. Try a newer Chrome, Edge or Safari");
  const edit = get().project.edit,
    { fps, w, h } = edit.canvas,
    end = total(edit),
    was = time.get(),
    off = get().off;
  const picture = { width: w, height: h, bitrate: Math.round(w * h * fps * 0.2), framerate: fps },
    sound = { sampleRate: RATE, numberOfChannels: 2, bitrate: 256_000 };
  const pick = async <T extends readonly (readonly [string, string])[]>(
    from: T,
    fits: (codec: string) => Promise<{ supported?: boolean }>,
  ): Promise<T[number] | undefined> => {
    for (const x of from)
      if (
        await fits(x[0]).then(
          (r) => r.supported,
          () => false,
        )
      )
        return x;
    return undefined;
  };
  const [seen, heard] = await Promise.all([
    pick(PICTURE, (codec) => VideoEncoder.isConfigSupported({ codec, ...picture })),
    pick(SOUND, (codec) => AudioEncoder.isConfigSupported({ codec, ...sound })),
  ]);
  if (!seen || !heard) throw new Error("This browser can't make video files");
  set({ playing: false, pace: 0, panel: undefined, open: undefined, before: false, off: [], recording: 0 });
  await fontsOf(edit);
  const back = player.hold(w, h),
    reel = document.createElement("canvas"),
    pen = reel.getContext("2d", { alpha: false })!;
  reel.width = w;
  reel.height = h;
  let broke: Error | undefined;
  const target = new ArrayBufferTarget(),
    fail = (e: Error) => {
      broke ??= e;
    };
  const file = new Muxer({
    target,
    fastStart: "in-memory",
    video: { codec: seen[1], width: w, height: h, frameRate: fps },
    audio: { codec: heard[1], sampleRate: RATE, numberOfChannels: 2 },
  });
  const eyes = new VideoEncoder({ output: (c, m) => file.addVideoChunk(c, m), error: fail }),
    ears = new AudioEncoder({ output: (c, m) => file.addAudioChunk(c, m), error: fail });
  try {
    eyes.configure({ codec: seen[0], ...picture, ...(seen[1] === "avc" && { avc: { format: "avc" } }) });
    ears.configure({ codec: heard[0], ...sound });
    const all = await mix(end),
      step = RATE / 10;
    for (let at = 0; at < all.length; at += step) {
      const n = Math.min(step, all.length - at),
        data = new Float32Array(n * 2);
      [0, 1].forEach((c) => all.copyFromChannel(data.subarray(c * n, (c + 1) * n), c, at));
      const bit = new AudioData({
        format: "f32-planar",
        sampleRate: RATE,
        numberOfFrames: n,
        numberOfChannels: 2,
        timestamp: Math.round((at / RATE) * 1e6),
        data,
      });
      ears.encode(bit);
      bit.close();
    }
    const many = Math.max(1, Math.round((end / 1000) * fps));
    for (let i = 0; i < many; i++) {
      if (broke) throw broke;
      if (get().recording === undefined) return undefined;
      const [shot, words] = await player.at(Math.min(end - 2, (i * 1000) / fps));
      pen.drawImage(shot, 0, 0, w, h);
      pen.drawImage(words, 0, 0, w, h);
      const frame = new VideoFrame(reel, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      eyes.encode(frame, { keyFrame: i % Math.round(fps * 2) === 0 });
      frame.close();
      while (eyes.encodeQueueSize > 6) await new Promise((ok) => setTimeout(ok, 4));
      if (i % 5 === 0) {
        set({ recording: i / many });
        time.set((i * 1000) / fps);
      }
    }
    await Promise.all([eyes.flush(), ears.flush()]);
    if (broke) throw broke;
    file.finalize();
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    for (const e of [eyes, ears]) if (e.state !== "closed") e.close();
    back();
    set({ recording: undefined, off });
    time.set(was);
  }
}
