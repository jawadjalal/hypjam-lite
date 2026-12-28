// Everything you hear while the edit plays: the song, and the pack's sounds landing on their moments.
import { duckAt, heard, type Edit, type Said, type Words } from "../core/index.ts";
import { get, type Footage } from "./store.ts";

/** A sound from the pack. `hit` is how far into the file it lands, and that is the moment the edit names. */
export interface Hit {
  url: string;
  ms: number;
  hit: number;
  use: string;
  shape: number[];
}
/** From -60 down it is silent. */
export const gain = (db: number | undefined) => ((db ?? 0) <= -60 ? 0 : 10 ** ((db ?? 0) / 20));

const spoken = new WeakMap<Edit, { of: Record<string, Footage>; said: Said[] }>();
/** When somebody talks in the finished video, as far as anybody has listened to the footage. */
export function talking(edit: Edit, footage: Record<string, Footage>): Said[] {
  const known = spoken.get(edit);
  if (known?.of === footage) return known.said;
  const words: Words = Object.fromEntries(Object.entries(footage).map(([id, f]) => [id, f.words])),
    said = heard(edit, words);
  spoken.set(edit, { of: footage, said });
  return said;
}

/** How far music drops under a voice when nobody has said. */
export const DUCK = -9;

export class Ear {
  readonly song = new Audio();
  private room?: AudioContext;
  private out?: GainNode;
  private level?: GainNode;
  private meters: AnalyserNode[] = [];
  private files = new Map<string, Promise<AudioBuffer>>();
  private live = new Set<AudioBufferSourceNode>();
  private scope: Float32Array<ArrayBuffer>[] = [];
  private heard = new Set<() => void>();

  /** Sound may only start after a press, so the room is opened at the first one. */
  wake(): AudioContext {
    if (!this.room) {
      this.room = new AudioContext();
      this.out = this.room.createGain();
      this.level = this.room.createGain();
      this.room.createMediaElementSource(this.song).connect(this.level).connect(this.out).connect(this.room.destination);
      const sides = this.room.createChannelSplitter(2);
      this.out.connect(sides);
      this.meters = [0, 1].map((i) => {
        const m = this.room!.createAnalyser();
        m.fftSize = 1024;
        sides.connect(m, i);
        return m;
      });
    }
    void this.room.resume();
    return this.room;
  }
  private own = new WeakMap<HTMLMediaElement, GainNode>();
  /** Lets a video be heard through the same way out, so the meter shows it. */
  adopt(v: HTMLMediaElement): GainNode {
    const known = this.own.get(v);
    if (known) return known;
    const room = this.wake(),
      level = room.createGain();
    room.createMediaElementSource(v).connect(level).connect(this.out!);
    this.own.set(v, level);
    return level;
  }

  /** The loudest moment just now, left and right, from 0 to 1. */
  loud(): [number, number] {
    const [l, r] = this.meters.map((m, i) => {
      const v = (this.scope[i] ??= new Float32Array(m.fftSize));
      m.getFloatTimeDomainData(v);
      return Math.min(
        1,
        v.reduce((a, x) => Math.max(a, Math.abs(x)), 0),
      );
    });
    return [l ?? 0, r ?? 0];
  }
  /** Calls `f` each time a sound starts, so a meter that is asleep can wake to show it. Returns how to stop listening. */
  onHear(f: () => void): () => void {
    this.heard.add(f);
    return () => {
      this.heard.delete(f);
    };
  }

  load(url: string): Promise<AudioBuffer> {
    let file = this.files.get(url);
    if (!file) {
      file = fetch(url)
        .then((r) => r.arrayBuffer())
        .then((b) => this.wake().decodeAudioData(b));
      this.files.set(url, file);
      file.catch(() => this.files.delete(url));
    }
    return file;
  }
  async hear(url: string, db = 0, late = 0) {
    const room = this.wake(),
      asked = room.currentTime,
      file = await this.load(url).catch(() => undefined);
    if (!file) return;
    const v = room.createBufferSource(),
      g = room.createGain(),
      skip = late / 1000 + room.currentTime - asked;
    if (skip >= file.duration) return;
    v.buffer = file;
    g.gain.value = gain(db);
    v.connect(g).connect(this.out!);
    v.start(0, Math.max(0, skip));
    this.live.add(v);
    v.onended = () => this.live.delete(v);
    this.heard.forEach((f) => f());
  }
  hush() {
    this.live.forEach((v) => v.stop());
    this.live.clear();
  }

  /** Starts every sound whose beginning lies in this stretch. */
  pass(from: number, to: number) {
    const { pack, project, off } = get();
    if (off.includes("sounds")) return;
    for (const s of project.edit.sounds ?? []) {
      const p = pack[s.sound];
      if (!p) continue;
      const at = s.at - p.hit;
      if (at > from && at <= to) void this.hear(p.url, s.gain_db, to - at);
    }
  }
  /** Fetches the edit's sounds ahead of time, so the first one is not late. */
  ready() {
    const { pack, project } = get();
    for (const s of project.edit.sounds ?? []) if (pack[s.sound]) void this.load(pack[s.sound]!.url).catch(() => {});
  }
  /** Loads the song, and sets how loud it is at this moment: lower while somebody talks. */
  follow(song: Footage | undefined, ms: number) {
    const {
      project: { edit },
      footage,
      off,
    } = get();
    if (song && this.song.dataset.url !== song.url) {
      this.song.src = song.url;
      this.song.dataset.url = song.url;
    }
    if (this.level)
      this.level.gain.value = off.includes("music")
        ? 0
        : gain((edit.music?.gain_db ?? 0) + duckAt(talking(edit, footage), ms, edit.music?.duck_db ?? DUCK));
  }
}
export const ear = new Ear();
