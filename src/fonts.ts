// The fonts titles are set in, fetched when a title first asks for one.
import type { Edit } from "../core/index.ts";

const FILES: Record<string, string> = {
  "bricolage grotesque": "BricolageGrotesque",
  inter: "InterVariable",
  "lilita one": "LilitaOne-Regular",
  "caveat brush": "CaveatBrush-Regular",
  anton: "Anton",
  archivo: "Archivo",
  geist: "Geist",
  "jetbrains mono": "JetBrainsMono",
};
/** Every font a title can be set in, by name. */
export const FONTS = ["Bricolage Grotesque", "Anton", "Archivo", "Caveat Brush", "Geist", "Inter", "JetBrains Mono", "Lilita One"];
const asked = new Map<string, Promise<void>>();
/** The font as a canvas names it. Until it is here, the nearest one on the computer stands in. */
export function font(name = "Bricolage Grotesque"): string {
  const file = FILES[name.toLowerCase()];
  if (file && !asked.has(file)) {
    const f = new FontFace(`lite ${file}`, `url("./pack/fonts/${file}.ttf")`, { weight: "100 900", stretch: "50% 200%" });
    asked.set(
      file,
      f.load().then(
        () => {
          document.fonts.add(f);
          document.fonts.dispatchEvent(new Event("loadingdone"));
        },
        () => {},
      ),
    );
  }
  return `${file ? `"lite ${file}", ` : ""}"Geist Variable", system-ui, sans-serif`;
}
/** Waits until every font of this edit is here. */
export async function fontsOf(edit: Edit) {
  for (const t of edit.titles ?? []) font(t.params.font);
  await Promise.all(asked.values());
}
