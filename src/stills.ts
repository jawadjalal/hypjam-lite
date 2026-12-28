// The page without a window: the program on your computer opens it to look at the film or to make it.
import { film } from "./film.ts";
import { fontsOf } from "./fonts.ts";
import type { Whole } from "./live.ts";
import { Player } from "./player.ts";
import { get, set } from "./store.ts";
import { timecode, total } from "./time.ts";

const fetchAll = async () => {
  const w = (await (await fetch("./api/project")).json()) as Whole;
  set({ project: w.project, footage: w.footage });
  await fontsOf(w.project.edit);
};

export function headless() {
  const canvas = () => document.body.appendChild(document.createElement("canvas")),
    player = new Player(canvas(), canvas());
  const work = {
    /** Several moments of the film side by side, with the time under each. */
    async sheet(at: number[], across: number, wide: number): Promise<string> {
      await fetchAll();
      const { edit } = get().project,
        { w, h, fps } = edit.canvas,
        tall = Math.round((wide * h) / w),
        foot = 22,
        gap = 6,
        back = player.hold(wide, tall);
      const out = document.createElement("canvas"),
        pen = out.getContext("2d", { alpha: false })!;
      out.width = Math.min(across, at.length) * (wide + gap) - gap;
      out.height = Math.ceil(at.length / across) * (tall + foot);
      pen.fillStyle = "#111";
      pen.fillRect(0, 0, out.width, out.height);
      pen.font = '13px "Geist Variable", sans-serif';
      try {
        for (const [i, ms] of at.entries()) {
          const x = (i % across) * (wide + gap),
            y = Math.floor(i / across) * (tall + foot);
          for (const c of await player.at(Math.max(0, Math.min(total(edit) - 2, ms)))) pen.drawImage(c, x, y, wide, tall);
          pen.fillStyle = "#ddd";
          pen.fillText(`${Math.round(ms)} ms   ${timecode(ms, fps).join("")}`, x + 4, y + tall + 15);
        }
      } finally {
        back();
      }
      return out.toDataURL("image/jpeg", 0.85);
    },
    /** Makes the whole film and hands it to the program that asked. */
    async film(key: string): Promise<void> {
      await fetchAll();
      const made = await film(player);
      const r = await fetch(`./api/made?key=${key}`, { method: "POST", body: made! });
      if (!r.ok) throw new Error("The finished film could not be handed over");
    },
    done: () => get().recording ?? 1,
  };
  Object.assign(window, { hypjam: work });
}
