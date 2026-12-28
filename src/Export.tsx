// Making the video file, and taking the edit out as text.
import { useEffect, useRef } from "react";
import { film } from "./film.ts";
import { Icon, type IconName } from "./icons.tsx";
import { EMPTY } from "./empty.ts";
import { renew } from "./Library.tsx";
import { get, say, set, use } from "./store.ts";
import { short, total } from "./time.ts";
import { scope } from "./Viewer.tsx";

function save(file: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
const named = () =>
  get()
    .name.toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "film";
const text = (what: unknown) => new Blob([JSON.stringify(what, null, 2)], { type: "application/json" });

async function make() {
  try {
    const file = await film(scope.player!);
    if (!file) return say("Stopped. Nothing was saved");
    save(file, `${named()}.mp4`);
    say("The video is in your downloads");
  } catch (e) {
    say((e as Error).message);
  }
}

export function Export() {
  const open = use((s) => s.panel === "export"),
    far = use((s) => s.recording);
  if (far !== undefined) return <Progress far={far} />;
  return open ? <Card /> : null;
}

function Card() {
  const end = use((s) => total(s.project.edit)),
    { w, h, fps } = use((s) => s.project.edit.canvas),
    name = use((s) => s.name),
    room = use((s) => s.room),
    notes = use((s) => s.notes.some((n) => n.text)),
    any = use((s) => Object.keys(s.project.edit.sources).length > 0);
  const close = () => set({ panel: undefined });
  return (
    <div className="card export" role="dialog" aria-label="Export">
      {end > 0 && (
        <>
          <Poster ratio={w / h} />
          <h2>{name}</h2>
          <p>
            {w} × {h}, {fps} fps, {short(end)}
          </p>
          <button className="main" onClick={() => void make()}>
            Save the video
          </button>
        </>
      )}
      <Line
        icon="layer"
        name="Edit file"
        says="Every cut, as text"
        go={() => {
          save(text(get().project.edit), "edit.json");
          close();
        }}
      />
      {notes && !room && (
        <Line
          icon="comment"
          name="Notes"
          says="What should change"
          go={() => {
            save(text({ notes: get().notes }), "notes.json");
            close();
          }}
        />
      )}
      {any && !room && (
        <Line
          icon="reset"
          name="New project"
          says="Clears this one"
          go={() => {
            if (confirm("Start a new project? This one is cleared from the browser. Export it first if you want to keep it.")) {
              close();
              void renew(EMPTY);
            }
          }}
        />
      )}
    </div>
  );
}
/** The picture as it is now, small. */
function Poster({ ratio }: { ratio: number }) {
  const out = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = (film: HTMLCanvasElement) => {
      const c = out.current,
        g = c?.getContext("2d");
      if (!c || !g || !film.width) return;
      const wide = Math.min(c.width, c.height * ratio),
        tall = wide / ratio;
      for (const layer of film.parentElement!.querySelectorAll<HTMLCanvasElement>(":scope > canvas"))
        g.drawImage(layer, (c.width - wide) / 2, (c.height - tall) / 2, wide, tall);
    };
    scope.seen.add(draw);
    return () => {
      scope.seen.delete(draw);
    };
  }, [ratio]);
  return <canvas className="poster" ref={out} width={592} height={333} aria-hidden="true" />;
}
const Line = ({ icon, name, says, go }: { icon: IconName; name: string; says: string; go: () => void }) => (
  <button className="line" onClick={go}>
    <i>
      <Icon name={icon} size={18} />
    </i>
    <b>{name}</b>
    <span>{says}</span>
  </button>
);

/** The same line twice: black on white where the film is made, and white on black where it isn't yet. */
function Progress({ far }: { far: number }) {
  const line = (live: boolean) => (
    <>
      <span>Making the video</span>
      <b>{Math.floor(far * 100)}%</b>
      {live ? (
        <button className="text" onClick={() => set({ playing: false, recording: undefined })}>
          Stop
        </button>
      ) : (
        <span className="text">Stop</span>
      )}
    </>
  );
  return (
    <div className="reel" role="status" style={{ "--far": far } as React.CSSProperties}>
      <div>{line(true)}</div>
      <div className="made" aria-hidden="true">
        {line(false)}
      </div>
    </div>
  );
}
