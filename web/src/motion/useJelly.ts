// Jelly focus for a row or column of labels (the top bar's tabs, the race list): the focused
// label swells and the others spring aside to make room, the nearest first. React Bits
// JellyRadio's motion, on GSAP springs. Labels are the scope's [data-jelly] elements, in
// order; `active` is where it rests when nothing is hovered (-1: nowhere).

import { useLayoutEffect, type RefObject } from "react";
import { gsap, useGSAP } from "./gsap";
import { prefersReducedMotion } from "./useReducedMotion";

const JELLY = { swell: 0.12, barge: 4, stagger: 0.022 }; // focused growth, extra shove px, s per step

export function useJelly(scope: RefObject<HTMLElement | null>, active: number, axis: "x" | "y" = "x") {
  const { contextSafe } = useGSAP({ scope });
  const focus = contextSafe((at: number) => {
    const labels = gsap.utils.toArray<HTMLElement>("[data-jelly]", scope.current);
    if (prefersReducedMotion() || at < 0) {
      gsap.to(labels, { x: 0, y: 0, scale: 1, duration: 0.2, overwrite: true });
      return;
    }
    const size = axis === "x" ? labels[at]?.offsetWidth : labels[at]?.offsetHeight;
    const push = ((size ?? 0) * JELLY.swell) / 2 + JELLY.barge;
    labels.forEach((el, i) => {
      gsap.to(el, {
        [axis]: Math.sign(i - at) * push,
        scale: i === at ? 1 + JELLY.swell : 1,
        duration: 0.7,
        ease: "elastic.out(1, 0.6)",
        delay: Math.abs(i - at) * JELLY.stagger,
        overwrite: true,
      });
    });
  });
  useLayoutEffect(() => focus(active), [active]); // eslint-disable-line react-hooks/exhaustive-deps -- focus is a new function each render
  return { focus, rest: () => focus(active) };
}
