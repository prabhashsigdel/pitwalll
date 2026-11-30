// GSAP plugins used only by the landing page, registered once when its chunk loads.
// Dashboard pages never import this module, so they never download these plugins.

import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { Flip } from "gsap/Flip";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { gsap, useGSAP } from "../../motion/gsap";

gsap.registerPlugin(DrawSVGPlugin, Flip, MotionPathPlugin, ScrambleTextPlugin, ScrollTrigger, SplitText);

export { Flip, gsap, ScrollTrigger, SplitText, useGSAP };
