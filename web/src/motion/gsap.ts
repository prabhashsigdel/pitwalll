// GSAP setup shared by every page: core + the React hook, and the house easing.
// Plugins (Flip, ScrambleText, DrawSVG, SplitText, ScrollTrigger) are registered by the
// feature that uses them, so a page only downloads the plugins it needs.
// Imported once from main.tsx for its side effect.

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { DURATION, EASE } from "./presets";

gsap.registerPlugin(useGSAP);
gsap.defaults({ ease: EASE.out, duration: DURATION.base });

export { gsap, useGSAP };
