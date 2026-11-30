// SplitText masks clip at the word / line box, which shaves the overhang off italic glyphs
// (the R of "SIMULATOR", the Y of "STRATEGY") and, with the display face's tight line
// height, accents above capitals (the tilde of SÃO). Pad each mask out on every side and
// pull the spacing back in.

import { gsap } from "gsap";

export function padMasks(masks: Element[]): void {
  gsap.set(masks, {
    paddingTop: "0.2em", marginTop: "-0.2em", paddingBottom: "0.1em", marginBottom: "-0.1em",
    paddingLeft: "0.08em", marginLeft: "-0.08em", paddingRight: "0.14em", marginRight: "-0.14em",
  });
}
