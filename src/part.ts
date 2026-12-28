import type { Command, Edit } from "../core/index.ts";
/** A transition leaves with the sounds that came with it. */
export const part = (edit: Edit, id: string): Command[] =>
  [
    { do: "remove", at: `transitions/${id}` },
    ...(edit.sounds ?? []).filter((s) => s.id.startsWith(`${id}-s`)).map((s) => ({ do: "remove", at: `sounds/${s.id}` })),
  ] as Command[];
