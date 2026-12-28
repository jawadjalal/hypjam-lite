import { flushSync } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Grab } from "./Grab.tsx";
import { Icon } from "./icons.tsx";
import { Player } from "./player.ts";
import { sizeNow, useSize } from "./size.ts";
import { sample, start, take } from "./Library.tsx";
import { get, pinned, set, time, unpin, use, type Note } from "./store.ts";
import { Playing, Showing } from "./Transport.tsx";

/** Whoever draws from the picture. One that arrives while it rests asks for it to be drawn again. */
class Seen extends Set<(c: HTMLCanvasElement) => void> {
  override add(f: (c: HTMLCanvasElement) => void) {
    super.add(f);
    scope?.player?.redraw();
    return this;
  }
}
export const scope: { player?: Player; seen: Set<(c: HTMLCanvasElement) => void> } = { seen: new Seen() };

/** Changes the layout and lets every panel glide to its new place, where the browser can. On a phone one panel replaces another at once. */
export function glide(next: Parameters<typeof set>[0]) {
  if (!document.startViewTransition || sizeNow() === "phone" || matchMedia("(prefers-reduced-motion: reduce)").matches) return set(next);
  document.startViewTransition(() => flushSync(() => set(next)));
}

export function Viewer() {
  const room = useRef<HTMLDivElement>(null),
    film = useRef<HTMLCanvasElement>(null),
    words = useRef<HTMLCanvasElement>(null),
    player = useRef<Player>(null);
  const w = use((s) => s.project.edit.canvas.w),
    h = use((s) => s.project.edit.canvas.h),
    tool = use((s) => s.tool),
    before = use((s) => s.before),
    full = use((s) => s.full),
    phone = useSize() === "phone";
  const [size, resize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const fit = () => {
      const b = room.current!.getBoundingClientRect(),
        k = Math.min(b.width / w, b.height / h);
      resize({ w: Math.floor(w * k), h: Math.floor(h * k) });
    };
    const o = new ResizeObserver(fit);
    o.observe(room.current!);
    fit();
    return () => o.disconnect();
  }, [w, h]);
  useEffect(() => {
    const p = new Player(film.current!, words.current!);
    player.current = scope.player = p;
    p.onFrame = (c) => scope.seen.forEach((f) => f(c));
    return () => p.stop();
  }, []);
  useEffect(() => {
    const k = Math.min(devicePixelRatio, w / Math.max(1, size.w));
    player.current?.resize(Math.round(size.w * k), Math.round(size.h * k));
  }, [size, w]);
  const pin = (e: React.PointerEvent) => {
    if (e.button) return;
    if (tool !== "comment") return set({ sel: undefined, note: undefined });
    e.preventDefault(); // Or the press would take the cursor out of the new note.
    const b = e.currentTarget.getBoundingClientRect(),
      id = `n${Date.now().toString(36)}`;
    set({
      playing: false,
      tool: "select",
      note: id,
      notes: [
        ...get().notes,
        {
          id,
          at_ms: Math.round(time.get()),
          point: [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height],
          text: "",
          who: "you",
        },
      ],
    });
  };
  return (
    <section className="viewer" aria-label="Picture" style={{ "--ratio": h / w } as React.CSSProperties}>
      <Glow />
      <div className="room" ref={room}>
        <div className="picture" data-tool={tool} style={{ width: size.w, height: size.h }} onPointerDown={pin}>
          <canvas ref={film} />
          <canvas ref={words} />
          <Grab w={size.w} h={size.h} />
          <Pins />
          <First />
          {before && <span className="was">Before Claude</span>}
        </div>
      </div>
      {(full || phone) && (
        <div className="transport">
          <Playing />
          <Showing />
        </div>
      )}
    </section>
  );
}

/** The light the picture throws on the room around it. It is the film itself, a few pixels wide, so it costs next to nothing. */
function Glow() {
  const out = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let last = 0;
    const show = out.current!.getContext("2d")!,
      { width: wide, height: high } = out.current!,
      few = new OffscreenCanvas(8, 5), // So few dots that nothing of the picture is left but its light.
      g = few.getContext("2d")!,
      more = new OffscreenCanvas(24, 15),
      m = more.getContext("2d")!;
    // Made larger in two soft steps on canvases this small, which costs next to nothing. A CSS blur would be worked out over half the window on every frame.
    show.imageSmoothingQuality = m.imageSmoothingQuality = "high";
    g.globalAlpha = 0.5; // Each frame is laid over the last ones, so a cut brightens the room instead of flashing it.
    // The light fades out by itself, drawn into the picture, so the page has no mask or filter to work out either.
    const fade = show.createRadialGradient(0.5, 0.5, 0.2, 0.5, 0.5, 0.5);
    fade.addColorStop(0, "#000");
    fade.addColorStop(1, "transparent");
    const draw = (film: HTMLCanvasElement) => {
      const now = performance.now();
      if (now - last < 120 || !film.width) return;
      last = now;
      g.drawImage(film, 0, 0, few.width, few.height);
      m.drawImage(few, 0, 0, more.width, more.height);
      show.clearRect(0, 0, wide, high);
      show.drawImage(more, 0, 0, wide, high);
      show.save();
      show.globalCompositeOperation = "destination-in";
      show.scale(wide, high);
      show.fillStyle = fade;
      show.fillRect(0, 0, 1, 1);
      show.restore();
    };
    scope.seen.add(draw);
    return () => {
      scope.seen.delete(draw);
    };
  }, []);
  return <canvas className="glow" ref={out} width={96} height={60} aria-hidden="true" />;
}

/** What stands where the picture will be, before there is one. */
function First() {
  const none = use((s) => !s.project.edit.clips.length),
    film = use((s) => Object.values(s.project.edit.sources).filter((x) => x.kind !== "audio").length),
    room = use((s) => !!s.room),
    file = useRef<HTMLInputElement>(null),
    [over, hover] = useState(false);
  if (!none) return null;
  return (
    <div
      className="first"
      data-over={over}
      onPointerDown={(e) => e.stopPropagation()}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          hover(true);
        }
      }}
      onDragLeave={() => hover(false)}
      onDrop={(e) => {
        hover(false);
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          void take(e.dataTransfer.files);
        }
      }}
    >
      <Icon name="film" size={28} />
      <h2>{film ? "Pick your first shot" : "Drop your footage here"}</h2>
      {film ? (
        <button className="main" onClick={start}>
          {film === 1 ? "Use it" : `Use all ${film}`}
        </button>
      ) : (
        <button className="main" onClick={() => file.current!.click()}>
          Choose files
        </button>
      )}
      {!film && (
        <p>
          {room ? (
            "Or copy it into the project folder."
          ) : (
            <>
              It stays on your computer.{" "}
              <button className="link" onClick={() => void sample()}>
                Open the sample film
              </button>
            </>
          )}
        </p>
      )}
      <input
        ref={file}
        type="file"
        accept="video/*,audio/*,image/*"
        multiple
        hidden
        onChange={(e) => e.target.files && void take(e.target.files)}
      />
    </div>
  );
}

/** Notes show on the picture around the moment they are about. */
function Pins() {
  const notes = use((s) => s.notes),
    open = use((s) => s.note),
    playing = use((s) => s.playing);
  const [t, at] = useState(0),
    any = notes.length > 0;
  // With no notes there is nothing to place, so do not follow the clock.
  useEffect(() => (any ? time.watch((ms) => at(Math.round(ms / 200) * 200)) : undefined), [any]);
  return notes
    .filter((n) => n.point && ((n.id === open && !n.text) || (!playing && Math.abs(n.at_ms - t) < 900)))
    .map((n) => (
      <div
        key={n.id}
        className="pin"
        style={{ left: `${n.point![0] * 100}%`, top: `${n.point![1] * 100}%` }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          aria-label={`Note: ${n.text || "new"}`}
          aria-expanded={n.id === open}
          onClick={() => set({ note: n.id === open ? undefined : n.id })}
        />
        {n.id === open && !n.text && <NoteCard note={n} />}
      </div>
    ));
}
function NoteCard({ note }: { note: Note }) {
  const [text, write] = useState("");
  return (
    <form
      className="card note"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) pinned({ ...note, text: text.trim() });
        else unpin(note.id);
      }}
    >
      <textarea
        autoFocus
        rows={2}
        aria-label="Note"
        placeholder="What should change here?"
        value={text}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.form!.requestSubmit();
          }
          if (e.key === "Escape") unpin(note.id);
        }}
      />
      <button className="send" aria-label="Leave the note">
        <Icon name="up" size={14} />
      </button>
    </form>
  );
}
