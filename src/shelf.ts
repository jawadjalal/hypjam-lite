// Keeps the work and its files in this browser, so closing the tab loses nothing.
import { get, onWork, say, type Footage, type Shown } from "./store.ts";

type Kept = Pick<Shown, "name" | "project" | "notes" | "kept"> & {
  footage: Record<string, Footage>;
  /** where the sample's files are, when this began as the sample */ sample?: true;
};

let base: Promise<IDBDatabase> | undefined;
const shelf = () =>
  (base ??= new Promise((ok, no) => {
    const ask = indexedDB.open("hypjam-lite", 1);
    ask.onupgradeneeded = () => ["work", "files"].forEach((s) => ask.result.createObjectStore(s));
    ask.onsuccess = () => ok(ask.result);
    ask.onerror = () => no(ask.error);
  }));
async function on<T>(store: "work" | "files", mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const deal = (await shelf()).transaction(store, mode),
    ask = f(deal.objectStore(store));
  return new Promise((ok, no) => {
    deal.oncomplete = () => ok(ask.result);
    deal.onerror = deal.onabort = () => no(deal.error);
  });
}

export async function keepFile(id: string, file: File) {
  try {
    await on("files", "readwrite", (s) => s.put(file, id));
    void navigator.storage?.persist?.();
  } catch {
    say(`${file.name} is too big to keep in this browser. It works until you close the tab`);
  }
}

/** The last work, with its files, or nothing. */
export async function unshelve(): Promise<Kept | undefined> {
  try {
    const kept = (await on("work", "readonly", (s) => s.get("now"))) as Kept | undefined;
    if (!kept) return undefined;
    const footage: Record<string, Footage> = {};
    for (const [id, about] of Object.entries(kept.footage)) {
      const file = (await on("files", "readonly", (s) => s.get(id))) as Blob | undefined;
      footage[id] = file ? { ...about, url: URL.createObjectURL(file) } : about;
    }
    return { ...kept, footage };
  } catch {
    return undefined; // A private window has no shelf.
  }
}

/** Writes the work down a moment after each change. */
export function shelve() {
  let timer = 0;
  const write = () => {
    const { name, project, notes, kept, footage } = get();
    void on("work", "readwrite", (s) =>
      s.put({ name, project, notes: notes.filter((n) => n.text), kept, footage } satisfies Kept, "now"),
    ).catch(() => {});
  };
  onWork(() => {
    clearTimeout(timer);
    timer = window.setTimeout(write, 400);
  });
  addEventListener("pagehide", write);
}

export async function clear() {
  await Promise.all([on("work", "readwrite", (s) => s.clear()), on("files", "readwrite", (s) => s.clear())]).catch(() => {});
}
