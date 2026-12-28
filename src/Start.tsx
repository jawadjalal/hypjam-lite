// Before there is a film: one place to drop it, and one that is ready to open.
import { useRef, useState } from "react";
import { Icon } from "./icons.tsx";
import { sample, take } from "./Library.tsx";
import { use } from "./store.ts";

/** Shots of the sample film: the file, how many pictures its strip holds, and the one that says most. */
const SHOTS: [file: string, count: number, at: number, name: string][] = [
  ["climb-twilight", 15, 6, "Climbing"],
  ["whole-earth", 15, 7, "Whole Earth"],
  ["liftoff-tight", 17, 6, "Liftoff"],
  ["earthrise", 26, 14, "Earth over the Moon"],
  ["eclipse", 15, 8, "Eclipse"],
];

export function Start() {
  const room = use((s) => !!s.room),
    reading = use((s) => s.reading),
    file = useRef<HTMLInputElement>(null),
    [busy, wait] = useState(false);
  if (reading)
    return (
      <main className="start">
        <section className="hello" role="status">
          <h2>Reading your footage</h2>
          <p>{reading.of > 1 ? `${reading.name}, ${reading.at} of ${reading.of}` : reading.name}</p>
          <i className="reading" />
        </section>
      </main>
    );
  return (
    <main className="start">
      <section className="hello">
        <h2>Drop in your footage</h2>
        <p>{room ? "Or copy it into the project folder." : "Videos, photos and songs. They stay on your computer."}</p>
        <div>
          <button className="main big" onClick={() => file.current!.click()}>
            <Icon name="plus" size={18} />
            Choose files
          </button>
        </div>
        <input
          ref={file}
          type="file"
          accept="video/*,audio/*,image/*"
          multiple
          hidden
          onChange={(e) => e.target.files && void take(e.target.files)}
        />
      </section>
      {!room && (
        <button
          className="reelcard"
          disabled={busy}
          onClick={() => {
            wait(true);
            void sample().finally(() => wait(false));
          }}
        >
          <span className="frames" aria-hidden="true">
            {SHOTS.map(([id, n, at]) => (
              <i
                key={id}
                style={{
                  backgroundImage: `url("./sample/${id}.jpg")`,
                  backgroundSize: `${n * 100}% 100%`,
                  backgroundPosition: `${(at / (n - 1)) * 100}% 0`,
                }}
              />
            ))}
          </span>
          <span className="about">
            <b>{busy ? "Opening it" : "Open the sample film"}</b>
            <span>Around the Moon, 29 seconds, cut from NASA footage</span>
          </span>
        </button>
      )}
    </main>
  );
}
