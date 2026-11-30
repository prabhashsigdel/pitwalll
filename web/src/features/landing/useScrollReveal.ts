// Landing scroll reveals, each played once as it comes into view:
//   [data-reveal-words]  words rise out of a mask (story and finale headings). SplitText rewrites
//                        the text, so these headings must be static: no values from the API inside
//   [data-reveal-fade]   fades up a little (body copy)
// Built after the pinned story timelines (parent effects run after children's), so every
// start position is measured with the pin spacers already in place.

import type { RefObject } from "react";
import { padMasks } from "../../motion/padMasks";
import { useReducedMotion } from "../../motion/useReducedMotion";
import { gsap, SplitText, useGSAP } from "./motion";

export function useScrollReveal(scope: RefObject<HTMLElement | null>) {
  const reduced = useReducedMotion();
  useGSAP(
    () => {
      if (reduced) return;
      gsap.utils.toArray<HTMLElement>("[data-reveal-words]").forEach((el) => {
        const split = SplitText.create(el, { type: "words", mask: "words" });
        padMasks(split.masks);
        gsap.from(split.words, {
          yPercent: 110,
          duration: 0.9,
          ease: "expo.out",
          stagger: 0.06,
          scrollTrigger: { trigger: el, start: "top 85%", once: true },
          onComplete: () => split.revert(),
        });
      });
      gsap.utils.toArray<HTMLElement>("[data-reveal-fade]").forEach((el) => {
        gsap.from(el, {
          autoAlpha: 0,
          y: 18,
          duration: 0.9,
          ease: "expo.out",
          delay: 0.15,
          scrollTrigger: { trigger: el, start: "top 88%", once: true },
        });
      });
    },
    { scope, dependencies: [reduced] },
  );
}
