#!/usr/bin/env node
// Hypjam Lite on your computer: open the window, make MP4s, or let an agent in.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathTo } from "./about.ts";
import { closeChrome, Studio } from "./chrome.ts";
import { Folder } from "./folder.ts";
import { serve } from "./http.ts";

const HELP = `Hypjam Lite

  npm start                        opens the example
  npm start -- <folder>            opens a folder of footage
  npm run render -- <folder...>    makes an MP4 of each, in its exports folder
        --at-once 2                how many at the same time
  npm run mcp                      the tools for an agent. To connect Claude Code:

  claude mcp add --scope user hypjam -- node "${pathTo("server", "cli.ts")}" mcp
`;

/** A project to try, made from the sample that comes with the page. */
function example(): string {
  const to = pathTo("example", "Around the Moon");
  if (existsSync(join(to, "edit.json"))) return to;
  const from = pathTo("public", "sample"),
    film = JSON.parse(readFileSync(join(from, "film.json"), "utf8")) as {
      edit: { sources: Record<string, { path: string }> };
      footage: Record<string, { url: string }>;
    };
  mkdirSync(to, { recursive: true });
  for (const [id, source] of Object.entries(film.edit.sources)) {
    source.path = basename(film.footage[id]!.url);
    cpSync(join(from, source.path), join(to, source.path));
  }
  writeFileSync(join(to, "edit.json"), JSON.stringify(film.edit, null, 1));
  return to;
}
function show(url: string) {
  if (process.env.CI || process.env.HYPJAM_NO_WINDOW) return;
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  spawn(command as string, args as string[], { stdio: "ignore", detached: true })
    .on("error", () => {})
    .unref();
}

async function main([what = "help", ...rest]: string[]) {
  if (what === "mcp") return (await import("./mcp.ts")).mcp();
  if (what === "open") {
    const folder = new Folder(rest[0] ? resolve(rest[0]) : example()),
      served = await serve(folder, 4310).catch(() => serve(folder));
    console.log(`${folder.name} is open at ${served.url}\nLeave this running. Ctrl C stops it.`);
    return show(served.url);
  }
  if (what === "render") {
    const i = rest.indexOf("--at-once"),
      many = i >= 0 ? Math.max(1, Number(rest[i + 1]) || 1) : 1,
      folders = i >= 0 ? rest.toSpliced(i, 2) : rest;
    if (!folders.length) throw new Error("Which folder? npm run render -- <folder>");
    const left = folders.map((f) => new Folder(f));
    let failed = 0;
    await Promise.all(
      Array.from({ length: Math.min(many, left.length) }, async () => {
        for (let f = left.shift(); f; f = left.shift()) {
          const studio = new Studio(f),
            to = join(f.root, "exports", `${f.name}.mp4`);
          mkdirSync(join(f.root, "exports"), { recursive: true });
          let told = -1;
          try {
            const r = await studio.film(to, (x) => {
              const ten = Math.floor(x * 10);
              if (ten > told) console.log(`${f!.name}: ${(told = ten) * 10}%`);
            });
            console.log(`${to}\n  ${(r.ms / 1000).toFixed(1)} s of video in ${(r.took / 1000).toFixed(1)} s`);
          } catch (e) {
            failed++;
            console.error(`${f.name}: ${(e as Error).message}`);
          }
          await studio.close();
        }
      }),
    );
    await closeChrome();
    process.exit(failed ? 1 : 0);
  }
  console.log(HELP);
}
main(process.argv.slice(2)).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
