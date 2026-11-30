// Las Vegas Strip Circuit, traced by hand from the official track map (direction of travel:
// start/finish on the right, up to T1, west along the back straight, the T7-T9 kink, down the
// left side, then the long Strip straight back east). Used by the hero, the HUD mini map
// and the replay teaser until real outlines come from position data (phase 3).

export const TRACK_VIEWBOX = { x: 0, y: 0, w: 720, h: 410 };
export const TRACK_VIEWBOX_ATTR = `${TRACK_VIEWBOX.x} ${TRACK_VIEWBOX.y} ${TRACK_VIEWBOX.w} ${TRACK_VIEWBOX.h}`;

export const TRACK =
  "M668 92 " +
  "C652 62 628 26 612 18 C598 11 586 22 589 38 " + // T1-T2
  "C592 56 612 76 610 93 C608 108 596 113 576 113 " + // T3-T4
  "L270 122 C263 122 262 116 262 106 L262 72 " + // back straight, T5
  "C262 46 256 26 246 17 C228 9 207 13 199 20 " + // T6-T7
  "C193 27 181 34 173 27 C166 19 156 14 152 23 " + // T8-T9
  "L150 158 C148 171 136 179 120 185 " + // left side, T10
  "C88 197 62 209 53 226 L39 266 C37 275 44 281 56 287 " + // T11-T12
  "L208 361 C228 371 252 376 282 376 " + // T13
  "L620 378 C638 378 647 370 652 360 L661 349 " + // the Strip, T14-T15
  "C668 341 670 331 670 318 L670 104 C670 99 670 95 668 92 Z"; // T16-T17

/** Start / finish line across the main straight. */
export const START_LINE = { x1: 656, x2: 684, y: 122 };

/** Sector labels, placed just off the track. */
export const SECTORS = [
  { label: "S1", x: 420, y: 104 },
  { label: "S2", x: 114, y: 110 },
  { label: "S3", x: 440, y: 400 },
] as const;
