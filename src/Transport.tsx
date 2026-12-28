// What plays the film: the clock, the keys, and how it is shown. They stand on top of the timeline, or under the picture where the timeline is out of sight.
import { useEffect, useRef, useState } from "react";
import { hop, play } from "./acts.ts";
import { Icon } from "./icons.tsx";
import { ear } from "./sound.ts";
import { claudes, set, time, use } from "./store.ts";
import { timecode, total } from "./time.ts";
import { glide } from "./Viewer.tsx";

/** How loud it is, left and right, as two thin bars. It runs while playing, or while a sound is heard; then the bars fall to zero and it stops. */
function Meter() {
  const out = useRef<HTMLSpanElement>(null),
    playing = use((s) => s.playing),
    [heard, hear] = useState(0),
    last = useRef([0, 0]);
  useEffect(() => ear.onHear(() => hear((n) => n + 1)), []);
  useEffect(() => {
    if (!playing && !heard) return;
    let id = 0;
    const go = () => {
      const now = ear.loud();
      last.current = last.current.map((v, i) => {
        const x = Math.max(now[i]!, v * 0.9);
        return !playing && x < 0.001 ? 0 : x;
      });
      [...out.current!.children].forEach((x, i) => {
        (x as HTMLElement).style.transform = `scaleX(${last.current[i]!.toFixed(3)})`;
      });
      if (playing || last.current.some((v) => v > 0)) id = requestAnimationFrame(go);
    };
    go();
    return () => cancelAnimationFrame(id);
  }, [playing, heard]);
  return (
    <span className="meter" ref={out} aria-hidden="true">
      <i />
      <i />
    </span>
  );
}

function Clock() {
  const fps = use((s) => s.project.edit.canvas.fps),
    read = useRef<HTMLOutputElement>(null);
  useEffect(
    () =>
      time.watch((ms) => {
        const [zeros, rest] = timecode(ms, fps),
          [a, b] = read.current!.children;
        a!.textContent = zeros;
        b!.textContent = rest;
      }),
    [fps],
  );
  return (
    <output className="clock" ref={read} aria-label="Where you are">
      <i />
      <b />
    </output>
  );
}

/** Where you are on the left of the play button, and how long the film is on its right. */
export function Playing() {
  const pace = use((s) => s.pace),
    playing = use((s) => s.playing || s.pace !== 0),
    fps = use((s) => s.project.edit.canvas.fps),
    end = use((s) => total(s.project.edit));
  return (
    <div className="playing">
      <Clock />
      <div className="keys">
        <button className="quiet" aria-label="Previous cut" title="Previous cut  ↑" onClick={() => hop(-1)}>
          <Icon name="start" />
        </button>
        <button className="play" aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause  Space" : "Play  Space"} onClick={play}>
          <Icon name={playing ? "pause" : "play"} size={18} />
        </button>
        <button className="quiet" aria-label="Next cut" title="Next cut  ↓" onClick={() => hop(1)}>
          <Icon name="end" />
        </button>
      </div>
      <p className="end">
        <span>{timecode(end, fps)[1]}</span>
        {pace ? (
          <b className="pace">
            {pace < 0 ? "−" : ""}
            {Math.abs(pace)}×
          </b>
        ) : (
          <Meter />
        )}
      </p>
    </div>
  );
}

export function Showing() {
  const loop = use((s) => s.loop),
    full = use((s) => s.full),
    before = use((s) => s.before),
    waiting = use((s) => claudes(s).length > 0);
  return (
    <div className="more">
      {waiting && (
        <button
          className="quiet"
          aria-label="See it before Claude"
          title="See it before Claude  \"
          aria-pressed={before}
          onClick={() => set({ before: !before })}
        >
          <Icon name="compare" />
        </button>
      )}
      <button
        className="quiet loop"
        aria-label="Loop"
        title="Play it round and round"
        aria-pressed={loop}
        onClick={() => set({ loop: !loop })}
      >
        <Icon name="loop" />
      </button>
      <button
        className="quiet"
        aria-label="Fill the window"
        title="Fill the window  F"
        aria-pressed={full}
        onClick={() => glide({ full: !full })}
      >
        <Icon name="full" />
      </button>
    </div>
  );
}
