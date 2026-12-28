// Ready titles: each one drawn live, moving under the hand, and yours to type over once it is in the film.
import { Icon } from "./icons.tsx";
import { useEffect, useRef } from "react";
import type { Command } from "../core/index.ts";
import { boxOf, letter, type Title } from "./letters.ts";
import { change, get, set, time, use } from "./store.ts";
import { Captions } from "./Speech.tsx";
import { total } from "./time.ts";

type Look = Record<string, unknown>;
/** Sizes are for a picture whose short side is 1080. The big ones shrink to stay on one line, however much is typed. */
const READY: { id: string; name: string; use: string; ms: number; params: Look; keys?: Look }[] = [
  {
    id: "slam",
    name: "Slam",
    use: "one word, hard, on the drop",
    ms: 1600,
    params: {
      fit: true,
      text: "NOW",
      font: "Anton",
      weight: 400,
      size: 430,
      spacing: -0.01,
      by: "letter",
      enter: "slam",
      exit: { away: { opacity: 0, scale: 1.15 }, ms: 160, stagger: 0 },
    },
  },
  {
    id: "headline",
    name: "Headline",
    use: "says it once, wide and heavy",
    ms: 2400,
    params: {
      fit: true,
      text: "THE BIG ONE",
      font: "Archivo",
      stretch: 125,
      weight: 850,
      size: 150,
      spacing: -0.03,
      enter: "mask",
      exit: { away: { y: -1.15 }, ms: 420, stagger: 30, mask: true, ease: "out" },
    },
  },
  {
    id: "quiet",
    name: "Quiet",
    use: "a calm line, for launches and stories",
    ms: 2800,
    params: {
      text: "It starts small.",
      font: "Inter",
      weight: 550,
      size: 104,
      spacing: -0.045,
      enter: { away: { scale: 1.06, opacity: 0 }, ms: 700, stagger: 60, ease: "soft" },
      exit: { away: { opacity: 0 }, ms: 400, stagger: 0 },
    },
  },
  {
    id: "caption",
    name: "Meanwhile",
    use: "a caption box, as in a comic",
    ms: 2200,
    params: {
      text: "Meanwhile, at sea",
      font: "Bricolage Grotesque",
      weight: 700,
      size: 58,
      spacing: -0.01,
      fill: "#0A0A0A",
      x: -0.44,
      y: -0.4,
      align: "left",
      by: "all",
      box: { fill: "#FFFFFF", pad: [0.5, 0.34] },
      enter: { away: { x: -1.2, opacity: 0 }, ms: 320, stagger: 0, ease: "out" },
      exit: { away: { opacity: 0 }, ms: 160, stagger: 0 },
    },
  },
  {
    id: "shout",
    name: "Shout",
    use: "a reaction, a joke, a surprise",
    ms: 1500,
    params: {
      fit: true,
      text: "wait, what?",
      font: "Lilita One",
      weight: 400,
      size: 150,
      spacing: -0.01,
      fill: "#0A0A0A",
      by: "all",
      box: { fill: "#FFFFFF", pad: [0.42, 0.26], radius: 0.5 },
      enter: "pop",
      exit: { away: { scale: 0.6, opacity: 0 }, ms: 160, stagger: 0, ease: "out" },
    },
    keys: { rotate: [[0, -5]] },
  },
  {
    id: "typed",
    name: "Typed",
    use: "typed out letter by letter",
    ms: 3000,
    params: {
      text: "> build something",
      font: "JetBrains Mono",
      weight: 600,
      size: 84,
      spacing: -0.02,
      by: "letter",
      enter: "type",
      exit: { away: { opacity: 0 }, ms: 160, stagger: 0 },
    },
  },
  {
    id: "count",
    name: "Counter",
    use: "a number that runs up",
    ms: 2400,
    params: {
      fit: true,
      text: "{count}",
      font: "Archivo",
      stretch: 120,
      weight: 800,
      size: 260,
      spacing: -0.045,
      enter: "fade",
      count: { from: 0, to: 1000000, ms: 1300, ease: "out" },
      exit: { away: { opacity: 0 }, ms: 250, stagger: 0 },
    },
  },
  {
    id: "whip",
    name: "Whip",
    use: "fast, for a cut that rushes",
    ms: 1500,
    params: {
      fit: true,
      text: "KEEP UP",
      font: "Archivo",
      stretch: 125,
      weight: 900,
      italic: true,
      size: 170,
      spacing: -0.05,
      by: "letter",
      enter: { away: { x: 4, opacity: 0 }, ms: 300, stagger: 22, ease: "out" },
      exit: { away: { x: -3, opacity: 0 }, ms: 240, stagger: 20, ease: "out" },
    },
  },
  {
    id: "scrawl",
    name: "Scrawl",
    use: "written by hand",
    ms: 2200,
    params: {
      text: "our first try",
      font: "Caveat Brush",
      weight: 400,
      size: 190,
      spacing: -0.02,
      enter: { away: { rotate: -14, scale: 0.7, opacity: 0 }, ms: 520, stagger: 60, ease: "spring" },
      exit: { away: { opacity: 0 }, ms: 250, stagger: 0 },
    },
    keys: { rotate: [[0, -6]] },
  },
  {
    id: "drop",
    name: "Drop",
    use: "letters fall in one by one",
    ms: 2200,
    params: {
      fit: true,
      text: "one by one",
      font: "Bricolage Grotesque",
      weight: 800,
      size: 190,
      spacing: -0.05,
      by: "letter",
      enter: "drop",
      exit: { away: { y: 0.8, opacity: 0 }, ms: 260, stagger: 20, ease: "out" },
    },
  },
  {
    id: "name",
    name: "Name",
    use: "who is talking",
    ms: 3000,
    params: {
      text: "Your name",
      font: "Geist",
      weight: 700,
      size: 72,
      spacing: -0.035,
      x: -0.44,
      y: 0.39,
      align: "left",
      enter: "mask",
      exit: { away: { opacity: 0 }, ms: 250, stagger: 0 },
    },
  },
  {
    id: "end",
    name: "The end",
    use: "wide and slow, for the last shot",
    ms: 3000,
    params: {
      fit: true,
      text: "THE END",
      font: "Archivo",
      stretch: 120,
      weight: 560,
      size: 92,
      spacing: 0.6,
      by: "letter",
      enter: { away: { opacity: 0 }, ms: 900, stagger: 70, order: "center", ease: "out" },
      exit: { away: { opacity: 0 }, ms: 500, stagger: 0 },
    },
  },
];

/** Puts a ready title in at `ms`, with the words picked so that you can type over them. */
export function entitle(id = "headline", ms = time.get(), typing = true) {
  const r = READY.find((x) => x.id === id)!,
    edit = get().project.edit,
    had = new Set(edit.titles?.map((x) => x.id)),
    k = Math.min(edit.canvas.w, edit.canvas.h) / 1080,
    end = total(edit);
  if (!end) return set({ flash: "Put a shot in first" });
  let n = 1;
  while (had.has(`title-${n}`)) n++;
  const long = Math.min(r.ms, end),
    at = Math.round(Math.max(0, Math.min(ms, end - long))),
    item = {
      id: `title-${n}`,
      at,
      ms: Math.round(long),
      params: { ...r.params, size: Math.round(Number(r.params.size) * k) },
      ...(r.keys && { keys: r.keys }),
    };
  if (!change("Put a title in", [{ do: "add", list: "titles", item } as unknown as Command])) return;
  time.set(at + settled(item));
  set({ sel: `titles/${item.id}`, playing: false, typing: typing ? item.id : undefined });
}
/** When everything has arrived, so that you see what you are typing. */
export const settled = (x: Title) =>
  Math.min(x.ms * 0.7, Math.max(1100, Number((x.params.count as { ms?: number } | undefined)?.ms ?? 0) + 60));

const W = 256,
  H = 144;
function Tile({ look }: { look: (typeof READY)[number] }) {
  const out = useRef<HTMLCanvasElement>(null),
    over = useRef(false);
  useEffect(() => {
    let id = 0,
      began = 0;
    const c = out.current!.getContext("2d")!,
      x: Title = { id: look.id, at: 0, ms: look.ms, params: { ...look.params, x: 0, y: 0, align: "center" }, keys: look.keys };
    const go = (now: number) => {
      began ||= now; // Every one of them fills its tile, however large it is in the film.
      const b = boxOf(x, settled(x), W * 2, H * 2, 1920),
        full = 1920 / Math.min(0.8 / b.w, 0.5 / b.h);
      c.clearRect(0, 0, W * 2, H * 2);
      letter(c, x, over.current ? (now - began) % (look.ms + 300) : settled(x), W * 2, H * 2, full);
      id = over.current ? requestAnimationFrame(go) : 0;
    };
    const start = () => {
        over.current = true;
        began = 0;
        cancelAnimationFrame(id);
        id = requestAnimationFrame(go);
      },
      stop = () => {
        over.current = false;
      },
      box = out.current!.closest("li")!,
      again = () => {
        if (!over.current) requestAnimationFrame(go);
      };
    go(0);
    box.addEventListener("pointerenter", start);
    box.addEventListener("pointerleave", stop);
    document.fonts.addEventListener("loadingdone", again);
    return () => {
      cancelAnimationFrame(id);
      box.removeEventListener("pointerenter", start);
      box.removeEventListener("pointerleave", stop);
      document.fonts.removeEventListener("loadingdone", again);
    };
  }, [look]);
  return <canvas ref={out} width={W * 2} height={H * 2} />;
}

export function Titles({ find }: { find: string }) {
  const q = find.trim().toLowerCase(),
    any = use((s) => s.project.edit.clips.length > 0);
  return (
    <>
      <Captions />
      <ul className="bin moves ready">
        {READY.filter((r) => `${r.name} ${r.use} ${r.params.text as string}`.toLowerCase().includes(q)).map((r) => (
          <li
            key={r.id}
            draggable={any}
            title={`${r.name}, ${r.use}. Double-click to put it at the playhead`}
            onDragStart={(e) => {
              e.dataTransfer.setData("text/title", r.id);
              e.dataTransfer.effectAllowed = "copy";
            }}
            onDoubleClick={() => entitle(r.id)}
          >
            <button
              className="thumb"
              aria-label={`${r.name}. ${r.use}`}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  entitle(r.id);
                }
              }}
            >
              <Tile look={r} />
            </button>
            <button className="add" aria-label={`Put in ${r.name}`} title="Put it at the playhead" onClick={() => entitle(r.id)}>
              <Icon name="plus" size={14} />
            </button>
            <p>
              <span>{r.name}</span>
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
