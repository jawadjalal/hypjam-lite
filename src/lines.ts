/** Which words go on which line: as few lines as fit in `most`, then as even as they get. Every row in is a line the person started; each word is how wide it is. */
export function broken(rows: number[][], gap: number, most: number): number[][] {
  const fit = (row: number[], room: number) => {
    const out: number[][] = [];
    let wide = 0;
    row.forEach((w, i) => {
      if (!out.length || wide + gap + w > room) {
        out.push([i]);
        wide = w;
      } else {
        out.at(-1)!.push(i);
        wide += gap + w;
      }
    });
    return out;
  };
  return rows.flatMap((row) => {
    let best = fit(row, most),
      low = Math.max(0, ...row),
      high = most;
    if (best.length > 1)
      for (const lines = best.length; high - low > 1;) {
        const mid = (low + high) / 2,
          now = fit(row, mid);
        if (now.length <= lines) {
          best = now;
          high = mid;
        } else low = mid;
      }
    return best.map((line) => line.map((i) => row[i]!));
  });
}

/** From one line to the next, in heights of the type. */
export const leading = (size: number, text: string) => {
  const big = Math.max(0, Math.min(1, (size - 32) / 80)),
    capitals = /\p{L}/u.test(text) && text === text.toUpperCase();
  return 1.28 - 0.26 * big - (capitals ? 0.06 * big : 0);
};
