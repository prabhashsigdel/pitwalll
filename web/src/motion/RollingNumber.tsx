// A number that rolls from the value it showed to the new one. GSAP writes the text node
// directly, so a change costs no React render; the first value is simply shown.

import { useRef } from "react";
import { gsap, useGSAP } from "./gsap";
import { DURATION, EASE } from "./presets";
import { useReducedMotion } from "./useReducedMotion";

export function RollingNumber({ value, format, className, duration = DURATION.base }: {
  value: number;
  format: (v: number) => string;
  className?: string;
  duration?: number;
}) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      const node = el.current;
      if (!node) return;
      const from = shown.current;
      if (from === null || reduced) {
        shown.current = value;
        node.textContent = format(value);
        return;
      }
      const o = { v: from };
      node.textContent = format(from); // React just wrote the final value; start from the shown one
      gsap.to(o, {
        v: value,
        duration,
        ease: EASE.out,
        onUpdate: () => {
          shown.current = o.v;
          node.textContent = format(o.v);
        },
      });
    },
    { dependencies: [value] },
  );

  return <span ref={el} className={className}>{format(value)}</span>;
}
