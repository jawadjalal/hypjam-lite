// Writes down what is said, on this computer. The model is fetched once, about 77 MB.
import { homedir } from "node:os";
import { join } from "node:path";
import { peaks, settle, type Edit, type Word } from "../core/index.ts";
import { saveWords, wordsOf } from "./about.ts";
import type { Folder } from "./folder.ts";
import { lanes, pcm } from "./run.ts";

const MODEL = process.env.HYPJAM_WHISPER ?? "onnx-community/whisper-base_timestamped";
type Listener = (wave: Float32Array, how: object) => Promise<{ chunks?: { text: string; timestamp: [number, number | null] }[] }>;

let loading: Promise<Listener> | undefined;
const load = () =>
  (loading ??= (async () => {
    const kit = await import("@huggingface/transformers").catch(() => {
      throw new Error("Listening needs one more package. Run: npm install @huggingface/transformers");
    });
    kit.env.cacheDir = join(homedir(), ".cache", "hypjam-lite");
    return (await kit.pipeline("automatic-speech-recognition", MODEL, { dtype: "q8" })) as unknown as Listener;
  })().catch((e: Error) => {
    loading = undefined;
    throw e;
  }));

const alone = lanes(1);
/** The words of a file, from last time if somebody has listened before. */
export async function listen(folder: Folder, edit: Edit, id: string): Promise<Word[]> {
  const had = wordsOf(folder, id);
  if (had) return had;
  const file = folder.file(id, edit);
  return alone(async () => {
    const again = wordsOf(folder, id);
    if (again) return again;
    const RATE = 16000,
      wave = await pcm(file, RATE).catch(() => new Float32Array(0));
    let words: Word[] = [];
    const loud = peaks(wave, RATE);
    if (loud.some((x) => x > 0.012)) {
      const said = await (await load())(wave, { return_timestamps: "word", chunk_length_s: 30, stride_length_s: 5 });
      const end = Math.floor((wave.length / RATE) * 1000);
      const rough = (said.chunks ?? [])
        .map((c): Word => {
          const from = Math.min(end, Math.round(c.timestamp[0] * 1000)),
            to = Math.min(end, Math.round((c.timestamp[1] ?? c.timestamp[0] + 0.3) * 1000));
          return [c.text.trim(), from, Math.max(from + 40, to)];
        })
        .filter(([text]) => text && !/^[[(].*[\])]$/.test(text));
      words = settle(rough, loud);
    }
    saveWords(folder, id, words);
    return words;
  });
}
