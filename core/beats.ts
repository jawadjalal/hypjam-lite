// Finds the beat of a song from its sound alone. Runs in the browser and in Node.
// Onsets first (where the sound suddenly gets louder), then the tempo that fits them, then the one row of beats that fits both.
export interface Beat {
  t: number;
  /** the first of a bar, as far as the bass says */ strong: boolean;
}

/** How loud it is, 100 times a second, from 0 to 1. For drawing. */
export function peaks(wave: Float32Array, rate: number, per = 100): number[] {
  const each = rate / per,
    out: number[] = [];
  for (let i = 0; i < wave.length; i += each) {
    let top = 0;
    for (let j = Math.floor(i); j < Math.min(wave.length, i + each); j++) top = Math.max(top, Math.abs(wave[j]!));
    out.push(Math.round(top * 1000) / 1000);
  }
  return out;
}

export function beats(wave: Float32Array, rate: number): { bpm: number; beats: Beat[] } | undefined {
  const step = Math.round(rate / 100),
    hop = (step / rate) * 1000,
    n = Math.floor(wave.length / step);
  if (n < 400) return undefined; // under four seconds says nothing about a tempo
  // Three bands with two one-pole filters: bass, voice and cymbals each get a say, or a loud bass hides everything.
  const bands = [new Float32Array(n), new Float32Array(n), new Float32Array(n)],
    a = 1 - Math.exp((-2 * Math.PI * 160) / rate),
    b = 1 - Math.exp((-2 * Math.PI * 2200) / rate);
  let low = 0,
    mid = 0;
  for (let i = 0; i < n; i++) {
    let x = 0,
      y = 0,
      z = 0;
    for (let j = i * step; j < (i + 1) * step; j++) {
      const v = wave[j]!;
      low += a * (v - low);
      mid += b * (v - mid);
      x += low * low;
      y += (mid - low) ** 2;
      z += (v - mid) ** 2;
    }
    bands[0]![i] = Math.log1p(1000 * Math.sqrt(x / step));
    bands[1]![i] = Math.log1p(1000 * Math.sqrt(y / step));
    bands[2]![i] = Math.log1p(1000 * Math.sqrt(z / step));
  }
  const rise = (e: Float32Array, i: number) => Math.max(0, e[i]! - (i > 1 ? (e[i - 1]! + e[i - 2]!) / 2 : e[i]!));
  const raw = Float32Array.from({ length: n }, (_, i) => bands.reduce((s, e) => s + rise(e, i), 0)),
    bass = Float32Array.from({ length: n }, (_, i) => rise(bands[0]!, i));
  // Against its own surroundings, so a quiet verse counts as much as a loud chorus.
  const on = new Float32Array(n),
    wide = 80;
  let sum = 0,
    square = 0,
    count = 0;
  for (let i = -wide; i < n; i++) {
    if (i + wide < n) {
      sum += raw[i + wide]!;
      square += raw[i + wide]! ** 2;
      count++;
    }
    if (i - wide - 1 >= 0) {
      sum -= raw[i - wide - 1]!;
      square -= raw[i - wide - 1]! ** 2;
      count--;
    }
    if (i >= 0) on[i] = Math.max(0, (raw[i]! - sum / count) / (Math.sqrt(Math.max(1e-9, square / count - (sum / count) ** 2)) + 0.05));
  }
  let best = 0,
    period = 0;
  for (let lag = 30; lag <= 110; lag++) {
    // 55 to 200 beats a minute
    let hit = 0;
    for (const [k, w] of [
      [1, 1],
      [2, 0.6],
      [4, 0.4],
    ] as const) {
      let s = 0;
      for (let i = lag * k; i < n; i++)
        s += Math.min(4, on[i]!) * Math.min(4, Math.max(on[i - lag * k]!, on[i - lag * k - 1] ?? 0, on[i - lag * k + 1] ?? 0));
      hit += (w * s) / Math.max(1, n - lag * k);
    }
    hit *= Math.exp(-0.5 * (Math.log2(lag / 50) / 0.9) ** 2); // people hear tempos near 120 first
    if (hit > best) {
      best = hit;
      period = lag;
    }
  }
  if (!period || best < 0.05) return undefined;
  // The row of beats that lands on the most onsets while keeping the tempo.
  const score = new Float32Array(n),
    from = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let top = 0,
      at = -1;
    for (let j = Math.max(0, i - 2 * period); j <= i - Math.floor(period / 2); j++) {
      const s = score[j]! - 60 * Math.log((i - j) / period) ** 2;
      if (s > top) {
        top = s;
        at = j;
      }
    }
    score[i] = Math.min(6, on[i]!) + top;
    from[i] = at;
  }
  let end = n - 1;
  for (let i = Math.max(0, n - 2 * period); i < n; i++) if (score[i]! > score[end]!) end = i;
  const found: number[] = [];
  for (let i = end; i >= 0; i = from[i]!) found.unshift(i);
  if (found.length < 4) return undefined;
  // The row keeps the tempo, so a beat can sit a few hundredths beside the hit it stands for. Put it on the hit.
  for (const [k, f] of found.entries())
    for (let i = Math.max(0, f - 6); i <= Math.min(n - 1, f + 6); i++) if (on[i]! > 1.5 && on[i]! > on[found[k]!]!) found[k] = i;
  const bar = [0, 1, 2, 3].map((k) =>
      found.reduce((s, f, i) => s + (i % 4 === k ? Math.max(bass[f]!, bass[f - 1] ?? 0, bass[f + 1] ?? 0) : 0), 0),
    ),
    first = bar.indexOf(Math.max(...bar));
  const gaps = found
      .slice(1)
      .map((f, i) => f - found[i]!)
      .sort((x, y) => x - y),
    middle = gaps.slice(Math.floor(gaps.length / 4), Math.ceil((gaps.length * 3) / 4));
  return {
    bpm: Math.round((60000 / hop / (middle.reduce((s, g) => s + g, 0) / middle.length)) * 10) / 10,
    beats: found.map((f, i) => ({ t: Math.round(f * hop), strong: i % 4 === first })),
  };
}
