import assert from "node:assert/strict";
import { test } from "node:test";
import {
  apply,
  beats,
  captions,
  difference,
  heard,
  length,
  open,
  places,
  settle,
  shownAt,
  silences,
  sourceAt,
  trim,
  undo,
  upFor,
  type Command,
  type Edit,
  type Project,
  type Word,
} from "../core/index.ts";

const shot = (id: string, from: number, to: number, more = {}) => ({ id, source: "a", in: from, out: to, ...more });
const base = (more: Partial<Edit> = {}): Edit => ({
  version: 1,
  canvas: { w: 1920, h: 1080, fps: 25 },
  sources: { a: { kind: "video", path: "a.mp4", ms: 20000 }, song: { kind: "audio", path: "s.mp3", ms: 60000 } },
  clips: [shot("one", 1000, 3000), shot("two", 5000, 7000), shot("three", 9000, 11000)],
  ...more,
});
const project = (edit: Edit): Project => {
  const r = open(edit);
  assert.ok(r.ok, r.ok ? "" : r.error.message);
  return r.project;
};
const you = { kind: "person", id: "you" } as const,
  claude = { kind: "agent", id: "claude" } as const;
const change = (p: Project, id: string, by: typeof you | typeof claude, commands: Command[], basedOn = p.rev) =>
  apply(p, { id, by, basedOn, why: id, commands });
const ok = (r: ReturnType<typeof apply>): Project => {
  assert.ok(r.ok, r.ok ? "" : r.error.message);
  return r.project;
};

test("the example project opens, and nonsense is refused by name", () => {
  project(base());
  const bad = open(base({ clips: [shot("one", 0, 99999)] }));
  assert.ok(!bad.ok && /clips\/one ends at 99999/.test(bad.error.message));
  const odd = open({ ...base(), titles: [{ id: "t", at: 0, ms: 500, params: { text: "x", colour: "red" } }] });
  assert.ok(!odd.ok && /titles\/t/.test(odd.error.message) && /colour/.test(odd.error.message));
  assert.ok(!open(base({ sources: { a: { kind: "video", path: "../secret.mp4", ms: 20000 } } })).ok);
});

test("a ramp and its inverse agree", () => {
  const c = {
    in: 1000,
    out: 5000,
    speed: [
      [0, 1],
      [0.4, 0.25],
      [1, 3],
    ] as [number, number][],
  };
  for (const t of [1000, 1700, 2600, 4000, 4999]) assert.ok(Math.abs(sourceAt(c, shownAt(c, t)) - t) < 0.5);
  assert.ok(Math.abs(sourceAt(c, upFor(c)) - 5000) < 0.01);
});

test("every cut leaves an edit that opens, and its difference makes the same edit", () => {
  const e = base({
    titles: [{ id: "t", at: 2100, ms: 500, params: { text: "hi" } }],
    sounds: [{ id: "s", sound: "boom-1", at: 4000 }],
    transitions: [{ id: "x", after: "one", transition: "fade", ms: 400, params: {} }],
  });
  for (const cut of [
    { do: "split", at: 1000 },
    { do: "remove", from: 500, to: 2500 },
    { do: "insert", at: 2000, source: "a", in: 0, out: 800 },
    { do: "insert", at: 2600, source: "a", in: 0, out: 800 },
    { do: "ripple", clip: "two", edge: "in", by_ms: 400 },
    { do: "ripple", clip: "one", edge: "out", by_ms: 1000 },
    { do: "roll", at: 2000, by_ms: -400 },
    { do: "slip", clip: "two", by_ms: 333 },
    { do: "slide", clip: "two", by_ms: 280 },
  ] as const) {
    const next = trim(e, [cut]).edit,
      made = ok(change(project(e), "c", you, difference(e, next)));
    assert.deepEqual(made.edit, project(next).edit, cut.do);
    assert.deepEqual(ok(undo(made, you, "u", { change: "c" })).edit, project(e).edit, `undo ${cut.do}`);
  }
});

test("a roll moves the cut nearest to the moment", () => {
  const e = base({ clips: [shot("one", 1000, 3000), shot("mid", 5000, 5400), shot("three", 9000, 11000)] });
  assert.deepEqual(
    trim(e, [{ do: "roll", at: 2390, by_ms: 200 }]).edit.clips.map((c) => [c.in, c.out]),
    [
      [1000, 3000],
      [5000, 5600],
      [9200, 11000],
    ],
  );
});

test("titles and sounds stay on their moments when something before them goes", () => {
  const e = base({ titles: [{ id: "t", at: 2500, ms: 500, params: { text: "hi" } }], sounds: [{ id: "s", sound: "boom-1", at: 4000 }] }),
    next = trim(e, [{ do: "remove", from: 400, to: 1000 }]).edit;
  assert.equal(next.titles![0]!.at, 1900);
  assert.equal(next.sounds![0]!.at, 3400);
  assert.equal(length(next), 5400);
});

test("a cut in the middle of a move starts at the value it had", () => {
  const next = trim(
    base({
      clips: [
        shot("one", 0, 4000, {
          keys: {
            scale: [
              [0, 1],
              [4000, 2, "linear"],
            ],
          },
        }),
      ],
    }),
    [{ do: "split", at: 2000 }],
  ).edit;
  assert.deepEqual(next.clips[1]!.keys!.scale![0], [0, 1.5]);
});

test("an agent has to have seen what it changes, and a person's edit survives an undo of the agent's", () => {
  let p = project(base());
  p = ok(change(p, "a1", claude, [{ do: "set", at: "clips/one", values: { speed: 2, gain_db: -6 } }]));
  p = ok(change(p, "y1", you, [{ do: "set", at: "clips/one", values: { gain_db: 0 } }]));
  const late = change(p, "a2", claude, [{ do: "set", at: "clips/one", values: { speed: 1 } }], 1);
  assert.ok(!late.ok && late.error.code === "changed_since");
  const back = undo(p, you, "u1", { change: "a1" });
  assert.ok(!back.ok && back.error.code === "would_undo_others");
  p = ok(undo(p, you, "u2", { change: "y1" }));
  assert.equal(ok(undo(p, you, "u3", { change: "a1" })).edit.clips[0]!.speed, undefined);
});

test("moved shots come back as moves", () => {
  const e = base(),
    next = { ...e, clips: [e.clips[2]!, e.clips[0]!, e.clips[1]!] };
  assert.deepEqual(
    ok(change(project(e), "m", you, difference(e, next))).edit.clips.map((c) => c.id),
    ["three", "one", "two"],
  );
});

const words: Word[] = [
  ["So", 1100, 1300],
  ["um", 1500, 1700],
  ["this", 2500, 2700],
  ["works.", 2750, 3000],
  ["Really", 5200, 5500],
  ["well", 5550, 5900],
];
test("captions are timed to the words and never overlap", () => {
  const e = base(),
    caps = captions(e, { a: words });
  assert.deepEqual(
    caps.map((c) => c.params.text),
    ["So um", "this works.", "Really well"],
  );
  for (const [i, c] of caps.entries()) if (caps[i + 1]) assert.ok(c.at + c.ms <= caps[i + 1]!.at);
  project({ ...e, titles: caps });
});
test("silences and ums go, and every other word stays", () => {
  const e = base({ clips: [shot("one", 1000, 7000)] }),
    next = trim(e, silences(e, { a: words })).edit,
    said = heard(next, { a: words }).map((w) => w.text);
  assert.deepEqual(said, ["So", "this", "works.", "Really", "well"]);
  assert.ok(length(next) < 2700 && length(next) > 1700, `${length(next)}`);
  for (const [i, c] of next.clips.entries())
    for (const [w, a, b] of words)
      if (w !== "um" && (a + b) / 2 > c.in && (a + b) / 2 < c.out)
        assert.ok(a >= c.in - 1 && b <= c.out + 1, `${w} is cut into by shot ${i}`);
  assert.equal(places(next).length, next.clips.length);
});

test("finds the beat of a click track, also when it doesn't start on it", () => {
  for (const bpm of [84, 120, 143]) {
    const rate = 11025,
      wave = new Float32Array(rate * 24),
      gap = 60 / bpm;
    for (let i = 0; i * gap + 0.37 < 24; i++)
      for (let j = 0; j < 900; j++)
        wave[Math.floor((i * gap + 0.37) * rate) + j] = Math.exp(-j / 200) * Math.sin(j * (i % 4 ? 0.9 : 0.05)) * 0.8;
    for (let i = 0; i < wave.length; i++) wave[i]! += Math.sin(i * 0.031) * 0.02;
    const got = beats(wave, rate)!;
    assert.ok(Math.abs(got.bpm - bpm) < 1.5, `${bpm}: ${got.bpm}`);
    const off = got.beats.slice(2, -2).map((b) => {
      const x = (b.t / 1000 - 0.37) / gap;
      return Math.abs(x - Math.round(x)) * gap * 1000;
    });
    assert.ok(Math.max(...off) < 45, `${bpm}: ${Math.max(...off)} ms off`);
  }
  assert.equal(beats(new Float32Array(11025 * 10), 11025), undefined);
});

test("a word the model stretched over a silence goes back to where it is heard", () => {
  const loud = Array.from({ length: 600 }, (_, i) => ((i >= 50 && i < 200) || (i >= 540 && i < 600) ? 0.5 : 0.001));
  const got = settle(
    [
      ["Americans", 1500, 2000],
      ["ask", 2180, 5680],
      ["you", 3000, 3400],
    ],
    loud,
  );
  assert.deepEqual(
    got.map((w) => w[0]),
    ["Americans", "ask"],
  );
  assert.ok(Math.abs(got[1]![1] - 5400) <= 20 && got[1]![2] <= 5680);
});
