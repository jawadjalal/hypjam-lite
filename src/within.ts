/** The part of a long timeline that is mounted, in track pixels. */
export type Stretch = { a: number; b: number };

/** The screen from scrollLeft, with one screen of margin on each side. The gutter is the labels before the track. */
export function around(scrollLeft: number, screen: number, gutter: number): Stretch {
  const a = scrollLeft - gutter;
  return { a: a - screen, b: a + 2 * screen };
}

/** Whether an item that starts at left and is width wide lies anywhere in the stretch. */
export function overlaps(view: Stretch, left: number, width: number): boolean {
  return left < view.b && left + width > view.a;
}

/** True once an edge has moved more than half the margin, so scrolling does not set state on every pixel. */
export function moved(from: Stretch, to: Stretch, screen: number): boolean {
  return Math.abs(to.a - from.a) > screen / 2 || Math.abs(to.b - from.b) > screen / 2;
}
