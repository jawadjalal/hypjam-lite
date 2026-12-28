// The right side: the settings of what is picked, by hand.
import { Inspector } from "./Inspector.tsx";
import { use } from "./store.ts";

export function Side() {
  // The page is named after what it sets, so it never needs a second heading.
  const thing = use((s) =>
    s.note && s.notes.some((n) => n.id === s.note && n.text)
      ? "Note"
      : s.also.length
        ? "Together"
        : ((
            { clips: "Shot", over: "Shot on top", titles: "Title", sounds: "Sound", transitions: "Transition", music: "Music" } as Record<
              string,
              string
            >
          )[s.sel?.split("/")[0] ?? ""] ?? "Film"),
  );
  return (
    <aside className="side" aria-label="Settings">
      <div className="tabs">
        <h2>{thing}</h2>
      </div>
      <Inspector />
    </aside>
  );
}
