// Plays the edit: one video element per shot, the next one waiting on its first frame, and the music as the clock.
import type { Clip, Edit } from "../core/index.ts";
import { letter } from "./letters.ts";
import { Picture, type Drawn, type Grade, type Move, type Place } from "./picture.ts";
import { ear, gain } from "./sound.ts";
import { get, set, time, without, type Footage } from "./store.ts";
import { long, sample, sourceAt, spans, speedAt, total, type Span } from "./time.ts";

type Item = Clip & { at?: number };
export interface Frame {
  id: string;
  item: Item;
  into: number;
  grade: Grade;
}
export const gradeOf = (edit: Edit, c: Pick<Clip, "grade">): Grade => ({ ...edit.grade, ...c.grade });
/** The transition running at `ms`. Where two overlap the nearer cut wins. */
export function crossing(
  edit: Edit,
  ms: number,
): { move: Move; params: Record<string, unknown>; progress: number; from: Span; to: Span } | undefined {
  if (!edit.transitions?.length) return undefined;
  const all = spans(edit),
    half = 500 / edit.canvas.fps;
  let best: ReturnType<typeof crossing>,
    near = Infinity;
  for (const t of edit.transitions) {
    const i = all.findIndex((x) => x.clip.id === t.after),
      move = get().moves.find((m) => m.id === t.transition);
    if (i < 0 || !all[i + 1] || !move) continue;
    const off = ms + half - all[i]!.end,
      progress = move.swap + off / t.ms;
    if (progress > 0 && progress < 1 && Math.abs(off) < near) {
      near = Math.abs(off);
      best = { move, params: t.params, progress, from: all[i]!, to: all[i + 1]! };
    }
  }
  return best;
}
/** What the picture shows at `ms`. A shot on top covers the others. */
export function frameAt(edit: Edit, ms: number): Frame | undefined {
  for (const b of get().off.includes("over") ? [] : (edit.over ?? []).toReversed())
    if (ms >= b.at && ms < b.at + long(b, edit.canvas.fps))
      return { id: `over/${b.id}`, item: b, into: ms - b.at, grade: gradeOf(edit, b) };
  return shotAt(edit, ms);
}
/** The shot on the timeline at `ms`, whatever lies on top of it. */
function shotAt(edit: Edit, ms: number): Frame | undefined {
  const all = spans(edit),
    s = all.find((x) => ms >= x.start && ms < x.end) ?? all.at(-1);
  return s && { id: `clips/${s.clip.id}`, item: s.clip, into: Math.min(s.ms - 1, ms - s.start), grade: gradeOf(edit, s.clip) };
}
/** Whether a shot in this place hides all that is under it. Footage always fills the frame at scale 1. */
export const covers = (p: Place): boolean => p.opacity >= 1 && !p.rotate && p.scale / 2 - Math.max(Math.abs(p.x), Math.abs(p.y)) >= 0.5;
export function placeAt(c: Item, into: number): Place {
  const k = c.keys ?? {};
  return {
    x: sample(k.x, into, 0),
    y: sample(k.y, into, 0),
    scale: sample(k.scale, into, 1),
    rotate: sample(k.rotate, into, 0),
    opacity: sample(k.opacity, into, 1),
  };
}

// Bumped whenever something the picture shows arrives late (a video frame, a filmstrip, a font). A paused picture is drawn again when it changes.
let stamp = 0;
const dirty = () => {
  stamp++;
};
if (typeof document !== "undefined") document.fonts?.addEventListener("loadingdone", dirty);
const videos = new Map<string, HTMLVideoElement>(),
  strips = new Map<string, HTMLImageElement>();
function video(id: string, f: Footage): HTMLVideoElement {
  const known = videos.get(id);
  // Evict by last use. A voice can outlive dozens of cutaways.
  if (known) {
    videos.delete(id);
    videos.set(id, known);
    if (known.dataset.url === f.url) return known;
  }
  const v = known ?? document.createElement("video");
  if (!known) for (const e of ["seeked", "loadeddata", "error"]) v.addEventListener(e, dirty);
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.dataset.url = f.url;
  v.src = f.url;
  videos.set(id, v);
  // A long edit has hundreds of shots. Only the ones nearby stay open.
  for (const old of videos.keys()) {
    if (videos.size <= 10) break;
    if (old === id) continue;
    const o = videos.get(old)!;
    o.pause();
    o.removeAttribute("src");
    o.load();
    videos.delete(old);
  }
  return v;
}
export function strip(url: string): HTMLImageElement {
  let i = strips.get(url);
  if (!i) {
    i = new Image();
    i.addEventListener("load", dirty);
    i.src = url;
    strips.set(url, i);
  }
  return i;
}
const cells = new Map<string, HTMLCanvasElement>();
/** One picture out of a filmstrip. The whole strip is often wider than a graphics card takes. */
export function cell(f: Footage, seconds: number): HTMLCanvasElement | undefined {
  const i = strip(f.strip!),
    n = f.stripCount ?? 1,
    k = Math.max(0, Math.min(n - 1, Math.floor(seconds * (f.stripFps ?? 4)))),
    key = `${f.strip} ${k}`;
  let c = cells.get(key);
  if (c) return c;
  if (!i.complete || !i.naturalWidth) return undefined;
  const w = i.naturalWidth / n;
  c = document.createElement("canvas");
  c.width = w;
  c.height = i.naturalHeight;
  c.getContext("2d")!.drawImage(i, -k * w, 0);
  if (cells.size > 60) cells.delete(cells.keys().next().value!);
  cells.set(key, c);
  return c;
}
// Past its end a video stops on its last frame and reports a time short of the one asked for. Aim at that time, or each seeked event would ask again while paused.
const seek = (v: HTMLVideoElement, s: number) => {
  const to = v.duration > 0 ? Math.min(s, v.duration - 0.001) : s;
  if (!v.seeking && Math.abs(v.currentTime - to) > 0.008) v.currentTime = to;
};

/** How long the picture is still drawn after a change: the histogram and the page behind it ease towards a new frame. */
const SETTLE = 700;
/** What a paused picture was drawn from. Each value is compared by identity (or by value for numbers and booleans). */
export type Mark = Record<string, unknown>;
/** Whether the picture has to be drawn again: nothing it shows is the same as when it was last drawn. */
export function moved(was: Mark | undefined, now: Mark): boolean {
  if (!was) return true;
  return Object.keys(now).some((k) => !Object.is(was[k], now[k]));
}

export class Player {
  private picture: Picture;
  private words: CanvasRenderingContext2D;
  private song = ear.song;
  private was = false;
  private last = 0;
  private timer = 0;
  private drawn = new Set<string>();
  onFrame?: (canvas: HTMLCanvasElement) => void;
  private byHand = false;
  private early = false;
  private busy = new Set<HTMLVideoElement>();
  private seen: Mark | undefined;
  private until = 0;
  private size = [0, 0] as [number, number];
  constructor(film: HTMLCanvasElement, words: HTMLCanvasElement) {
    this.picture = new Picture(film);
    this.words = words.getContext("2d")!;
    this.last = performance.now();
    this.timer = requestAnimationFrame(this.tick);
  }
  stop() {
    cancelAnimationFrame(this.timer);
    this.song.pause();
    ear.hush();
    videos.forEach((v) => v.pause());
  }

  private tick = (at: number) => {
    if (this.byHand) {
      this.last = at;
      this.timer = requestAnimationFrame(this.tick);
      return;
    }
    const s = get(),
      edit = s.project.edit,
      end = total(edit),
      step = Math.min(100, at - this.last),
      music = edit.music,
      song = music?.source && !music.off ? s.footage[music.source] : undefined,
      from = music?.in ?? 0;
    this.last = at;
    ear.follow(song, time.get());
    if (s.playing) {
      if (!this.was) {
        ear.wake();
        ear.ready();
      }
      const before = time.get();
      let t = before + step;
      // The song is the clock, because a jump in it is heard and a jump in the picture is not seen.
      if (song && t + from < (edit.sources[music!.source!]?.ms ?? 0)) {
        const heard = this.song.currentTime * 1000 - from;
        if (this.song.paused) {
          this.song.currentTime = (before + from) / 1000;
          void this.song.play().catch(() => {});
        } else if (Math.abs(heard - t) > 250) this.song.currentTime = (t + from) / 1000;
        else t += (heard - t) * 0.1;
      } else if (!this.song.paused) this.song.pause();
      ear.pass(before - (this.was ? 0 : 1), t);
      if (t >= end) {
        if (s.loop) {
          t = 0;
          this.song.currentTime = from / 1000;
        } else {
          t = end;
          set({ playing: false });
        }
      }
      time.set(t);
    } else if (this.was) {
      this.song.pause();
      ear.hush();
    }
    this.was = get().playing;
    // Paused, the picture is drawn only just after something it shows has changed. Playing, it is drawn every frame.
    const ms = time.get(),
      mark: Mark = {
        ms,
        playing: s.playing,
        project: s.project,
        footage: s.footage,
        moves: s.moves,
        before: s.before,
        off: s.off,
        onFrame: this.onFrame,
        stamp,
      };
    if (moved(this.seen, mark)) this.until = at + SETTLE;
    if (s.playing || at < this.until) this.show(ms, s.playing);
    this.seen = mark;
    this.timer = requestAnimationFrame(this.tick);
  };

  private show(ms: number, playing: boolean) {
    const s = get(),
      edit = s.before ? without(s) : s.project.edit,
      f = frameAt(edit, Math.min(ms, total(edit) - 1)),
      busy = (this.busy = new Set<HTMLVideoElement>()),
      { canvas } = this.picture;
    if (!f) {
      this.picture.clear();
      this.words.clearRect(0, 0, this.words.canvas.width, this.words.canvas.height);
      return;
    }
    const all = spans(edit),
      voice = all.find((x) => ms >= x.start && ms < x.end),
      top = f.id.startsWith("over/") ? f : undefined,
      // A shot on top that is smaller, turned or see-through shows the one below it.
      under = top ? (covers(placeAt(top.item, top.into)) ? undefined : shotAt(edit, Math.min(ms, total(edit) - 1))) : f,
      over = under && crossing(edit, ms),
      drawn = new Set<string>();
    if (over) {
      const side = (x: Span) =>
        this.layer(
          { id: `clips/${x.clip.id}`, item: x.clip, into: ms - x.start, grade: gradeOf(edit, x.clip) },
          playing,
          busy,
          x === voice,
        );
      const from = side(over.from),
        to = side(over.to);
      if ((from || to) && !this.early) {
        this.picture.cross(over.move, over.params, over.progress, from ?? to, to ?? from);
        drawn.add(under.id);
      }
    } else if (under) {
      const got = this.layer(under, playing, busy, under.item === voice?.clip);
      if (got && !this.early) {
        this.picture.clear();
        this.picture.draw(...got);
        drawn.add(under.id);
      }
    }
    if (top) {
      const got = this.layer(top, playing, busy, false);
      if (got && !this.early) {
        if (!under) this.picture.clear();
        this.picture.draw(...got);
        drawn.add(top.id);
      }
      // Under a shot that hides it, the one below goes on talking.
      if (playing && voice && !under)
        this.layer({ id: `clips/${voice.clip.id}`, item: voice.clip, into: ms - voice.start, grade: {} }, true, busy, true);
    }
    if (drawn.size) this.drawn = drawn;
    if (playing) {
      // The next picture and the next voice wait on their first frame.
      const ahead = ms + 1200,
        soon = frameAt(edit, ahead),
        next = all.find((x) => x.start > ms && x.start <= ahead);
      const prepare = (id: string, clip: Clip) => {
        const file = s.footage[clip.source];
        if (!file || file.still) return;
        const v = video(id, file);
        if (busy.has(v)) return;
        v.pause();
        seek(v, sourceAt(clip, 0) / 1000);
      };
      if (next) prepare(`clips/${next.clip.id}`, next.clip);
      if (soon && soon.item !== next?.clip && soon.id !== f.id) prepare(soon.id, soon.item);
    }
    videos.forEach((x) => {
      if ((!busy.has(x) || !playing) && !x.paused) x.pause();
    });
    // The first look only sends the videos to their moment.
    if (this.early) return;
    this.write(edit, ms, canvas.width, canvas.height);
    this.onFrame?.(canvas);
  }

  /** Brings one shot to its moment, and gives what there is to draw of it.  */
  private layer(f: Frame, playing: boolean, busy: Set<HTMLVideoElement>, heard: boolean): Drawn | undefined {
    const about = get().footage[f.item.source];
    if (!about) return undefined;
    const place = placeAt(f.item, f.into);
    if (about.still) {
      const i = strip(about.url);
      return i.complete && i.naturalWidth ? [i, [i.naturalWidth, i.naturalHeight], place, f.grade] : undefined;
    }
    const v = video(f.id, about),
      most = get().project.edit.sources[f.item.source]?.ms ?? Infinity,
      source = sourceAt(f.item, f.into);
    const want = Math.max(0, Math.min(most - 40, source)) / 1000;
    busy.add(v);
    if (playing) {
      const speed = Math.max(0.0625, Math.min(16, speedAt(f.item, f.into)));
      if (Math.abs(v.playbackRate - speed) > 0.01) v.playbackRate = speed;
      if ((v.paused && v.readyState < 2) || Math.abs(v.currentTime - want) > 0.18 * Math.max(1, speed)) seek(v, want);
      const quiet = !heard || !about.heard || source >= most;
      if (v.muted !== quiet) v.muted = quiet;
      if (!quiet) ear.adopt(v).gain.value = gain(f.item.gain_db);
      if (v.paused) void v.play().catch(() => {});
    } else seek(v, want);
    // On its way to another moment a video keeps its old frame, and a filmstrip is nearer.
    if (v.readyState >= 2 && !(v.seeking && !this.drawn.has(f.id))) return [v, [v.videoWidth, v.videoHeight], place, f.grade];
    if (this.early || !about.strip) return undefined;
    const c = cell(about, want);
    return c && [c, [c.width, c.height], place, f.grade];
  }

  /** The titles, on their own canvas over the picture. */
  private write(edit: Edit, ms: number, w: number, h: number) {
    const c = this.words;
    if (c.canvas.width !== w || c.canvas.height !== h) {
      c.canvas.width = w;
      c.canvas.height = h;
    }
    c.clearRect(0, 0, w, h);
    for (const x of get().off.includes("titles") ? [] : (edit.titles ?? []))
      if (ms >= x.at && ms < x.at + x.ms) letter(c, x, ms, w, h, edit.canvas.w);
  }
  /** Draws again at the next tick though nothing changed: for somebody new who wants the picture. */
  redraw() {
    stamp++;
  }
  resize(w: number, h: number) {
    this.size = [w, h];
    stamp++;
    if (!this.byHand) this.picture.resize(w, h);
  }
  /** Hands the picture over to whoever makes the video, at this size, until the returned function is called. */
  hold(w: number, h: number) {
    this.byHand = true;
    this.picture.resize(w, h);
    this.song.pause();
    ear.hush();
    return () => {
      this.byHand = false;
      stamp++;
      this.picture.resize(...this.size);
    };
  }
  /** The finished picture at `ms`, once every shot in it has got there. */
  async at(ms: number): Promise<[HTMLCanvasElement, HTMLCanvasElement]> {
    this.early = true;
    this.show(ms + 1, false);
    this.early = false;
    const began = performance.now();
    while ([...this.busy].some((v) => !v.error && (v.seeking || v.readyState < 2)) && performance.now() - began < 5000)
      await new Promise((ok) => setTimeout(ok, 3));
    this.show(ms + 1, false);
    this.seen = undefined;
    return [this.picture.canvas, this.words.canvas];
  }
}
