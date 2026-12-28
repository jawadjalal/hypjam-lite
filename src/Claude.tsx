// The agent's side: how to connect one, what it changed that nobody has said yes to, and the notes it still has to answer.
import { useMemo } from "react";
import type { Edit } from "../core/index.ts";
import { Icon, Spark } from "./icons.tsx";
import { claudes, dragging, get, keep, reject, say, set, time, use } from "./store.ts";
import { short, spans } from "./time.ts";

/** Where in the film the first thing it touched is. */
function whereIs(edit: Edit, touched: string[]): { at: number; sel: string } | undefined {
  for (const sel of touched) {
    const [list, id] = sel.split("/");
    const at =
      list === "clips"
        ? spans(edit).find((s) => s.clip.id === id)?.start
        : list === "titles" || list === "over" || list === "sounds"
          ? (edit[list] as { id: string; at: number }[] | undefined)?.find((x) => x.id === id)?.at
          : undefined;
    if (at !== undefined) return { at, sel };
  }
  return undefined;
}

export function Claude() {
  const project = use((s) => s.project),
    kept = use((s) => s.kept),
    room = use((s) => s.room),
    busy = use((s) => s.busy),
    all = use((s) => s.notes);
  // A drag remakes the project many times a second, and none of that is Claude's.
  const rows = useMemo(() => claudes(get()), [dragging() ? undefined : project, kept]),
    notes = all.filter((n) => n.text);
  const copy = (words: string, then: string) =>
    void navigator.clipboard.writeText(words).then(
      () => say(then),
      () => say("The browser didn't allow copying"),
    );
  return (
    <div className="crew claude">
      <header>
        <h2>Claude</h2>
        {busy && (
          <span className="busy-now">
            <Spark size={13} />
            {busy}
          </span>
        )}
      </header>
      {rows.length > 0 && (
        <section>
          <h3>{rows.length === 1 ? "One change to check" : `${rows.length} changes to check`}</h3>
          <ul className="changes">
            {rows.toReversed().map((r) => {
              const w = whereIs(project.edit, r.touched);
              return (
                <li key={r.change.id}>
                  <button
                    className="what"
                    onClick={() => {
                      if (w) {
                        set({ sel: w.sel, playing: false });
                        time.set(w.at + 1, w.sel);
                      }
                    }}
                  >
                    <span>{r.change.why}</span>
                    {w && <small>{short(w.at)}</small>}
                  </button>
                  <button className="quiet small" title="Undo" aria-label={`Undo: ${r.change.why}`} onClick={() => reject(r.change.id)}>
                    <Icon name="undo" size={14} />
                  </button>
                  <button className="quiet small" title="Keep" aria-label={`Keep: ${r.change.why}`} onClick={() => keep(r.change.id)}>
                    <Icon name="tick" size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
          {rows.length > 1 && (
            <div className="do-all">
              <button className="pill" onClick={() => reject(...rows.toReversed().map((r) => r.change.id))}>
                Undo all
              </button>
              <button className="pill" onClick={() => keep(...rows.map((r) => r.change.id))}>
                Keep all
              </button>
            </div>
          )}
        </section>
      )}
      {notes.length > 0 && (
        <section>
          <h3>Notes</h3>
          <ul className="changes">
            {notes.map((n) => (
              <li key={n.id}>
                <button
                  className="what"
                  onClick={() => {
                    time.set(n.at_ms);
                    set({ note: n.id, playing: false });
                  }}
                >
                  <span>{n.text}</span>
                  <small>{n.done ? "Answered" : short(n.at_ms)}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {room ? (
        <section className="connect">
          <h3>{rows.length || notes.length ? "Ask for more" : "Edit this with Claude"}</h3>
          <p>Connect Claude Code once:</p>
          <button className="code" title="Copy" onClick={() => copy(room.connect, "Copied. Paste it in Terminal once")}>
            <code>{room.connect}</code>
          </button>
          <p>Then ask it in your own words:</p>
          <button
            className="code"
            title="Copy"
            onClick={() =>
              copy(
                `Edit the Hypjam project in ${room.folder}. Cut it to the beat of the music and give it a title.`,
                "Copied. Paste it to Claude",
              )
            }
          >
            <q>Edit the Hypjam project in {room.folder}. Cut it to the beat of the music and give it a title.</q>
          </button>
          <p>What it changes shows up here as it works. You keep it or undo it.</p>
        </section>
      ) : (
        <section className="connect">
          <h3>Let Claude edit it</h3>
          <p>
            In this window you edit by hand. Run Hypjam Lite on your computer and your own Claude can cut the same film with you: it reads
            the footage, makes the edit and renders it.
          </p>
          <a className="pill" href="https://hypjam.com/editor#build">
            How to run it
          </a>
        </section>
      )}
    </div>
  );
}
