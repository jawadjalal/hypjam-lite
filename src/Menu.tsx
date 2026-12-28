// The menu under the right button: what can be done to the thing you pressed, each with its key, so the menu teaches the keys.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { copy, copyLook, duplicate, holds, paste, pasteLook, remove, snip, speed, split, trimTo, unfold, layOver } from "./acts.ts";
import { clipAt, get, picked, set, time, use, type Shown } from "./store.ts";
import { entitle } from "./Titles.tsx";

type On = NonNullable<Shown["menu"]>["on"];
const ON: Record<string, On> = { clips: "shot", titles: "words", over: "over", sounds: "sound", transitions: "join", music: "song" };
/** Opens it on whatever lies under the pointer, which is picked first. */
export function menuAt(e: React.MouseEvent, ms?: number) {
  if ((e.target as HTMLElement).closest(".gut, .curves, textarea")) return;
  e.preventDefault();
  e.stopPropagation();
  const at = (e.target as HTMLElement).closest("[data-at]")?.getAttribute("data-at") ?? (ms === undefined ? get().sel : undefined);
  // A press beside the playhead moves it there, or "Split here" would split somewhere else.
  const had = get(),
    held = !!at && had.also.length > 0 && (had.sel === at || had.also.includes(at));
  set({
    ...(!held && { sel: at }),
    panel: undefined,
    playing: false,
    pace: 0,
    menu: { x: e.clientX, y: e.clientY, on: ON[(at ?? "").split("/")[0]!] ?? "none", ms },
  });
  if (ms !== undefined && at?.startsWith("clips/")) time.set(ms);
}

type Row = [name: string, key: string, act: () => void, off?: boolean] | "line" | "speed";
function rowsOf(on: On, ms: number | undefined): Row[] {
  const had = holds(),
    s = get(),
    shot = picked(s) ?? clipAt(s.project.edit, time.get()),
    here = shot && time.get() > shot.start + 1 && time.get() < shot.end - 1;
  const copies: Row[] = [
    ["Cut", "⌘X", snip],
    ["Copy", "⌘C", () => void copy()],
    ["Paste", "⌘V", () => paste(ms), !had.item],
    ["Duplicate", "⌘D", duplicate],
  ];
  if (on === "shot")
    return [
      "speed",
      "line",
      ["Split here", "S", split, !here],
      ["Trim to here", "Q", () => trimTo("in"), !here],
      ["Trim from here", "W", () => trimTo("out"), !here],
      ["Open its curves", "↵", unfold],
      ["Lay it over the others", "", layOver],
      "line",
      ...copies,
      "line",
      ["Copy its look", "⌥⌘C", copyLook],
      ["Paste a look", "⌥⌘V", pasteLook, !had.look],
      "line",
      ["Delete", "⌫", remove],
    ];
  if (on === "none")
    return [
      ["Paste", "⌘V", () => paste(ms), !had.item],
      ["Put a title here", "T", () => entitle("headline", ms)],
      "line",
      ["All keys", "?", () => set({ keys: true })],
    ];
  if (on === "song") return [["Take it out of the film", "⌫", remove]];
  if (on === "join") return [["Delete", "⌫", remove]];
  return [
    ...(on === "words"
      ? [
          [
            "Change the words",
            "",
            () => {
              const id = get().sel!.split("/")[1],
                x = get().project.edit.titles?.find((q) => q.id === id),
                t = time.get();
              if (x && (t < x.at || t >= x.at + x.ms)) time.set(x.at + x.ms / 2);
              set({ typing: id });
            },
          ] as Row,
          "line" as const,
        ]
      : []),
    ...copies,
    "line",
    ["Delete", "⌫", remove],
  ];
}

export function Menu() {
  const m = use((s) => s.menu);
  return m ? <Open key={`${m.x} ${m.y}`} m={m} /> : null;
}
function Open({ m }: { m: NonNullable<Shown["menu"]> }) {
  const box = useRef<HTMLDivElement>(null),
    [rows] = useState(() => rowsOf(m.on, m.ms)),
    [at, move] = useState({ x: m.x, y: m.y, up: false }),
    rate = picked(get())?.clip.speed ?? 1;
  const close = () => set({ menu: undefined }),
    pick = (act: () => void) => () => {
      close();
      act();
    };
  useLayoutEffect(() => {
    const b = box.current!,
      w = b.offsetWidth,
      h = b.offsetHeight,
      up = m.y + h > innerHeight - 10;
    move({ x: Math.min(m.x, innerWidth - w - 12), y: up ? Math.max(8, Math.min(m.y, innerHeight - 10) - h) : m.y, up });
    b.focus({ preventScroll: true });
  }, [m]);
  useEffect(() => {
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    addEventListener("pointerdown", away, true);
    addEventListener("wheel", away, true);
    addEventListener("blur", close);
    addEventListener("resize", close);
    return () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("wheel", away, true);
      removeEventListener("blur", close);
      removeEventListener("resize", close);
    };
  }, []);
  const step = (e: React.KeyboardEvent) => {
    const all = [...box.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")],
      i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") all.at(e.key === "ArrowDown" ? (i + 1) % all.length : i < 0 ? -1 : i - 1)?.focus();
    else if (e.key === "Escape" || e.key === "Tab") close();
    else if (e.key === "Enter" || e.key === " ") {
      e.stopPropagation();
      return;
    } else {
      close();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      className="menu"
      ref={box}
      role="menu"
      tabIndex={-1}
      data-up={at.up}
      style={{ left: at.x, top: at.y }}
      onKeyDown={step}
      onContextMenu={(e) => e.preventDefault()}
    >
      {rows.map((r, i) =>
        r === "line" ? (
          <hr key={i} />
        ) : r === "speed" ? (
          <div key={i} className="rates" role="group" aria-label="Speed">
            {[0.5, 1, 2, 4].map((v) => (
              <button key={v} aria-pressed={rate === v} onClick={pick(() => speed(v))}>
                {v === 0.5 ? "½" : v}×
              </button>
            ))}
          </div>
        ) : (
          <button key={i} role="menuitem" disabled={r[3]} onClick={pick(r[2])}>
            <span>{r[0]}</span>
            {r[1] && (
              <kbd>
                {[...r[1]].map((k) => (
                  <i key={k}>{k}</i>
                ))}
              </kbd>
            )}
          </button>
        ),
      )}
    </div>
  );
}
