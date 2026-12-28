// Looks at the film and makes it, with the Chrome that is already on this computer. The page that draws it is the window's own, so what you export is what you saw.
import { renameSync, rmSync } from "node:fs";
import type { Browser, Page } from "playwright-core";
import { length, type Edit } from "../core/index.ts";
import { probe } from "./about.ts";
import type { Folder } from "./folder.ts";
import { serve, type Served } from "./http.ts";
import { LOCAL, run } from "./run.ts";

let browser: Promise<Browser> | undefined;
async function launch(): Promise<Browser> {
  const { chromium } = await import("playwright-core"),
    args = ["--autoplay-policy=no-user-gesture-required", "--ignore-gpu-blocklist"],
    own = process.env.HYPJAM_CHROME;
  const ways = own ? [{ executablePath: own }] : [{ channel: "chrome" }, { channel: "msedge" }, { channel: "chromium" }];
  for (const way of ways) {
    const b = await chromium.launch({ ...way, args }).catch(() => undefined);
    if (b) return b;
  }
  throw new Error("No Chrome was found on this computer. Install it from google.com/chrome, or set HYPJAM_CHROME to where yours is");
}
const chrome = () =>
  (browser ??= launch().then(
    (b) => {
      b.on("disconnected", () => {
        browser = undefined;
      });
      return b;
    },
    (e: Error) => {
      browser = undefined;
      throw e;
    },
  ));

/** One folder, open in a page nobody sees. */
export class Studio {
  readonly folder: Folder;
  private open?: Promise<{ served: Served; page: Page }>;
  private last: Promise<unknown> = Promise.resolve();
  constructor(folder: Folder) {
    this.folder = folder;
  }

  private start() {
    return (this.open ??= (async () => {
      const served = await serve(this.folder),
        page = await (await chrome()).newPage();
      page.once("close", () => {
        this.open = undefined;
        void served.close();
      });
      await page.goto(`${served.url}?headless`);
      await page.waitForFunction("window.hypjam", undefined, { timeout: 30_000 });
      return { served, page };
    })().catch((e: Error) => {
      this.open = undefined;
      throw e;
    }));
  }
  /** One job at a time on the page. */
  private turn<T>(job: () => Promise<T>): Promise<T> {
    const mine = this.last.then(job, job);
    this.last = mine.catch(() => {});
    return mine;
  }
  private async set(): Promise<{ served: Served; page: Page; edit: Edit }> {
    const { edit } = await this.folder.read();
    if (!edit.clips.length) throw new Error("There are no shots on the timeline yet");
    const it = await this.start();
    await it.served.library.ready(edit);
    return { ...it, edit };
  }

  sheet(at: number[], across: number, wide: number): Promise<Buffer> {
    return this.turn(async () => {
      const { page } = await this.set();
      const url = await page.evaluate(
        ([at, across, wide]) =>
          (window as unknown as { hypjam: { sheet: (...a: unknown[]) => Promise<string> } }).hypjam.sheet(at, across, wide),
        [at, across, wide] as const,
      );
      return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
    });
  }

  film(to: string, tell: (share: number) => void = () => {}): Promise<{ ms: number; took: number }> {
    return this.turn(async () => {
      const began = Date.now(),
        { page, served, edit } = await this.set(),
        raw = to.replace(/(\.mp4)?$/i, `.${process.pid}.part.mp4`),
        done = served.expect(raw);
      const timer = setInterval(
        () =>
          void page.evaluate("window.hypjam.done()").then(
            (x) => tell(x as number),
            () => {},
          ),
        1000,
      );
      try {
        await page.evaluate(
          (key) => (window as unknown as { hypjam: { film: (key: string) => Promise<void> } }).hypjam.film(key),
          done.key,
        );
        await done.done;
        await usual(raw, to);
      } finally {
        clearInterval(timer);
        rmSync(raw, { force: true });
      }
      return { ms: Math.round(length(edit)), took: Date.now() - began };
    });
  }
  async close() {
    const it = await this.open?.catch(() => undefined);
    await it?.page.close();
  }
}

/** Every phone and website plays H.264 with AAC. Not every Chrome can write them, so ffmpeg changes whatever isn't. */
async function usual(from: string, to: string) {
  const codecs = (await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", from])).toString();
  if (/h264/.test(codecs) && /aac/.test(codecs)) return renameSync(from, to);
  await run("ffmpeg", [
    "-v",
    "error",
    "-nostdin",
    "-y",
    ...LOCAL,
    "-i",
    from,
    ...(/h264/.test(codecs) ? ["-c:v", "copy"] : ["-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p"]),
    "-c:a",
    "aac",
    "-b:a",
    "256k",
    "-movflags",
    "+faststart",
    to,
  ]);
  await probe(to);
}

export async function closeChrome() {
  const b = await browser?.catch(() => undefined);
  await b?.close();
}
