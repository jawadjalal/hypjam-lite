import { useEffect, useLayoutEffect, useState } from "react";
import { Export } from "./Export.tsx";
import { Icon, Spark, type IconName } from "./icons.tsx";
import { Mark } from "./mark.tsx";
import { Side } from "./Side.tsx";
import { pointAt } from "./live.ts";
import {
  copy,
  copyLook,
  duplicate,
  halt,
  hop,
  nudge,
  paste,
  pasteLook,
  pickAll,
  play,
  remove,
  shuttle,
  slideFrames,
  slideShot,
  snip,
  split,
  trimTo,
  unfold,
} from "./acts.ts";
import { Library, take } from "./Library.tsx";
import { Start } from "./Start.tsx";
import { Tips } from "./Tip.tsx";
import { closer, Timeline } from "./Timeline.tsx";
import { entitle } from "./Titles.tsx";
import { Keys } from "./Keys.tsx";
import { Menu } from "./Menu.tsx";
import { glide, Viewer } from "./Viewer.tsx";
import { back, claudes, clipAt, followPlayhead, forward, get, picked, set, time, use, type Shown, type Tool } from "./store.ts";
import { roomy, useSize } from "./size.ts";
import { total } from "./time.ts";

const TOOLS: Record<string, Tool> = { v: "select", b: "blade", y: "slip", c: "comment" };

function keys(e: KeyboardEvent) {
  if ((e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
  if ((e.key === "Enter" || e.key === " ") && (e.target as HTMLElement).closest("button:focus-visible:not(.thumb)")) return;
  if (get().menu) set({ menu: undefined });
  const s = get(),
    k = e.key.toLowerCase(),
    frame = 1000 / s.project.edit.canvas.fps,
    cmd = e.metaKey || e.ctrlKey;
  const slide = e.altKey || e.isComposing ? 0 : slideFrames(k, e.shiftKey);
  const does: (() => void) | undefined =
    cmd && k === "z"
      ? e.shiftKey
        ? forward
        : back
      : cmd && k === "b"
        ? split
        : // With ⌥ a Mac types another letter, so these go by the key itself.
          cmd && e.altKey && e.code === "KeyC"
          ? copyLook
          : cmd && e.altKey && e.code === "KeyV"
            ? pasteLook
            : cmd && k === "c"
              ? () => copy()
              : cmd && k === "x"
                ? snip
                : cmd && k === "v"
                  ? () => paste()
                  : cmd && k === "d"
                    ? duplicate
                    : cmd && k === "a"
                      ? pickAll
                      : cmd
                        ? undefined
                        : k === "?"
                          ? () => set({ keys: !s.keys })
                          : k === " "
                            ? play
                            : k === "j"
                              ? () => {
                                  if (!e.repeat) shuttle(-1);
                                }
                              : k === "k"
                                ? halt
                                : k === "l"
                                  ? () => {
                                      if (!e.repeat) shuttle(1);
                                    }
                                  : k === "q"
                                    ? () => trimTo("in")
                                    : k === "w"
                                      ? () => trimTo("out")
                                      : slide
                                        ? () => slideShot(slide)
                                        : e.altKey && (k === "arrowleft" || k === "arrowright")
                                          ? () => nudge((k === "arrowleft" ? -1 : 1) * (e.shiftKey ? 10 : 1))
                                          : k === "arrowleft" || k === "arrowright"
                                            ? () => {
                                                halt();
                                                time.set(time.get() + (k === "arrowleft" ? -1 : 1) * (e.shiftKey ? 10 : 1) * frame);
                                              }
                                            : k === "arrowup"
                                              ? () => hop(-1)
                                              : k === "arrowdown"
                                                ? () => hop(1)
                                                : k === "home"
                                                  ? () => time.set(0)
                                                  : k === "end"
                                                    ? () => time.set(total(s.project.edit))
                                                    : k === "t"
                                                      ? () => entitle()
                                                      : k === "s"
                                                        ? split
                                                        : k === "backspace" || k === "delete"
                                                          ? remove
                                                          : k === "enter"
                                                            ? unfold
                                                            : k === "escape"
                                                              ? () =>
                                                                  set(
                                                                    s.keys
                                                                      ? { keys: false }
                                                                      : s.note
                                                                        ? { note: undefined }
                                                                        : s.panel
                                                                          ? { panel: undefined }
                                                                          : s.full
                                                                            ? { full: false }
                                                                            : s.open
                                                                              ? { open: undefined }
                                                                              : { sel: undefined, tool: "select" },
                                                                  )
                                                              : k === "=" || k === "+"
                                                                ? () => closer(0.5)
                                                                : k === "-" || k === "_"
                                                                  ? () => closer(-0.5)
                                                                  : k === "f"
                                                                    ? () => glide({ full: !s.full })
                                                                    : k === "n"
                                                                      ? () => set({ snap: !s.snap })
                                                                      : k === "z" && e.shiftKey
                                                                        ? () => set({ zoom: 0 })
                                                                        : k === "\\"
                                                                          ? () => {
                                                                              if (!e.repeat) set({ before: true });
                                                                            }
                                                                          : TOOLS[k]
                                                                            ? () => set({ tool: TOOLS[k]! })
                                                                            : undefined;
  if (does) {
    e.preventDefault();
    does();
  }
}

/** Tells the project folder what the person is looking at, so "make this one slower" means something. */
function Pointing() {
  const live = use((s) => !!s.room),
    sel = use((s) => s.sel),
    note = use((s) => s.note),
    playing = use((s) => s.playing);
  useEffect(() => {
    if (!live || playing) return;
    let timer = 0;
    const stop = time.watch((ms) => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const s = get(),
          shot = picked(s) ?? clipAt(s.project.edit, ms),
          pin = s.notes.find((n) => n.id === note && n.text);
        pointAt({
          at_ms: Math.round(ms),
          items: sel ? [sel] : [],
          ...(shot && { shot: { id: `clips/${shot.clip.id}`, from: Math.round(shot.start), to: Math.round(shot.end) } }),
          ...(pin && { note: { id: pin.id, text: pin.text } }),
        });
      }, 250);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [live, sel, note, playing]);
  return null;
}

/** The settings stay with the shot that is on the screen. When the playhead comes to rest in another one, that one is picked. */
function Following() {
  const playing = use((s) => s.playing);
  useEffect(() => {
    if (playing) return;
    let timer = 0;
    const stop = time.watch(() => {
      clearTimeout(timer);
      timer = window.setTimeout(followPlayhead, 90);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [playing]);
  return null;
}

/** Whether there is nothing here yet, no film and nothing to make one from. */
const useNone = () => use((s) => !s.project.edit.clips.length && !Object.keys(s.project.edit.sources).length);

/** Files can be let go anywhere in the window. */
function useDrop() {
  const [over, hover] = useState(false);
  useEffect(() => {
    let gone = 0;
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files"),
      move = (e: DragEvent) => {
        if (!files(e)) return;
        e.preventDefault();
        clearTimeout(gone);
        gone = window.setTimeout(() => hover(false), 700); // It keeps coming while files are held, as seldom as twice a second in some browsers, and stops when they leave.
        hover(true);
      },
      drop = (e: DragEvent) => {
        hover(false);
        if (e.defaultPrevented || !e.dataTransfer?.files.length) return;
        e.preventDefault();
        void take(e.dataTransfer.files);
      };
    addEventListener("dragover", move);
    addEventListener("drop", drop);
    return () => {
      clearTimeout(gone);
      removeEventListener("dragover", move);
      removeEventListener("drop", drop);
    };
  }, []);
  return over;
}

export function App() {
  const theme = use((s) => s.theme),
    library = use((s) => s.library),
    bin = use((s) => s.bin),
    full = use((s) => s.full),
    side = use((s) => s.side),
    size = useSize(),
    reading = use((s) => !!s.reading),
    flash = use((s) =>
      s.reading ? `Reading ${s.reading.name}${s.reading.of > 1 ? `, ${s.reading.at} of ${s.reading.of}` : ""}` : s.flash,
    ),
    none = useNone(),
    over = useDrop();
  useEffect(() => {
    // A button that was clicked hands the keys back, so space plays again. One reached with Tab keeps them.
    const release = (e: MouseEvent) => {
      if (e.detail) (document.activeElement as HTMLElement | null)?.closest("button")?.blur();
    };
    addEventListener("click", release);
    const up = (e: KeyboardEvent) => {
      if (e.key === "\\") set({ before: false });
    };
    addEventListener("keydown", keys);
    addEventListener("keyup", up);
    return () => {
      removeEventListener("click", release);
      removeEventListener("keydown", keys);
      removeEventListener("keyup", up);
    };
  }, []);
  // A narrow window has room for one panel, and starts with none open.
  useLayoutEffect(() => set(roomy(size) ? { library: true, side: false } : { library: false, side: false }), [size]);
  return (
    <div
      className="editor"
      data-size={size}
      data-side={side}
      data-theme={theme}
      data-library={library}
      data-bin={bin}
      data-full={full}
      data-none={none}
    >
      <TitleBar />
      <Pointing />
      <Following />
      {none ? (
        <Start />
      ) : (
        <>
          <main className="top">
            {!full && <Rail />}
            {library && !full && <Library />}
            <Viewer />
            {!full && (roomy(size) || side) && <Side />}
          </main>
          {!full && <Timeline />}
        </>
      )}
      <Export />
      {over && (
        <div className="drop">
          <b>Let go to add it</b>
        </div>
      )}
      <Tips />
      <Menu />
      <Keys />
      <div className="flash" role="status" data-on={!!flash && !(none && reading)}>
        {flash}
      </div>
    </div>
  );
}

const BINS: [Shown["bin"], IconName | undefined, string, string][] = [
  ["footage", "film", "Footage", "Footage"],
  ["titles", "type", "Titles  T", "Titles"],
  ["sounds", "sound", "Sounds", "Sounds"],
  ["moves", "join", "Transitions", "Transitions"],
  ["claude", undefined, "Claude", "Claude"],
];
/** What the panel on the left holds. Pressing the open one folds it away. In a narrow window one panel is open at a time, and the settings are one of them. */
function Rail() {
  const bin = use((s) => s.bin),
    library = use((s) => s.library),
    side = use((s) => s.side),
    size = useSize(),
    waiting = use((s) => claudes(s).length),
    busy = use((s) => !!s.busy);
  const go = (id: Shown["bin"]) => glide({ library: !(library && bin === id), bin: id, side: false });
  return (
    <nav className="rail-left" aria-label="Panels">
      {size === "phone" && (
        <button aria-label="Timeline" aria-pressed={!library && !side} onClick={() => glide({ library: false, side: false })}>
          <Icon name="timeline" size={20} />
          <span>Timeline</span>
        </button>
      )}
      {BINS.map(([id, icon, title, short]) => (
        <button
          key={id}
          title={title}
          aria-label={title.split("  ")[0]}
          aria-pressed={library && bin === id}
          data-busy={id === "claude" && busy}
          onClick={() => go(id)}
        >
          {icon ? <Icon name={icon} size={20} /> : <Spark size={18} />}
          <span>{short}</span>
          {id === "claude" && waiting > 0 && <b aria-label={`${waiting} to check`} />}
        </button>
      ))}
      {!roomy(size) && (
        <button
          className="last"
          title="Settings"
          aria-label="Settings"
          aria-pressed={side}
          onClick={() => glide({ side: !side, library: false })}
        >
          <Icon name="settings" size={20} />
          <span>Adjust</span>
        </button>
      )}
    </nav>
  );
}

function TitleBar() {
  const theme = use((s) => s.theme),
    panel = use((s) => s.panel),
    none = useNone();
  return (
    <header className="bar">
      <div className="bar-side">
        <Mark size={16} />
        <Name />
      </div>
      <div className="bar-side end">
        {!none && (
          <>
            <button className="quiet" title="Undo  ⌘Z" aria-label="Undo" onClick={back}>
              <Icon name="undo" />
            </button>
            <button className="quiet" title="Redo  ⇧⌘Z" aria-label="Redo" onClick={forward}>
              <Icon name="redo" />
            </button>
            <i className="gap" />
          </>
        )}
        <button className="quiet" aria-label="Keys" title="Every key  ?" onClick={() => set({ keys: true })}>
          <Icon name="keys" />
        </button>
        <button
          className="quiet"
          aria-label={theme === "dark" ? "Light" : "Dark"}
          title={theme === "dark" ? "Turn the lights on" : "Turn the lights off"}
          onClick={() => glide({ theme: theme === "dark" ? "light" : "dark" })}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} />
        </button>
        {!none && (
          <button
            className="main"
            aria-expanded={panel === "export"}
            onClick={() => set({ panel: panel === "export" ? undefined : "export" })}
          >
            Export
          </button>
        )}
      </div>
    </header>
  );
}

/** The name of the film. Click it to change it, unless the project is a folder: then it is the folder's. */
function Name() {
  const name = use((s) => s.name),
    room = use((s) => !!s.room);
  if (room) return <h1>{name}</h1>;
  return (
    <h1>
      <input
        aria-label="Name of the film"
        size={Math.max(4, name.length)}
        value={name}
        onChange={(e) => set({ name: e.target.value })}
        onBlur={() => !name.trim() && set({ name: "Untitled" })}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </h1>
  );
}
