// When Hypjam Lite runs on this computer, the project is a folder. What a person does here goes to it, and what an agent does there shows here.
import { apply, undo, type Project } from "../core/index.ts";
import { get, receive, say, set, wire, YOU, type Did, type Footage, type Note, type Room } from "./store.ts";

export interface Whole {
  project: Project;
  kept: string[];
  notes: Note[];
  footage: Record<string, Footage>;
}

/** The local server writes this into the page. */
export const inRoom = () => !!document.querySelector('meta[name="hypjam-room"]');

export async function ask<T>(what: string, body?: unknown): Promise<T> {
  const r = await fetch(
    `./api/${what}`,
    body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
  const j = (await r.json()) as T & { message?: string };
  if (!r.ok) throw Object.assign(new Error(j.message ?? "The editor's program didn't answer"), { refused: r.status < 500 });
  return j;
}
export const hello = () => ask<Room>("hello");

// ---- What was done here and the folder doesn't have yet.
let waiting: Did[] = [],
  sending = false,
  lost = false;
const redone = (p: Project, d: Did) =>
  "undo" in d ? undo(p, YOU, d.id, { change: d.undo }) : apply(p, { id: d.id, by: YOU, basedOn: p.rev, why: d.why, commands: d.commands });

/** `fetchAll` may have taken it off the list already, so never just the first one. */
const arrived = (d: Did) => {
  waiting = waiting.filter((x) => x !== d);
};
async function send() {
  if (sending) return;
  sending = true;
  while (waiting.length) {
    const d = waiting[0]!;
    try {
      await ask("undo" in d ? "undo" : "change", d);
      arrived(d);
      lost = false;
    } catch (e) {
      if ((e as { refused?: boolean }).refused) {
        arrived(d);
        say((e as Error).message);
      } else {
        if (!lost) say("Lost the project folder. Your changes wait here");
        lost = true;
        await new Promise((ok) => setTimeout(ok, 1500));
      }
    }
  }
  sending = false;
  await fetchAll();
}
/** Waits until the folder has everything that was done here. */
export async function sent() {
  while (waiting.length) await new Promise((ok) => setTimeout(ok, 60));
}

/** One question at a time, and one more if something changed while it was asked. */
let asking: Promise<void> | undefined,
  again = false,
  there = -1;
export function fetchAll(): Promise<void> {
  if (asking) {
    again = true;
    return asking;
  }
  asking = (async () => {
    do {
      again = false;
      const w = await ask<Whole>("project"),
        was = there;
      there = w.project.rev;
      waiting = waiting.filter((d) => !w.project.log.some((e) => e.change.id === d.id));
      let p = w.project;
      for (const d of waiting) {
        const r = redone(p, d);
        if (r.ok) p = r.project;
      }
      set({ kept: w.kept, footage: w.footage, notes: [...answered(w.notes, w.project), ...get().notes.filter((n) => !n.text)] });
      receive(p);
      const news = was >= 0 ? w.project.log.filter((e) => e.rev > was && !e.undoes && e.change.by.kind === "agent") : [];
      if (news.length) say(news.length === 1 ? `Claude: ${news[0]!.change.why}` : `Claude made ${news.length} changes`);
    } while (again);
  })()
    .catch(() => {})
    .finally(() => {
      asking = undefined;
    });
  return asking;
}

/** A note is answered by the change that names it. Taking that change back opens it again. */
function answered(notes: Note[], p: Project): Note[] {
  const gone = new Set(p.log.flatMap((e) => e.undoes ?? []));
  return notes.map((n) => {
    const by = p.log.findLast((e) => !e.undoes && !gone.has(e.change.id) && e.change.answers?.includes(n.id));
    return by ? { ...n, done: true, reply: by.change.why } : n;
  });
}

export async function bringIn(f: File): Promise<void> {
  say(`Copying ${f.name}`);
  const r = await fetch(`./api/add?name=${encodeURIComponent(f.name)}`, { method: "POST", body: f });
  if (!r.ok) throw new Error(((await r.json()) as { message?: string }).message ?? "It could not be copied");
  await fetchAll();
  say(`${f.name} is in the project`);
}

export function join() {
  wire.did = (d) => {
    waiting.push(d);
    void send();
  };
  wire.kept = (ids, on) => void ask("keep", { ids, on }).catch(() => {});
  wire.note = (n) => void ask("note", typeof n === "string" ? { drop: n } : { note: n }).catch((e: Error) => say(e.message));
  there = get().project.rev;
  let last = "";
  new EventSource("./api/events").onmessage = (m) => {
    const { stamp, busy } = JSON.parse(m.data as string) as { stamp: string; busy?: string };
    if (busy !== get().busy) set({ busy });
    if (stamp !== last) void fetchAll();
    last = stamp;
  };
}

/** An agent can ask what the person points at, so that is written down as it changes. */
export const pointAt = (what: object) => void ask("selection", what).catch(() => {});
