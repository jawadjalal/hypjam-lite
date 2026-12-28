// Every key on one sheet. Press one while it is open and its cap goes down, and it does what it says.
import { useEffect, useRef } from "react";
import { Icon } from "./icons.tsx";
import { set, use } from "./store.ts";

/** "/" stands between keys that each do their own part, and a space between keys that are held together. */
const ALL: [string, [string, string][]][] = [
  [
    "Play",
    [
      ["Space", "Play or stop"],
      ["J / K / L", "Back, stop, on"],
      ["← / →", "One frame"],
      ["⇧ ← / →", "Ten frames"],
      ["↑ / ↓", "Last cut, next cut"],
      ["Home / End", "Start, end"],
    ],
  ],
  [
    "Edit",
    [
      ["S", "Split here"],
      ["Q / W", "Trim up to here, or after"],
      ["⌫", "Delete"],
      ["⌥ ← / →", "Nudge a frame"],
      ["[ / ]", "Slide shot (⇧ ten frames)"],
      ["⌘ Z", "Undo"],
      ["⇧ ⌘ Z", "Redo"],
    ],
  ],
  [
    "Pick",
    [
      ["⇧", "and press: all up to it"],
      ["⌘", "and press: that one too"],
      ["⌘ A", "All of its kind"],
      ["⌘ C / X / V", "Copy, cut, paste"],
      ["⌘ D", "Duplicate"],
      ["⌥ ⌘ C / V", "Copy, paste a look"],
    ],
  ],
  [
    "Tools",
    [
      ["V", "Select"],
      ["B", "Blade"],
      ["Y", "Slip"],
      ["C", "Leave a note"],
      ["T", "Title"],
      ["N", "Snap on, off"],
    ],
  ],
  [
    "See",
    [
      ["= / -", "Closer, further"],
      ["⇧ Z", "The whole film"],
      ["F", "Fill the window"],
      ["↵", "A shot's curves"],
    ],
  ],
  [
    "Claude",
    [
      ["\\", "Hold: before Claude"],
      ["Esc", "Close, let go"],
      ["?", "This sheet"],
    ],
  ],
];
const NAMES: Record<string, string> = {
  "{": "[",
  "}": "]",
  " ": "Space",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Backspace: "⌫",
  Delete: "⌫",
  Enter: "↵",
  Escape: "Esc",
  Meta: "⌘",
  Control: "⌘",
  Alt: "⌥",
  Shift: "⇧",
};

export function Keys() {
  return use((s) => s.keys) ? <Sheet /> : null;
}
function Sheet() {
  const box = useRef<HTMLDivElement>(null),
    close = () => set({ keys: false });
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const name =
        NAMES[e.key] ?? (e.altKey && e.code.startsWith("Key") ? e.code.slice(3) : e.key.length === 1 ? e.key.toUpperCase() : e.key);
      box.current?.querySelectorAll<HTMLElement>("kbd").forEach((k) => {
        if (k.textContent === name) k.dataset.down = String(e.type === "keydown");
        else if (e.type === "keyup" && e.key === "Meta") delete k.dataset.down;
      });
    };
    addEventListener("keydown", press, true);
    addEventListener("keyup", press, true);
    return () => {
      removeEventListener("keydown", press, true);
      removeEventListener("keyup", press, true);
    };
  }, []);
  return (
    <div
      className="keysheet"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section ref={box} role="dialog" aria-label="Keys">
        <header>
          <h2>Keys</h2>
          <button className="quiet" aria-label="Close" onClick={close}>
            <Icon name="close" size={16} />
          </button>
        </header>
        <div>
          {ALL.map(([name, rows]) => (
            <article key={name}>
              <h3>{name}</h3>
              {rows.map(([keys, does]) => (
                <p key={keys}>
                  <span>
                    {keys === "/" ? <kbd>/</kbd> : keys.split(" ").map((k, i) => (k === "/" ? <i key={i}>/</i> : <kbd key={i}>{k}</kbd>))}
                  </span>
                  {does}
                </p>
              ))}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
