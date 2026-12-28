// What can be done with what is said: captions, and taking the pauses out. Both need to know the words, and only the copy on your computer can listen.
import { useMemo, useState } from "react";
import { captions, difference, heard, silences, trim, type Command, type Words } from "../core/index.ts";
import { ask, fetchAll, sent } from "./live.ts";
import { change, get, say, use, type Shown } from "./store.ts";
import { spans, total } from "./time.ts";

export const wordsOf = (s: Pick<Shown, "footage">): Words => Object.fromEntries(Object.entries(s.footage).map(([id, f]) => [id, f.words]));
/** The files in the film that have sound and that nobody has listened to yet. */
const unheard = (s: Shown) =>
  [...new Set(s.project.edit.clips.filter((c) => (c.gain_db ?? 0) > -60).map((c) => c.source))].filter(
    (id) => s.footage[id]?.heard && !s.footage[id]?.words,
  );

/** Makes sure every shot has been listened to. Says whether anything is said at all. */
async function listen(): Promise<boolean> {
  const left = unheard(get());
  if (left.length) {
    if (!get().room) {
      say("Only the copy on your computer can listen. Here it can't make captions");
      return false;
    }
    await sent();
    for (const [i, id] of left.entries()) {
      say(`Listening to ${get().footage[id]!.name}${left.length > 1 ? `, ${i + 1} of ${left.length}` : ""}`);
      await ask("listen", { source: id });
    }
    await fetchAll();
  }
  if (heard(get().project.edit, wordsOf(get())).length) return true;
  say("Nobody says anything in this film");
  return false;
}
/** The captions that are there make way for the new ones. */
export async function caption() {
  if (!(await listen())) return;
  const { edit } = get().project,
    old = (edit.titles ?? []).filter((t) => /^cap-\d+$/.test(t.id));
  const next = captions(edit, wordsOf(get()), old[0] && { params: { ...old[0].params, text: undefined } });
  const now = { ...edit, titles: [...(edit.titles ?? []).filter((t) => !old.includes(t)), ...next] };
  change(old.length ? "Made the captions again" : "Put captions on it", difference(edit, now));
}
export async function tighten() {
  if (!(await listen())) return;
  const { edit } = get().project,
    cuts = silences(edit, wordsOf(get()));
  if (!cuts.length) return say("There are no long pauses in it");
  const now = trim(edit, cuts).edit,
    saved = (total(edit) - total(now)) / 1000;
  if (change("Took the pauses out", difference(edit, now) as Command[])) say(`Took out ${saved.toFixed(1)} seconds of silence`);
}

function useSpeech() {
  const project = use((s) => s.project),
    footage = use((s) => s.footage),
    room = use((s) => !!s.room);
  // In the browser there is nothing to press unless the words came with the footage.
  const can = useMemo(
    () => spans(project.edit).some(({ clip }) => footage[clip.source]?.words?.length || (room && footage[clip.source]?.heard)),
    [project, footage, room],
  );
  const [busy, set] = useState(false);
  const go = (f: () => Promise<void>) => () => {
    set(true);
    void f()
      .catch((e: Error) => say(e.message))
      .finally(() => set(false));
  };
  return { can, busy, go };
}
export function Captions() {
  const { can, busy, go } = useSpeech();
  return can ? (
    <button className="pill wide" disabled={busy} onClick={go(caption)}>
      {busy ? "Listening" : "Caption what is said"}
    </button>
  ) : null;
}
export function Pauses() {
  const { can, busy, go } = useSpeech();
  if (!can) return null;
  return (
    <section className="part">
      <header>
        <h3>Speech</h3>
      </header>
      <div className="do-all">
        <button className="pill" disabled={busy} onClick={go(caption)}>
          Captions
        </button>
        <button className="pill" disabled={busy} onClick={go(tighten)}>
          Take out pauses
        </button>
      </div>
    </section>
  );
}
