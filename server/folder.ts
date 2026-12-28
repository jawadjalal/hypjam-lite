// A project is a folder: your footage, edit.json, and .hypjam/ with the history. The window and the agent both work through this file, so neither can write over the other.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import {
  addSource,
  apply,
  difference,
  open,
  same,
  standing,
  undo,
  type Command,
  type Edit,
  type Entry,
  type Project,
} from "../core/index.ts";
import { canvasOf, probe } from "./about.ts";

export interface Note {
  id: string;
  at_ms: number;
  point?: [number, number];
  text: string;
  who: "you" | "claude";
}
interface History {
  rev: number;
  log: Entry[];
  /** edit.json as we left it, to tell when somebody else changed it */ edit: Edit;
}

const KINDS: Record<string, "video" | "audio" | "image"> = {
  ...Object.fromEntries([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".mts"].map((e) => [e, "video"])),
  ...Object.fromEntries([".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".aif", ".aiff"].map((e) => [e, "audio"])),
  ...Object.fromEntries([".jpg", ".jpeg", ".png", ".webp"].map((e) => [e, "image"])),
};
const EMPTY = { version: 1, canvas: { w: 1920, h: 1080, fps: 30 }, sources: {}, clips: [] };
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export class Wrong extends Error {}

export class Folder {
  readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
    if (!existsSync(this.root) || !statSync(this.root).isDirectory()) throw new Wrong(`There is no folder at ${this.root}`);
    mkdirSync(join(this.root, ".hypjam"), { recursive: true });
  }
  get name() {
    return basename(this.root);
  }
  own(...path: string[]) {
    return join(this.root, ".hypjam", ...path);
  }

  /** A path from edit.json, made sure to be inside the folder. */
  file(id: string, edit: Edit): string {
    const path = edit.sources[id]?.path;
    if (!path) throw new Wrong(`There is no source "${id}". There are: ${Object.keys(edit.sources).join(", ")}`);
    const full = resolve(this.root, path);
    if (!full.startsWith(this.root + sep)) throw new Wrong(`${path} is outside the project folder`);
    if (!existsSync(full)) throw new Wrong(`${path} isn't in the project folder any more`);
    return full;
  }

  private json<T>(path: string, or: T): T {
    try {
      return JSON.parse(readFileSync(path, "utf8")) as T;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return or;
      throw new Wrong(`${relative(this.root, path)} can't be read: ${(e as Error).message}`);
    }
  }
  private write(path: string, what: unknown) {
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(what, null, 1) + "\n");
    renameSync(tmp, path);
  }

  /** One at a time, also between the window's program and the agent's. */
  private async alone<T>(job: () => Promise<T> | T): Promise<T> {
    const lock = this.own("lock");
    for (const began = Date.now(); ;) {
      try {
        mkdirSync(lock);
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        // Whoever made it may have crashed. Nothing here takes this long.
        const age = Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
        if (age > 15_000) {
          try {
            rmdirSync(lock);
          } catch {
            /* somebody else was quicker */
          }
        } else if (Date.now() - began > 20_000) throw new Wrong("The project is busy. Try again");
        await pause(20);
      }
    }
    try {
      return await job();
    } finally {
      try {
        rmdirSync(lock);
      } catch {
        /* gone already */
      }
    }
  }

  private load(): Project {
    const doc = this.json<unknown>(join(this.root, "edit.json"), undefined),
      had = this.json<History | undefined>(this.own("history.json"), undefined);
    const now = open(doc ?? had?.edit ?? EMPTY);
    if (!now.ok) throw new Wrong(`edit.json has a mistake in it: ${now.error.message}`);
    if (!had) return now.project;
    const before = open(had.edit);
    if (!before.ok) return now.project;
    let p: Project = { edit: { ...before.project.edit, sources: now.project.edit.sources }, rev: had.rev, log: had.log };
    // Somebody changed the file by hand. That becomes a change like any other, so it can be taken back.
    const commands = difference(p.edit, now.project.edit);
    if (commands.length) {
      const r = apply(p, {
        id: `file-${Date.now().toString(36)}`,
        by: { kind: "person", id: "file" },
        basedOn: p.rev,
        why: "Changed edit.json by hand",
        commands,
      });
      p = r.ok ? r.project : { edit: now.project.edit, rev: had.rev + 1, log: [] };
    }
    return p;
  }
  private save(p: Project) {
    this.write(this.own("history.json"), { rev: p.rev, log: p.log, edit: p.edit } satisfies History);
    this.write(join(this.root, "edit.json"), p.edit);
  }

  /** What a file is. It can take long, so it is asked before the project is taken, and once for each version of a file. */
  private looked = new Map<string, Promise<Awaited<ReturnType<typeof probe>> | undefined>>();
  private about(path: string) {
    const full = join(this.root, path),
      { size, mtimeMs } = statSync(full),
      key = `${path} ${size} ${mtimeMs}`;
    let known = this.looked.get(key);
    if (!known) this.looked.set(key, (known = probe(full).catch(() => undefined)));
    return known;
  }

  /** The project as it is now, with any footage that was put in the folder since. */
  async read(): Promise<Project> {
    const had = new Set(Object.values((await this.alone(() => this.load())).edit.sources).map((s) => s.path)),
      found: [string, Awaited<ReturnType<typeof probe>>][] = [];
    for (const path of this.footage()) {
      if (had.has(path)) continue;
      const full = join(this.root, path),
        size = () => statSync(full, { throwIfNoEntry: false })?.size;
      // One that is still being copied is taken the next time.
      const was = size();
      if (was === undefined) continue;
      if (Date.now() - statSync(full).mtimeMs < 1500 && was !== (await pause(300), size())) continue;
      const about = await this.about(path);
      if (about) found.push([path, about]);
    }
    return this.alone(() => {
      let p = this.load();
      const was = p,
        known = new Set(Object.values(p.edit.sources).map((s) => s.path)),
        first = !known.size;
      let longest = 0;
      for (const [path, about] of found) {
        if (known.has(path)) continue;
        const r = addSource(p, this.idFor(path, p.edit), {
          kind: about.kind,
          path,
          ...(about.ms && { ms: about.ms }),
          ...(about.w && { w: about.w, h: about.h }),
        });
        if (!r.ok) continue;
        p = r.project;
        // The film starts in the shape of the longest take.
        if (first && about.w && (about.ms ?? 1) > longest && !p.edit.clips.length && (longest = about.ms ?? 1))
          p = { ...p, edit: { ...p.edit, canvas: canvasOf(about) } };
      }
      if (p !== was || !existsSync(this.own("history.json"))) this.save(p);
      return p;
    });
  }
  private footage(): string[] {
    const out: string[] = [];
    const look = (dir: string, deep: number) => {
      for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))) {
        if (e.name.startsWith(".") || e.name === "exports" || e.name === "node_modules") continue;
        if (e.isDirectory() && deep < 3) look(join(dir, e.name), deep + 1);
        else if (e.isFile() && KINDS[extname(e.name).toLowerCase()]) out.push(relative(this.root, join(dir, e.name)).split(sep).join("/"));
      }
    };
    look(this.root, 0);
    return out;
  }
  private idFor(path: string, edit: Edit): string {
    const stem =
      basename(path, extname(path))
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "file";
    let id = stem;
    for (let n = 2; Object.hasOwn(edit.sources, id); n++) id = `${stem}-${n}`;
    return id;
  }

  /** Where an agent stands: the version it last read, and the changes it made itself. */
  readonly agent = { read: undefined as number | undefined, made: new Set<string>() };
  /** The newest version in which everything somebody else did has been seen by the agent. */
  private seen(p: Project): number {
    const { read, made } = this.agent;
    if (read === undefined) return p.rev;
    const news = p.log.find((e) => e.rev > read && !made.has(e.change.id));
    return news ? news.rev - 1 : p.rev;
  }

  /** Changes the project with `f`, which is given the newest version. */
  private async with(f: (p: Project) => ReturnType<typeof apply>) {
    return this.alone(() => {
      const r = f(this.load());
      if (r.ok) this.save(r.project);
      return r;
    });
  }
  private by(by: "person" | "agent", id: string) {
    if (by === "agent") this.agent.made.add(id);
    return by === "person" ? ({ kind: by, id: "you" } as const) : ({ kind: by, id: "claude" } as const);
  }
  change(change: { id: string; by: "person" | "agent"; why: string; commands: Command[]; answers?: string; basedOn?: number }) {
    return this.with((p) =>
      apply(p, {
        ...change,
        // A person sees what they change as it is. An agent may have looked a while ago.
        basedOn: Math.min(change.basedOn ?? (change.by === "agent" ? this.seen(p) : p.rev), p.rev),
        by: this.by(change.by, change.id),
      }),
    );
  }
  /** For cuts that have to be worked out on the newest version. */
  work(id: string, by: "person" | "agent", why: string, answers: string | undefined, f: (edit: Edit) => Command[]) {
    return this.with((p) => {
      const commands = f(p.edit);
      if (!commands.length) return { ok: true, project: p, touched: [], warnings: [] };
      return apply(p, {
        id,
        by: this.by(by, id),
        basedOn: p.rev,
        why,
        commands,
        ...(answers && { answers }),
      });
    });
  }
  /** Without `change`, an agent takes back the last thing an agent did. */
  undo(id: string, by: "person" | "agent", change?: string) {
    return this.with((p) => {
      const what = change ?? standing(p).findLast((e) => e.change.by.kind === by)?.change.id;
      if (!what) return { ok: false, error: { code: "not_found", message: "There is nothing to take back", items: [] } };
      return undo(p, this.by(by, id), id, { change: what });
    });
  }

  // ---- What isn't part of the video.
  notes(): Note[] {
    return this.json(this.own("notes.json"), []);
  }
  note(n: Note | { drop: string }) {
    return this.alone(() => {
      const id = "drop" in n ? n.drop : n.id,
        rest = this.notes().filter((x) => x.id !== id);
      this.write(this.own("notes.json"), "drop" in n ? rest : [...rest, n]);
    });
  }
  kept(): string[] {
    return this.json(this.own("kept.json"), []);
  }
  keep(ids: string[], on: boolean) {
    return this.alone(() => {
      const rest = this.kept().filter((k) => !ids.includes(k));
      this.write(this.own("kept.json"), on ? [...rest, ...ids] : rest);
    });
  }
  /** What the person has picked and where the playhead is. */
  selection(): unknown {
    return this.json(this.own("selection.json"), null);
  }
  select(what: unknown) {
    this.write(this.own("selection.json"), what);
  }

  /** What an agent is doing just now, for the window to say. It is forgotten after a while, in case the agent stopped. */
  busy(): string | undefined {
    const b = this.json<{ says: string; at: number } | null>(this.own("busy.json"), null);
    return b && Date.now() - b.at < 20_000 ? b.says : undefined;
  }
  tell(says: string) {
    this.write(this.own("busy.json"), { says, at: Date.now() });
  }

  /** Changes whenever anything a window shows may have changed. */
  stamp(): string {
    const at = (f: string) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    return [
      join(this.root, "edit.json"),
      this.own("history.json"),
      this.own("notes.json"),
      this.own("kept.json"),
      this.own("words"),
      this.root,
    ]
      .map(at)
      .join(" ");
  }
}
