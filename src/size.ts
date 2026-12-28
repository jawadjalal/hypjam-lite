// How much room the window gives. Wide shows every panel, an upright tablet puts them under the timeline, one on its side shows one at a time beside the picture, and a phone one at a time under it.
import { useSyncExternalStore } from "react";

export type Size = "wide" | "tall" | "tablet" | "phone";
const at =
  typeof matchMedia === "undefined"
    ? undefined
    : {
        phone: matchMedia("(max-width: 699px)"),
        tall: matchMedia("(max-width: 999px) and (min-height: 960px)"),
        tablet: matchMedia("(max-width: 999px)"),
      };
export const sizeNow = (): Size => (at?.phone.matches ? "phone" : at?.tall.matches ? "tall" : at?.tablet.matches ? "tablet" : "wide");
/** Whether it is worked with fingers. */
export const touch = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
/** Whether the settings always have their place. */
export const roomy = (s: Size) => s === "wide" || s === "tall";
export const gutterOf = () => (sizeNow() === "phone" ? 40 : 108);
const heard = (tell: () => void) => {
  const all = Object.values(at ?? {});
  all.forEach((m) => m.addEventListener("change", tell));
  return () => all.forEach((m) => m.removeEventListener("change", tell));
};
export const useSize = () => useSyncExternalStore(heard, sizeNow, sizeNow);
