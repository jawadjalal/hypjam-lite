// Says what a button does, and its key, when the pointer rests on it. It reads the button's own title, written as "Split  S".
import { useEffect, useRef, useState } from "react";
import { touch } from "./size.ts";

interface Tip {
  x: number;
  y: number;
  under: boolean;
  text: string;
  key: string | undefined;
}
export function Tips() {
  const [tip, show] = useState<Tip>(),
    box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (touch) return;
    let timer = 0,
      on: HTMLElement | undefined,
      // The next tip comes at once while you go along a row of buttons.
      warm = 0;
    const leave = () => {
      clearTimeout(timer);
      if (on?.dataset.tip && !on.title) on.title = on.dataset.tip;
      if (on) warm = performance.now();
      on = undefined;
      show(undefined);
    };
    const over = (e: PointerEvent) => {
      const el = (e.target as Element).closest?.<HTMLElement>(".editor button[title], .editor button[data-tip]") ?? undefined;
      if (el === on) return;
      leave();
      if (!el || e.buttons) return;
      on = el;
      if (el.title) el.dataset.tip = el.title;
      el.removeAttribute("title");
      const [text, key] = el.dataset.tip!.split("  ");
      timer = window.setTimeout(
        () => {
          const b = el.getBoundingClientRect(),
            under = b.top < 60;
          show({ x: b.left + b.width / 2, y: under ? b.bottom + 8 : b.top - 8, under, text: text!, key });
        },
        performance.now() - warm < 300 ? 0 : 420,
      );
    };
    addEventListener("pointerover", over);
    addEventListener("pointerdown", leave, true);
    addEventListener("keydown", leave, true);
    addEventListener("blur", leave);
    return () => {
      leave();
      removeEventListener("pointerover", over);
      removeEventListener("pointerdown", leave, true);
      removeEventListener("keydown", leave, true);
      removeEventListener("blur", leave);
    };
  }, []);
  // It never leaves the window.
  useEffect(() => {
    const b = box.current;
    if (!b || !tip) return;
    const half = b.offsetWidth / 2;
    b.style.left = `${Math.max(half + 8, Math.min(innerWidth - half - 8, tip.x))}px`;
  }, [tip]);
  return tip ? (
    <div className="tip" ref={box} role="tooltip" data-under={tip.under} style={{ left: tip.x, top: tip.y }}>
      {tip.text}
      {tip.key && <kbd>{tip.key}</kbd>}
    </div>
  ) : null;
}
