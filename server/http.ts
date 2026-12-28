// Serves the window for one project folder, to this computer only.
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { basename, extname, join, normalize, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { Command, type Result } from "../core/index.ts";
import { z } from "zod";
import { Library, pathTo } from "./about.ts";
import { Wrong, type Folder } from "./folder.ts";
import { listen } from "./listen.ts";
import { run } from "./run.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/mp4",
  ".webm": "video/webm",
  ".txt": "text/plain",
  ".md": "text/plain",
};
const Id = z.string().min(1).max(80);
const Note = z.strictObject({
  id: Id,
  at_ms: z.number().min(0),
  point: z.tuple([z.number(), z.number()]).optional(),
  text: z.string().min(1).max(2000),
  who: z.enum(["you", "claude"]),
  reply: z.string().optional(),
  done: z.boolean().optional(),
});

/** What the window can ask of the folder. Every body is checked before it is used. */
const ASKS = {
  change: z.object({ id: Id, why: z.string().min(1).max(200), commands: z.array(Command).min(1).max(1000) }),
  undo: z.object({ id: Id, undo: Id }),
  keep: z.object({ ids: z.array(Id).max(1000), on: z.boolean() }),
  note: z.union([z.strictObject({ drop: Id }), z.strictObject({ note: Note })]),
  selection: z.record(z.string(), z.json()),
  listen: z.object({ source: Id }),
};

export interface Served {
  url: string;
  port: number;
  close: () => Promise<void>;
  library: Library;
  /** takes the finished video from the window that made it */ expect: (to: string) => { key: string; done: Promise<void> };
}

let building: Promise<unknown> | undefined;
/** The window is built the first time somebody needs it. */
async function built() {
  if (existsSync(pathTo("dist", "index.html"))) return;
  console.error("Building the window. This happens once");
  await (building ??= run(process.execPath, [pathTo("node_modules", "vite", "bin", "vite.js"), "build", pathTo()]));
}

export async function serve(folder: Folder, port = 0): Promise<Served> {
  const dist = pathTo("dist");
  await built();
  const library = new Library(folder),
    wanted = new Map<string, { to: string; ok: () => void; no: (e: Error) => void }>();
  let busy: string | undefined;

  const send = (res: ServerResponse, status: number, what: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(what));
  };
  const answer = (res: ServerResponse, r: Result) => (r.ok ? send(res, 200, { rev: r.project.rev }) : send(res, 409, r.error));
  const file = async (req: IncomingMessage, res: ServerResponse, path: string, as = path) => {
    const s = statSync(path, { throwIfNoEntry: false });
    if (!s?.isFile()) return send(res, 404, { message: "There is no such file" });
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? ""),
      last = s.size - 1;
    const from = range ? (range[1] ? Number(range[1]) : Math.max(0, s.size - Number(range[2]))) : 0,
      to = range?.[1] && range[2] ? Math.min(last, Number(range[2])) : last;
    if (range && from > last) {
      res.writeHead(416, { "Content-Range": `bytes */${s.size}` });
      return res.end();
    }
    res.writeHead(range ? 206 : 200, {
      "Content-Type": TYPES[extname(as).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": to - from + 1,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-cache",
      ...(range && { "Content-Range": `bytes ${from}-${to}/${s.size}` }),
    });
    // A video element often leaves before the file is through.
    if (req.method === "HEAD") return res.end();
    await pipeline(createReadStream(path, { start: from, end: to }), res).catch(() => {});
  };
  const body = async (req: IncomingMessage) => {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const b of req as AsyncIterable<Buffer>) {
      size += b.length;
      if (size > 5e6) throw new Wrong("That is too much at once");
      parts.push(b);
    }
    return JSON.parse(Buffer.concat(parts).toString()) as unknown;
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    // Only this window may ask. Another website open in the same browser can't: its Host or its Origin gives it away.
    const mine = [`127.0.0.1:${at}`, `localhost:${at}`],
      origin = req.headers.origin;
    if (!mine.includes(req.headers.host ?? "") || (origin && !mine.some((m) => origin === `http://${m}`)))
      return send(res, 403, { message: "Only the editor's own window can ask this" });
    if (req.method === "POST" && !origin) return send(res, 403, { message: "Only the editor's own window can ask this" });
    const url = new URL(req.url ?? "/", "http://here"),
      path = decodeURIComponent(url.pathname);

    if (path.startsWith("/api/")) {
      const what = path.slice(5);
      if (req.method === "GET") {
        if (what === "hello")
          return send(res, 200, {
            name: folder.name,
            folder: folder.root,
            connect: `claude mcp add --scope user hypjam -- node "${pathTo("server", "cli.ts")}" mcp`,
          });
        if (what === "project") {
          const project = await folder.read();
          return send(res, 200, { project, kept: folder.kept(), notes: folder.notes(), footage: library.all(project.edit) });
        }
        if (what === "events") return events(req, res);
      } else if (req.method === "POST") {
        if (what === "add") return add(req, res, url.searchParams.get("name") ?? "");
        if (what === "made") return made(req, res, url.searchParams.get("key") ?? "");
        if (Object.hasOwn(ASKS, what)) {
          const read = ASKS[what as keyof typeof ASKS].safeParse(await body(req));
          if (!read.success) return send(res, 400, { message: read.error.issues[0]?.message ?? "That can't be read" });
          return ask(res, what as keyof typeof ASKS, read.data);
        }
      }
      return send(res, 404, { message: "There is nothing here" });
    }
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { message: "That can't be done here" });
    if (path.startsWith("/media/")) {
      const { edit } = await folder.read(),
        f = library.played(path.slice(7), edit);
      return file(req, res, f);
    }
    if (path.startsWith("/strip/")) return file(req, res, folder.own("screen", basename(path)));
    if (path === "/") {
      const page = (await import("node:fs/promises")).readFile(join(dist, "index.html"), "utf8");
      res.writeHead(200, {
        "Content-Type": TYPES[".html"],
        "Cache-Control": "no-store",
        "Content-Security-Policy": "frame-ancestors 'none'",
      });
      return res.end((await page).replace("<head>", '<head>\n    <meta name="hypjam-room" content="1" />'));
    }
    const full = normalize(join(dist, path));
    return full.startsWith(dist + sep) ? file(req, res, full) : send(res, 404, { message: "There is nothing here" });
  };

  const ask = async (res: ServerResponse, what: keyof typeof ASKS, given: unknown) => {
    if (what === "change") return answer(res, await folder.change({ ...(given as z.infer<typeof ASKS.change>), by: "person" }));
    if (what === "undo") {
      const g = given as z.infer<typeof ASKS.undo>;
      return answer(res, await folder.undo(g.id, "person", g.undo));
    }
    if (what === "keep") {
      const g = given as z.infer<typeof ASKS.keep>;
      await folder.keep(g.ids, g.on);
    }
    if (what === "note") {
      const g = given as z.infer<typeof ASKS.note>;
      await folder.note(
        "drop" in g
          ? g
          : { id: g.note.id, at_ms: g.note.at_ms, text: g.note.text, who: g.note.who, ...(g.note.point && { point: g.note.point }) },
      );
    }
    if (what === "selection") folder.select(given);
    if (what === "listen") {
      const { source } = given as z.infer<typeof ASKS.listen>,
        { edit } = await folder.read();
      busy = "Listening";
      try {
        return send(res, 200, { words: (await listen(folder, edit, source)).length });
      } finally {
        busy = undefined;
      }
    }
    return send(res, 200, {});
  };

  /** Tells the window when something changed, whoever changed it. */
  const events = (req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    let last = "";
    const tell = () => {
      const agent = folder.busy(),
        now = JSON.stringify({ stamp: `${folder.stamp()} ${library.turn}`, busy: busy ?? agent });
      if (now !== last) res.write(`data: ${now}\n\n`);
      last = now;
    };
    tell();
    const timer = setInterval(tell, 250);
    req.on("close", () => clearInterval(timer));
  };

  /** Copies a file that was dropped on the window into the folder. */
  const add = async (req: IncomingMessage, res: ServerResponse, given: string) => {
    const name = basename(given.replace(/\\/g, "/"))
      .replace(/[^\p{L}\p{N}._ ()-]/gu, "-")
      .replace(/^\.+/, "");
    if (!/\.\w+$/.test(name)) return send(res, 400, { message: "That file has no name that can be used" });
    const ext = extname(name),
      stem = basename(name, ext);
    let to = join(folder.root, name);
    for (let n = 2; existsSync(to); n++) to = join(folder.root, `${stem}-${n}${ext}`);
    const tmp = folder.own(`in-${randomBytes(6).toString("hex")}`);
    try {
      await pipeline(req, createWriteStream(tmp));
      renameSync(tmp, to);
    } finally {
      rmSync(tmp, { force: true });
    }
    const { edit } = await folder.read();
    if (Object.values(edit.sources).some((s) => s.path === basename(to))) return send(res, 200, {});
    rmSync(to, { force: true });
    return send(res, 400, { message: "It isn't a video, a picture or a sound that can be read" });
  };
  const made = async (req: IncomingMessage, res: ServerResponse, key: string) => {
    const w = wanted.get(key);
    if (!w) return send(res, 404, { message: "Nobody is waiting for this" });
    wanted.delete(key);
    try {
      await pipeline(req, createWriteStream(w.to));
      w.ok();
    } catch (e) {
      w.no(e as Error);
    }
    return send(res, 200, {});
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((e: Error) => {
      if (!(e instanceof Wrong)) console.error(e);
      if (!res.headersSent) send(res, e instanceof Wrong ? 400 : 500, { message: e.message });
      else res.end();
    });
  });
  await new Promise<void>((ok, no) => {
    server.once("error", no);
    server.listen(port, "127.0.0.1", ok);
  });
  const at = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${at}/`,
    port: at,
    library,
    close: () =>
      new Promise((ok) => {
        server.close(() => ok());
        server.closeAllConnections();
      }),
    expect: (to) => {
      const key = randomBytes(12).toString("hex");
      return { key, done: new Promise<void>((ok, no) => wanted.set(key, { to, ok, no })) };
    },
  };
}
