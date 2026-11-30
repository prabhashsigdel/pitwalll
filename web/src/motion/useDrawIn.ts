// SVG strokes (grid lines, connectors) draw themselves in once when the chart mounts.

import type { RefObject } from "react";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { gsap, useGSAP } from "./gsap";
import { DURATION, EASE } from "./presets";
import { useReducedMotion } from "./useReducedMotion";

gsap.registerPlugin(DrawSVGPlugin);

export function useDrawIn(scope: RefObject<SVGSVGElement | null>, selector = "[data-draw]") {
  const reduced = useReducedMotion();
  useGSAP(
    () => {
      if (reduced) return;
      gsap.from(selector, { drawSVG: 0, duration: DURATION.slow * 0.6, ease: EASE.out, stagger: 0.03 });
    },
    { scope, dependencies: [] },
  );
}
