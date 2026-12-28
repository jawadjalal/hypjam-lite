// Where the end of a shot likes to land while you pull it: other cuts, the beat, the playhead, and the edges of words.
import { shownAt, type Edit, type Word } from "../core/index.ts";
import { reach } from "./paste.ts";
import { spans, type Span } from "./time.ts";

interface Target {
  by: number;
  at: number;
  label?: string;
}

/** Built once, before the preview moves the cuts. Then asked on every move of the hand. */
export function trimSnap(
  edit: Edit,
  shot: Span,
  edge: "in" | "out",
  beats: readonly { t: number }[],
  head: number,
  words: readonly Word[] = [],
) {
  const all = spans(edit),
    frame = 1000 / edit.canvas.fps,
    at = edge === "in" ? shot.start : shot.end,
    near = all[all.indexOf(shot) + (edge === "in" ? -1 : 1)],
    from = edit.music?.in ?? 0;
  const own = reach(edit, shot.clip.id, edge),
    other = near && reach(edit, near.clip.id, edge === "in" ? "out" : "in");
  const targets = (roll: boolean): Target[] => {
    const low = Math.max(own[0], roll && other ? other[0] : -Infinity),
      high = Math.min(own[1], roll && other ? other[1] : Infinity),
      fixed = edge === "in" && !roll,
      out: Target[] = [];
    // Pulling the start leaves the cut where it is and moves the end of the shot, so that is what lands on the beat.
    const add = (by: number, spot: number, label?: string) => {
      if (by && by >= low - 1e-6 && by <= high + 1e-6) out.push({ by: Math.round(by / frame) * frame, at: fixed ? at : spot, label });
    };
    add(head - at, head);
    if (!fixed) for (const s of all) for (const t of [s.start, s.end]) add(t - at, t);
    for (const b of beats) add(fixed ? shot.end - (b.t - from) : b.t - from - at, b.t - from, "On the beat");
    if (!Array.isArray(shot.clip.speed))
      for (const [, a, b] of words) {
        const t = shot.start + shownAt(shot.clip, edge === "in" ? a : b),
          by = t - at;
        // The whole first consonant and the whole last one stay in.
        add((edge === "in" ? Math.floor(by / frame) : Math.ceil(by / frame)) * frame, t, edge === "in" ? "Word start" : "Word end");
      }
    return out;
  };
  const ripple = targets(false),
    rolled = targets(true);
  return (want: number, px: number, keys: Pick<PointerEvent, "altKey" | "shiftKey">, enabled: boolean): Target | undefined => {
    if (!enabled || keys.shiftKey) return undefined;
    let best: Target | undefined,
      far = 7 / px;
    for (const t of keys.altKey ? rolled : ripple) {
      const d = Math.abs(t.by - want);
      if (d < far) {
        best = t;
        far = d;
      }
    }
    return best;
  };
}
