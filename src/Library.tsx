import { useMemo, useRef, useState } from "react";
import { canvasFor, type Command } from "../core/index.ts";
import { Icon } from "./icons.tsx";
import { bringIn } from "./live.ts";
import { called } from "./called.ts";
import { Claude } from "./Claude.tsx";
import { idFor, read } from "./read.ts";
import { clear, keepFile } from "./shelf.ts";
import { Moves } from "./Moves.tsx";
import { Titles } from "./Titles.tsx";
import { ear } from "./sound.ts";
import { bring, change, clipAt, cut, get, opened, say, set, time, use, type Footage, type Note } from "./store.ts";
import { Shape } from "./Timeline.tsx";
import { short } from "./time.ts";

/** An empty film takes the shape of the first footage put in it. */
const shaped = (id: string): Command[] => {
  const { canvas, sources } = get().project.edit,
    { w, h } = sources[id] ?? {};
  return w && h ? [{ do: "set", at: "canvas", values: canvasFor(w, h, canvas.fps) } as Command] : [];
};

/** Puts a source on the timeline at the cut nearest to `ms`. */
export function insert(id: string, ms = time.get()) {
  const s = get(),
    edit = s.project.edit,
    on = clipAt(edit, ms),
    long = Math.min(3000, edit.sources[id]?.ms ?? 3000),
    from = Math.max(0, Math.round(((edit.sources[id]?.ms ?? 3000) - long) / 2));
  // The first shot of all has nothing to go next to.
  if (!edit.clips.length) {
    if (
      change(`Put in ${s.footage[id]?.name ?? id}`, [
        ...shaped(id),
        { do: "add", list: "clips", item: { id: `${id}-1`, source: id, in: from, out: from + long } } as Command,
      ])
    ) {
      time.set(0);
      set({ sel: `clips/${id}-1` });
    }
    return;
  }
  const at = on ? (ms - on.start < on.end - ms ? on.start : on.end) : 0;
  if (cut(`Put in ${s.footage[id]?.name ?? id}`, [{ do: "insert", at, source: id, in: from, out: from + long }])) {
    time.set(at);
    const c = clipAt(get().project.edit, at + 1);
    if (c) set({ sel: `clips/${c.clip.id}` });
  }
}

/** A first version to cut from: a few seconds of everything, one after the other. One video alone goes in whole. */
export function start() {
  const s = get(),
    film = Object.keys(s.project.edit.sources).filter((id) => s.project.edit.sources[id]!.kind !== "audio");
  if (film[0])
    change("Put in every shot", [
      ...shaped(film[0]),
      ...film.map((id) => {
        const all = s.project.edit.sources[id]!.ms ?? 3000,
          long = film.length > 1 ? Math.min(3000, all) : all,
          from = Math.max(0, Math.round((all - long) / 2));
        return { do: "add", list: "clips", item: { id: `${id}-1`, source: id, in: from, out: from + long } } as Command;
      }),
    ]);
}
/** Puts a sound from the pack so that it lands at `ms`. */
export function place(sound: string, ms = Math.round(time.get())) {
  const had = get().project.edit.sounds ?? [];
  let n = 1;
  while (had.some((s) => s.id === `${sound}-at-${n}`)) n++;
  if (change("Put in a sound", [{ do: "add", list: "sounds", item: { id: `${sound}-at-${n}`, sound, at: ms } } as Command]))
    set({ sel: `sounds/${sound}-at-${n}` });
}
/** Lays a song under the whole video. */
const score = (id: string) => {
  if (get().project.edit.music?.source !== id)
    change("Put a song under it", [{ do: "set", at: "music", values: { source: id } } as Command]);
};
export { called };

export function Library() {
  const bin = use((s) => s.bin),
    sources = use((s) => s.project.edit.sources),
    footage = use((s) => s.footage),
    clips = use((s) => s.project.edit.clips),
    broll = use((s) => s.project.edit.over);
  const pack = use((s) => s.pack),
    [find, look] = useState(""),
    file = useRef<HTMLInputElement>(null);
  /** The numbers of the shots each file is in, the same ones the timeline shows. */
  const used = useMemo(() => {
    const m = new Map<string, string>();
    clips.forEach((c, i) => m.set(c.source, m.has(c.source) ? `${m.get(c.source)}, ${i + 1}` : String(i + 1)));
    broll?.forEach((b) => {
      if (!m.has(b.source)) m.set(b.source, "");
    });
    return m;
  }, [clips, broll]);
  const rows = Object.keys(sources).filter(
    (id) =>
      (sources[id]!.kind === "audio") === (bin === "sounds") && (footage[id]?.name ?? id).toLowerCase().includes(find.trim().toLowerCase()),
  );
  if (bin === "claude")
    return (
      <aside className="library" aria-label="Claude">
        <Claude />
      </aside>
    );
  return (
    <aside
      className="library"
      aria-label="Footage and sounds"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          void take(e.dataTransfer.files);
        }
      }}
    >
      <div className="tabs">
        <h2>{bin === "moves" ? "Transitions" : bin === "titles" ? "Titles" : bin === "sounds" ? "Sounds" : "Footage"}</h2>
      </div>
      <label className="find">
        <Icon name="search" size={14} />
        <input placeholder="Search" value={find} onChange={(e) => look(e.target.value)} />
        {(bin === "footage" || bin === "sounds") && (
          <button
            className="quiet small"
            aria-label="Add files"
            title="Add files"
            onClick={(e) => {
              e.preventDefault();
              file.current!.click();
            }}
          >
            <Icon name="plus" size={14} />
          </button>
        )}
      </label>
      <input
        ref={file}
        type="file"
        accept="video/*,audio/*,image/*"
        multiple
        hidden
        onChange={(e) => e.target.files && void take(e.target.files)}
      />
      {bin === "moves" ? (
        <Moves find={find} />
      ) : bin === "titles" ? (
        <Titles find={find} />
      ) : bin === "footage" ? (
        <ul className="bin">
          {rows.map((id) => (
            <Thumb key={id} id={id} about={footage[id]!} ms={sources[id]!.ms ?? 0} used={used.get(id)} />
          ))}
        </ul>
      ) : (
        <ul className="songs">
          {rows.map((id) => (
            <li key={id}>
              <Icon name="music" />
              <button title="Double-click to play it under the whole video" onDoubleClick={() => score(id)}>
                <span>{footage[id]?.name}</span>
              </button>
              <button
                className="add"
                aria-label={`Play ${footage[id]?.name} under the film`}
                title="Play it under the whole film"
                onClick={() => score(id)}
              >
                <Icon name="plus" size={14} />
              </button>
            </li>
          ))}
          {Object.keys(pack)
            .filter((id) => `${called(id)} ${pack[id]!.use}`.toLowerCase().includes(find.trim().toLowerCase()))
            .map((id) => (
              <li
                key={id}
                draggable
                title={`${pack[id]!.use}. Double-click to put it at the playhead`}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/sound", id);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onDoubleClick={() => place(id)}
              >
                <button aria-label={`Hear ${called(id)}`} onClick={() => void ear.hear(pack[id]!.url)}>
                  <span>{called(id)}</span>
                  <Shape of={id} />
                </button>
                <button className="add" aria-label={`Put in ${called(id)}`} title="Put it at the playhead" onClick={() => place(id)}>
                  <Icon name="plus" size={14} />
                </button>
              </li>
            ))}
        </ul>
      )}
    </aside>
  );
}

/** Move across a thumbnail and it plays under the hand. */
function Thumb({ id, about, ms, used }: { id: string; about: Footage; ms: number; used: string | undefined }) {
  const [at, over] = useState<number>(),
    n = about.stripCount ?? 1,
    last = Math.max(1, Math.floor((ms / 1000) * (about.stripFps ?? 1)) - 1),
    cell = Math.round((at ?? 0.4) * last);
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/source", id);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onDoubleClick={() => insert(id)}
    >
      <button
        className="thumb"
        aria-label={`${about.name}, ${short(ms)}`}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            insert(id);
          }
        }}
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          over(Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)));
        }}
        onPointerLeave={() => over(undefined)}
      >
        <i
          style={
            about.still
              ? { backgroundImage: `url("${about.url}")`, backgroundSize: "cover", backgroundPosition: "center" }
              : {
                  backgroundImage: about.strip && `url("${about.strip}")`,
                  backgroundSize: `${n * 100}% 100%`,
                  backgroundPosition: `${(cell / Math.max(1, n - 1)) * 100}% 0`,
                }
          }
        />
        <em>{about.still ? "Photo" : short(ms)}</em>
        {at !== undefined && !about.still && <b className="at" style={{ left: `${at * 100}%` }} />}
      </button>
      <button className="add" aria-label={`Put in ${about.name}`} title="Put it at the playhead" onClick={() => insert(id)}>
        <Icon name="plus" size={14} />
      </button>
      <p title={used ? `${about.name}, in shot ${used}` : about.name}>
        <span>{about.name}</span>
      </p>
    </li>
  );
}

/** Files from the computer. In the browser they stay on it: they are read in place. */
export async function take(files: Iterable<File>) {
  const list = [...files],
    fresh = !get().room && !get().project.edit.clips.length;
  let done = 0;
  for (const [i, f] of list.entries()) {
    try {
      if (get().room) {
        await bringIn(f);
        continue;
      }
      set({ reading: { name: f.name, at: i + 1, of: list.length } });
      const { source, about } = await read(f),
        id = idFor(f.name, (id) => id in get().project.edit.sources);
      bring(id, source, about);
      done++;
      // The first song is meant for the film. Any later one waits among the sounds.
      if (source.kind === "audio" && !get().project.edit.music?.source) score(id);
      await keepFile(id, f);
    } catch (e) {
      say(`${f.name}: ${(e as Error).message}`);
    }
  }
  if (get().room) return;
  set({ reading: undefined });
  if (!done) return;
  // The first files of all become a film at once, so there is something to play and cut.
  if (fresh && !get().project.edit.clips.length) {
    start();
    if (get().project.edit.clips.length) time.set(0);
  }
  if (done === list.length) say(list.length > 1 ? `All ${list.length} files are in` : `${list[0]!.name} is in`);
}

/** Opens the sample film that comes with the editor. */
export async function sample() {
  try {
    const {
      name,
      edit,
      footage,
      notes = [],
    } = (await (await fetch("./sample/film.json")).json()) as {
      name: string;
      edit: unknown;
      footage: Record<string, Footage>;
      notes?: Note[];
    };
    set({ name, project: opened(edit), footage, notes, kept: [], sel: undefined });
    time.set(0);
  } catch {
    say("The sample didn't load");
  }
}

/** Starts again with nothing. */
export async function renew(empty: unknown) {
  await clear();
  set({
    name: "Untitled",
    project: opened(empty),
    footage: {},
    notes: [],
    kept: [],
    sel: undefined,
    also: [],
    open: undefined,
    note: undefined,
  });
  time.set(0);
}
