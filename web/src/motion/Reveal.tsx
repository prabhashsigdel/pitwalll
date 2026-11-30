// Panels in a section stagger in once when the section's content first mounts:
// short and quick, so the page settles fast. Nothing runs again until a remount.

import { useRef, type ReactNode } from "react";
import { gsap, useGSAP } from "./gsap";
import { DURATION, EASE } from "./presets";
import { useReducedMotion } from "./useReducedMotion";

const TARGETS = ".panel, [data-reveal]";

export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const scope = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      if (reduced) return;
      const items = gsap.utils.toArray<HTMLElement>(TARGETS, scope.current);
      if (items.length === 0) return;
      gsap.from(items, { y: 10, autoAlpha: 0, duration: DURATION.base * 0.7, ease: EASE.out, stagger: { each: 0.05, amount: 0.3 }, clearProps: "transform,opacity,visibility" });
    },
    { scope, dependencies: [] }, // mount only
  );

  return <div ref={scope} className={className}>{children}</div>;
}
