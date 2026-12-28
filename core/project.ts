// A project is an edit and its history. Everything here is a pure function: it takes a project and gives a new one.
// A drag on the timeline and a request from an agent are the same thing, a Change made of Commands.
import { z } from "zod";
import { Edit, Id, LISTS, problems, SETTINGS, Source, warnings, type List } from "./edit.ts";

const Item = z
  .string()
  .regex(new RegExp(`^(${LISTS.join("|")})/[a-z0-9][a-z0-9_-]{0,63}$`), `like "clips/c3". The lists are ${LISTS.join(", ")}`);
export const Command = z.discriminatedUnion("do", [
  /** Puts a new item in a list. `after` is an item's id, null means first, left out means last. */
  z.strictObject({ do: z.literal("add"), list: z.enum(LISTS), item: z.looseObject({ id: Id }), after: Id.nullish() }),
  /** Changes some fields. A field set to null is taken away. */
  z.strictObject({ do: z.literal("set"), at: z.union([Item, z.enum(SETTINGS)]), values: z.record(z.string(), z.json()) }),
  z.strictObject({ do: z.literal("remove"), at: Item }),
  /** Moves an item in its list. `after` null means first. */
  z.strictObject({ do: z.literal("move"), at: Item, after: Id.nullable() }),
]);
export type Command = z.infer<typeof Command>;

export const Author = z.strictObject({ kind: z.enum(["person", "agent"]), id: z.string().min(1).max(80) });
export type Author = z.infer<typeof Author>;
export const Change = z.strictObject({
  id: z.string().min(1).max(80),
  by: Author,
  /** The revision its author was looking at. */
  basedOn: z.int().min(0),
  /** One plain sentence. The person reads this. */
  why: z.string().min(1).max(200),
  /** The note it answers. */
  answers: z.string().max(80).optional(),
  commands: z.array(Command).min(1).max(1000),
});
export type Change = z.infer<typeof Change>;

export type ErrorCode = "invalid" | "not_found" | "already_exists" | "changed_since" | "would_undo_others";
export interface Problem {
  code: ErrorCode;
  message: string;
  items: string[];
}
/** `back` is what puts it back as it was. */
export interface Entry {
  rev: number;
  change: Change;
  back: Command[];
  touched: string[];
  undoes?: string[];
}
export interface Project {
  edit: Edit;
  rev: number;
  log: Entry[];
}
export type Result = { ok: true; project: Project; touched: string[]; warnings: string[] } | { ok: false; error: Problem };

type Doc = Record<string, unknown>;
type Row = { id: string } & Doc;
const fail = (code: ErrorCode, message: string, items: string[] = []): { ok: false; error: Problem } => ({
  ok: false,
  error: { code, message, items },
});

type Issue = { code?: string; path: PropertyKey[]; message: string; errors?: Issue[][] };
/** Where a field can hold several things, zod only says "Invalid input". This finds the one that was meant. */
function clearer(i: Issue): Issue {
  const best = i.errors
    ?.filter((e) => e.length)
    .map((e) => e.map(clearer))
    .sort((a, b) => Math.max(...b.map((x) => x.path.length)) - Math.max(...a.map((x) => x.path.length)))[0];
  return best ? { ...best[0]!, path: [...i.path, ...best[0]!.path] } : i;
}
/** Names an item in a list by its id, because nobody counts to the fifteenth title. */
const explain = (e: { issues: Issue[] }, doc?: Doc) =>
  e.issues
    .slice(0, 5)
    .map(clearer)
    .map((i) => {
      const [list, n, ...rest] = i.path,
        rows = doc?.[list as string],
        id = Array.isArray(rows) && typeof n === "number" ? (rows[n] as Row | null)?.id : undefined;
      return `${id ? [`${String(list)}/${id}`, ...rest].join(" ") : i.path.join(".") || "edit"}: ${i.message}`;
    })
    .join("; ");

function read(doc: unknown): { ok: true; edit: Edit } | { ok: false; error: Problem } {
  const r = Edit.safeParse(doc);
  if (!r.success) return fail("invalid", explain(r.error, doc as Doc));
  const bad = problems(r.data);
  return bad.length ? fail("invalid", bad.slice(0, 8).join("; ")) : { ok: true, edit: r.data };
}

export function open(given: unknown): Result {
  const r = read(given);
  return r.ok ? { ok: true, project: { edit: r.edit, rev: 0, log: [] }, touched: [], warnings: warnings(r.edit) } : r;
}

/** Adds a file. Files are only ever added, so this can't disturb anyone's work and has no undo. */
export function addSource(p: Project, id: string, source: unknown): Result {
  const name = Id.safeParse(id),
    s = Source.safeParse(source);
  if (!name.success) return fail("invalid", explain(name.error));
  if (!s.success) return fail("invalid", explain(s.error));
  if (Object.hasOwn(p.edit.sources, id)) return fail("already_exists", `the source "${id}" is there already`, [id]);
  const edit = { ...p.edit, sources: { ...p.edit.sources, [id]: s.data } };
  return { ok: true, project: { ...p, edit }, touched: [], warnings: warnings(edit) };
}

/** Shots play in list order, so changing that order is something two people can clash over. */
function touches(c: Command): string[] {
  if (c.do === "add") return [`${c.list}/${c.item.id}`, ...(c.list === "clips" ? ["clips#order"] : [])];
  return c.do !== "set" && c.at.startsWith("clips/") ? [c.at, "clips#order"] : [c.at];
}

/** Writes values into `target`, and gives the values that would put it back. */
function merge(target: Doc, values: Doc): Doc {
  const back: Doc = {};
  for (const [k, v] of Object.entries(values)) {
    back[k] = Object.hasOwn(target, k) ? structuredClone(target[k]) : null;
    if (v === null) delete target[k];
    else target[k] = structuredClone(v);
  }
  return back;
}

/** Does one command to `doc`, and gives the command that undoes it. */
function run(doc: Doc, c: Command): Command | Problem {
  const none = (at: string): Problem => ({ code: "not_found", message: `${at} is not in this edit`, items: [at] });
  const place = (rows: Row[], after: string | null | undefined): number =>
    after === undefined ? rows.length : after === null ? 0 : rows.findIndex((r) => r.id === after) + 1 || -1;
  if (c.do === "add") {
    const rows = (doc[c.list] ??= []) as Row[],
      at = `${c.list}/${c.item.id}`,
      i = place(rows, c.after);
    if (rows.some((r) => r.id === c.item.id)) return { code: "already_exists", message: `${at} is there already`, items: [at] };
    if (i < 0) return none(`${c.list}/${c.after}`);
    rows.splice(i, 0, structuredClone(c.item) as Row);
    return { do: "remove", at };
  }
  const [list, id] = c.at.split("/") as [string, string | undefined];
  if (id === undefined) {
    if (c.do !== "set") return none(c.at);
    const now = { ...(doc[list] as Doc | null | undefined) },
      back = merge(now, c.values);
    doc[list] = now;
    return { do: "set", at: c.at, values: back } as Command;
  }
  const rows = (doc[list] ?? []) as Row[],
    i = rows.findIndex((r) => r.id === id);
  if (i < 0) return none(c.at);
  const before = i ? rows[i - 1]!.id : null;
  if (c.do === "set") {
    if ("id" in c.values) return { code: "invalid", message: "an item's id can't change", items: [c.at] };
    const now = { ...rows[i]! },
      back = merge(now, c.values);
    rows[i] = now;
    return { do: "set", at: c.at, values: back } as Command;
  }
  const [row] = rows.splice(i, 1) as [Row];
  if (c.do === "remove") return { do: "add", list: list as List, item: row, after: before };
  const j = place(rows, c.after);
  if (j < 0) return none(`${list}/${c.after}`);
  rows.splice(j, 0, row);
  return { do: "move", at: c.at, after: before };
}

function commit(p: Project, change: Change, undoes?: string[]): Result {
  const doc = structuredClone(p.edit) as Doc,
    back: Command[] = [],
    touched = [...new Set(change.commands.flatMap(touches))];
  for (const c of change.commands) {
    const r = run(doc, c);
    if ("code" in r) return { ok: false, error: r };
    back.unshift(r);
  }
  const done = read(doc);
  if (!done.ok) return done;
  const rev = p.rev + 1;
  return {
    ok: true,
    touched,
    warnings: warnings(done.edit),
    project: { edit: done.edit, rev, log: [...p.log, { rev, change, back, touched, ...(undoes && { undoes }) }] },
  };
}

/** Does a whole change, or none of it. */
export function apply(p: Project, input: unknown): Result {
  const r = Change.safeParse(input);
  if (!r.success) return fail("invalid", explain(r.error));
  const change = r.data,
    touched = new Set(change.commands.flatMap(touches));
  if (change.basedOn > p.rev) return fail("invalid", `basedOn is ${change.basedOn}, but this project is at ${p.rev}`);
  if (p.log.some((e) => e.change.id === change.id)) return fail("already_exists", `change ${change.id} was made already`);
  // A person's own quick edits never clash. Everybody else has to have seen what they change.
  const own = (by: Author) => by.kind === "person" && change.by.kind === "person" && by.id === change.by.id;
  const clash = p.log.filter((e) => e.rev > change.basedOn && !own(e.change.by)).flatMap((e) => e.touched.filter((t) => touched.has(t)));
  if (clash.length) return fail("changed_since", "somebody changed this after you looked. Look again, then retry", [...new Set(clash)]);
  return commit(p, change);
}

const isDoc = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
export function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isDoc(a) || !isDoc(b)) return a === b;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}

/** The changes that still stand: not an undo, and not undone. */
export function standing(p: Project): Entry[] {
  const gone = new Set(p.log.flatMap((e) => e.undoes ?? []));
  return p.log.filter((e) => !e.undoes && !gone.has(e.change.id));
}

/** Takes one change back. What was changed again later in other fields stays; the very same field changed again is a clash. */
export function undo(p: Project, by: Author, id: string, what: { change: string }): Result {
  const all = standing(p),
    hit = all.find((e) => e.change.id === what.change);
  if (!hit) return fail("not_found", "there is nothing to take back");
  const later = all.filter((e) => e.rev > hit.rev),
    clash = new Set<string>(),
    back: Command[] = [];
  for (const [n, c] of hit.back.entries()) {
    const did = hit.change.commands[hit.change.commands.length - 1 - n]!,
      at = c.do === "add" ? `${c.list}/${c.item.id}` : c.at;
    const again = later.flatMap((e) => e.change.commands).filter((x) => (x.do === "add" ? `${x.list}/${x.item.id}` : x.at) === at);
    if (did.do === "add") {
      // It goes, with whatever was done to it since. If it is gone already there is nothing to do.
      if (!again.some((x) => x.do === "remove")) back.push(c);
    } else if (c.do === "set") {
      const over = new Set(again.flatMap((x) => (x.do === "set" ? Object.keys(x.values) : ["*"])));
      if (over.has("*")) clash.add(at);
      const values = Object.fromEntries(Object.entries(c.values).filter(([k]) => !over.has(k)));
      for (const k of Object.keys(c.values)) if (over.has(k)) clash.add(`${at} ${k}`);
      if (Object.keys(values).length) back.push({ ...c, values });
    } else {
      if (again.some((x) => x.do !== "set")) clash.add(at);
      back.push(c);
    }
  }
  if (clash.size)
    return fail("would_undo_others", `this was changed again later: ${[...clash].join(", ")}. Take that back first`, [...clash]);
  if (!back.length) return fail("not_found", "everything it did is gone already");
  return commit(p, { id, by, basedOn: p.rev, why: `Undid: ${hit.change.why}`.slice(0, 200), commands: back }, [hit.change.id]);
}
