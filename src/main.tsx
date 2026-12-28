import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { EMPTY } from "./empty.ts";
import { hello, inRoom, join, type Whole } from "./live.ts";
import type { Move } from "./picture.ts";
import { shelve, unshelve } from "./shelf.ts";
import type { Hit } from "./sound.ts";
import { headless } from "./stills.ts";
import { opened, start } from "./store.ts";
import "./app.css";

const json = async <T,>(f: string): Promise<T> => (await fetch(f)).json() as Promise<T>;

async function boot() {
  const [pack, moves] = await Promise.all([json<Record<string, Hit>>("./pack/sounds.json"), json<Move[]>("./pack/transitions.json")]);
  if (inRoom()) {
    const [room, whole] = await Promise.all([hello(), json<Whole>("./api/project")]);
    start({ name: room.name, room, pack, moves, ...whole });
  } else {
    const kept = await unshelve();
    start({ name: "Untitled", footage: {}, pack, moves, project: opened(EMPTY), ...kept });
  }
  if (inRoom() && location.search === "?headless") return headless();
  createRoot(document.getElementById("app")!).render(<App />);
  if (inRoom()) join();
  else shelve();
}
boot().catch((e) => {
  document.getElementById("app")!.textContent = `This project didn't open. ${(e as Error).message}`;
});
