// A pinned story section: the section's [data-pin] child sticks to the viewport while a
// scrubbed timeline plays across `length` of scroll. The markup is authored in its final
// state; timelines only animate *from* something, so reduced motion simply skips them.

import type { RefObject } from "react";
import { useReducedMotion } from "../../motion/useReducedMotion";
import { gsap, useGSAP } from "./motion";

export function useStoryTimeline(
  scope: RefObject<HTMLElement | null>,
  build: (tl: gsap.core.Timeline) => void,
  length = "+=160%",
) {
  const reduced = useReducedMotion();
  useGSAP(
    () => {
      const section = scope.current;
      if (reduced || !section) return;
      const tl = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: {
          trigger: section,
          pin: section.querySelector<HTMLElement>("[data-pin]"),
          start: "top top",
          end: length,
          scrub: 0.6,
        },
      });
      build(tl);
    },
    { scope, dependencies: [reduced] },
  );
}
