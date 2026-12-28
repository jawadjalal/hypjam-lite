// What can be done to several things at once, and the settings of the song.
import type { Command, Edit } from "../core/index.ts";
import { copyLook, duplicate, pasteLook, remove, speed } from "./acts.ts";
import { Part, SlideRow, Switch } from "./Inspector.tsx";
import { change, set, use } from "./store.ts";
import { short, spans } from "./time.ts";

export function Many({ edit, items }: { edit: Edit; items: string[] }) {
  const shots = spans(edit).filter((s) => items.includes(`clips/${s.clip.id}`)),
    sounds = (edit.sounds ?? []).filter((x) => items.includes(`sounds/${x.id}`)),
    rates = new Set(shots.map((s) => s.clip.speed ?? 1));
  const ms = shots.reduce((a, s) => a + s.ms, 0),
    loud = sounds.length ? Math.max(...sounds.map((x) => x.gain_db ?? 0)) : 0;
  return (
    <>
      <header className="who">
        <h2>
          <span>{items.length} picked</span>
        </h2>
        {shots.length > 0 && (
          <p>
            {shots.length} {shots.length === 1 ? "shot" : "shots"}
            <span>{short(ms)}</span>
          </p>
        )}
      </header>
      {shots.length > 0 && (
        <Part name="Speed">
          <div className="seg" role="radiogroup" aria-label="Speed">
            {[0.5, 1, 2, 4].map((v) => (
              <button key={v} role="radio" aria-checked={rates.size === 1 && rates.has(v)} onClick={() => speed(v)}>
                {v === 0.5 ? "½" : v}×
              </button>
            ))}
          </div>
        </Part>
      )}
      {sounds.length > 0 && (
        <Part name="Level">
          <SlideRow
            label="Loudest"
            value={loud}
            min={-40}
            max={12}
            rest={0}
            step={0.5}
            show={(v) => `${v > 0 ? "+" : ""}${v} dB`}
            why={`Changed the volume of ${sounds.length} sounds`}
            onDrag={(v) =>
              sounds.map(
                (x) =>
                  ({
                    do: "set",
                    at: `sounds/${x.id}`,
                    values: { gain_db: Math.max(-60, Math.min(12, (x.gain_db ?? 0) + v - loud)) },
                  }) as Command,
              )
            }
          />
        </Part>
      )}
      <div className="do-all">
        {shots.length > 1 && (
          <button
            className="pill"
            onClick={() => {
              copyLook();
              pasteLook();
            }}
          >
            Match the first look
          </button>
        )}
        <button className="pill" onClick={duplicate}>
          Duplicate
        </button>
        <button className="pill" onClick={remove}>
          Delete
        </button>
      </div>
    </>
  );
}

export function Song({ edit }: { edit: Edit }) {
  const m = edit.music!,
    about = use((s) => s.footage[m.source ?? ""]),
    long = edit.sources[m.source ?? ""]?.ms ?? 60000,
    put = (values: object) => [{ do: "set", at: "music", values } as unknown as Command],
    db = (v: number) => `${v > 0 ? "+" : ""}${v} dB`;
  return (
    <>
      <header className="who">
        <h2>
          <span>{about?.name ?? "Music"}</span>
        </h2>
        <p>
          {short(long)}
          {about?.beats && <span>{about.beats.length} beats</span>}
        </p>
      </header>
      <Part name="Level" bare>
        <SlideRow
          label="Volume"
          value={m.gain_db ?? 0}
          min={-40}
          max={12}
          rest={0}
          step={0.5}
          show={db}
          why="Changed the music's volume"
          onDrag={(v) => put({ gain_db: v })}
        />
        <SlideRow
          label="Under a voice"
          value={m.duck_db ?? -9}
          min={-40}
          max={0}
          rest={-9}
          step={0.5}
          show={db}
          why="Changed how far the music drops under a voice"
          onDrag={(v) => put({ duck_db: v })}
        />
        <SlideRow
          label="Starts at"
          value={m.in ?? 0}
          min={0}
          max={Math.max(1000, long - 1000)}
          rest={0}
          step={10}
          show={(v) => short(v)}
          why="Moved the song under the film"
          onDrag={(v) => put({ in: Math.round(v) })}
        />
        <Switch
          label="In the film"
          on={!m.off}
          flip={() => {
            change(m.off ? "Put the music back" : "Took the music out", put({ off: !m.off }));
            set({ sel: "music" });
          }}
        />
      </Part>
    </>
  );
}
