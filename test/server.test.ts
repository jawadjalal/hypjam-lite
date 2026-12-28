import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { length, type Edit } from "../core/index.ts";
import { Folder } from "../server/folder.ts";
import { serve, type Served } from "../server/http.ts";

const root = mkdtempSync(join(tmpdir(), "lite-")),
  folder = new Folder(root);
let served: Served;
const film = (name: string, seconds: number, size = "320x180") =>
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    `testsrc=d=${seconds}:s=${size}:r=25`,
    "-f",
    "lavfi",
    "-i",
    `sine=d=${seconds}`,
    "-pix_fmt",
    "yuv420p",
    "-shortest",
    join(root, name),
  ]);
const add = (id: string, from: number, to: number) =>
  ({ do: "add", list: "clips", item: { id, source: "one", in: from, out: to } }) as const;
const edit = () => JSON.parse(readFileSync(join(root, "edit.json"), "utf8")) as Edit;
const post = (what: string, body: unknown, origin = served.url.slice(0, -1)) =>
  fetch(`${served.url}api/${what}`, { method: "POST", headers: { Origin: origin }, body: JSON.stringify(body) });

before(async () => {
  film("One.mp4", 3);
  served = await serve(folder);
});
after(() => served.close());

test("footage in the folder is found, and the film takes its shape", async () => {
  const { edit: e } = await folder.read();
  assert.equal(e.sources.one!.path, "One.mp4");
  assert.deepEqual(e.canvas, { w: 1920, h: 1080, fps: 25 });
});

test("a person and an agent work on the same film, and each takes back only their own", async () => {
  assert.ok((await folder.change({ id: "c1", by: "agent", why: "First shots", commands: [add("a", 0, 1000), add("b", 1000, 2000)] })).ok);
  assert.equal(
    (
      await post("change", {
        id: "p1",
        why: "A title",
        commands: [{ do: "add", list: "titles", item: { id: "t", at: 0, ms: 500, params: { text: "Hi" } } }],
      })
    ).status,
    200,
  );
  assert.equal(edit().titles?.length, 1);
  assert.ok((await folder.undo("c2", "agent")).ok);
  assert.equal(edit().clips.length, 0);
  assert.equal(edit().titles?.length, 1);
  assert.ok((await folder.change({ id: "c3", by: "agent", why: "Again", commands: [add("a", 0, 1000), add("b", 1000, 2000)] })).ok);
});

test("an agent can't change what a person changed after it looked", async () => {
  const mine = new Folder(root),
    speed = (id: string, by: "person" | "agent", at: string, gain_db: number) =>
      mine.change({ id, by, why: "Louder", commands: [{ do: "set", at, values: { gain_db } }] });
  const [one, two] = (await mine.read()).edit.clips.map((c) => `clips/${c.id}`) as [string, string];
  mine.agent.read = (await mine.read()).rev;
  assert.ok((await speed("s1", "agent", one, -1)).ok);
  assert.ok((await speed("s2", "agent", one, -2)).ok, "its own changes don't stop it");
  assert.ok((await speed("s3", "person", two, -3)).ok);
  const late = await speed("s4", "agent", two, -4);
  assert.ok(!late.ok && late.error.code === "changed_since");
  mine.agent.read = (await mine.read()).rev;
  assert.ok((await speed("s5", "agent", two, -5)).ok);
});

test("many changes at once all arrive", async () => {
  const two = new Folder(root);
  const all = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      (i % 2 ? folder : two).change({
        id: `m${i}`,
        by: "agent",
        why: `Sound ${i}`,
        commands: [{ do: "add", list: "sounds", item: { id: `s${i}`, sound: "tap", at: i * 10 } }],
      }),
    ),
  );
  assert.ok(all.every((r) => r.ok));
  assert.equal(edit().sounds?.length, 20);
});

test("a change by hand to edit.json can be taken back, and a broken file is refused and kept", async () => {
  const e = edit();
  e.clips[0]!.out = 500;
  writeFileSync(join(root, "edit.json"), JSON.stringify(e));
  const p = await folder.read();
  assert.equal(length(p.edit), 1520);
  assert.equal(p.log.at(-1)!.change.why, "Changed edit.json by hand");
  assert.ok((await folder.undo("h", "person")).ok);
  assert.equal(edit().clips[0]!.out, 1000);
  const good = readFileSync(join(root, "edit.json"), "utf8");
  writeFileSync(join(root, "edit.json"), "{ nope");
  await assert.rejects(folder.read(), /edit.json can't be read/);
  assert.equal(readFileSync(join(root, "edit.json"), "utf8"), "{ nope");
  writeFileSync(join(root, "edit.json"), good);
});

test("other websites and other names for this computer are turned away", async () => {
  assert.equal((await post("change", {}, "https://evil.example")).status, 403);
  assert.equal((await fetch(`${served.url}api/undo`, { method: "POST", body: "{}" })).status, 403);
  const status = await new Promise((ok) =>
    request({ port: served.port, host: "127.0.0.1", path: "/api/project", headers: { Host: "evil.example" } }, (r) => {
      r.resume();
      ok(r.statusCode);
    }).end(),
  );
  assert.equal(status, 403);
});

test("only footage and the window's own files are served", async () => {
  const get = (path: string) =>
    new Promise<number>((ok) =>
      request({ port: served.port, host: "127.0.0.1", path }, (r) => {
        r.resume();
        ok(r.statusCode!);
      }).end(),
    );
  for (const path of ["/../package.json", "/%2e%2e/package.json", "/strip/..%2f..%2fedit.json", "/media/..%2fedit.json", "/media/nope"])
    assert.ok((await get(path)) >= 400, path);
  const part = await fetch(`${served.url}media/one`, { headers: { Range: "bytes=10-19" } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 10);
});

test("a dropped file goes in the folder, and one that isn't footage doesn't stay", async () => {
  const drop = (name: string, body: BodyInit) =>
    fetch(`${served.url}api/add?name=${encodeURIComponent(name)}`, { method: "POST", headers: { Origin: served.url.slice(0, -1) }, body });
  assert.equal((await drop("../../One.mp4", readFileSync(join(root, "One.mp4")))).status, 200);
  assert.equal(edit().sources["one-2"]!.path, "One-2.mp4");
  assert.equal((await drop("bad.mp4", "not a film")).status, 400);
  assert.ok(!Object.values(edit().sources).some((s) => s.path === "bad.mp4"));
});
