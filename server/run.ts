// Running ffmpeg, a few at a time.
import { spawn } from "node:child_process";
import { renameSync, rmSync } from "node:fs";
import { availableParallelism } from "node:os";

export async function run(command: string, args: string[]): Promise<Buffer> {
  return new Promise((ok, no) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] }),
      out: Buffer[] = [];
    let said = "";
    child.stdout.on("data", (b: Buffer) => out.push(b));
    child.stderr.on("data", (b: Buffer) => {
      said = (said + b.toString()).slice(-4000);
    });
    child.on("error", (e: NodeJS.ErrnoException) =>
      no(
        e.code === "ENOENT"
          ? new Error(
              `${command} isn't installed. On a Mac: brew install ffmpeg. On Linux: apt install ffmpeg. On Windows: winget install ffmpeg`,
            )
          : e,
      ),
    );
    child.on("close", (code) =>
      code === 0
        ? ok(Buffer.concat(out))
        : no(
            new Error(
              `${command} failed: ${
                said
                  .split("\n")
                  .find((l) => /error:/i.test(l))
                  ?.trim() ??
                said.trim().split("\n").at(-1) ??
                code
              }`,
            ),
          ),
    );
  });
}

/** Lets only so many jobs run at once. */
export function lanes(most: number) {
  let going = 0;
  const waiting: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (going >= most) await new Promise<void>((ok) => waiting.push(ok));
    else going++;
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else going--;
    }
  };
}
export const reading = lanes(Math.max(2, Math.floor(availableParallelism() / 2)));
export const converting = lanes(1);

/** A file that is written whole or not at all. */
export async function whole(to: string, make: (tmp: string) => Promise<unknown>) {
  const tmp = to.replace(/(\.[^.]+)$/, `.${process.pid}-${Date.now()}$1`);
  try {
    await make(tmp);
    renameSync(tmp, to);
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** File names go to ffmpeg as files, never as an address it might fetch. */
export const LOCAL = ["-protocol_whitelist", "file,pipe,crypto,data"];

/** The sound of a file as one row of numbers. */
export async function pcm(file: string, rate: number): Promise<Float32Array> {
  const raw = await run("ffmpeg", [
    "-v",
    "error",
    "-nostdin",
    ...LOCAL,
    "-i",
    file,
    "-map",
    "0:a:0",
    "-ac",
    "1",
    "-ar",
    String(rate),
    "-f",
    "f32le",
    "-",
  ]);
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.byteLength & ~3)));
}
