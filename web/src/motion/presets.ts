// Motion vocabulary: a few durations and eases used everywhere, so key moments feel related.
// Dashboard pages animate only on load, view changes and data changes (never in a loop).

/** Seconds. */
export const DURATION = {
  fast: 0.18, // hover / press feedback
  base: 0.45, // panel and value transitions
  slow: 0.9, // one-off reveals (headlines, circuit outline)
} as const;

export const EASE = {
  out: "power3.out", // same feel as the CSS --ease-out
  inOut: "power2.inOut",
  linear: "none", // replay playback: time must advance evenly
} as const;

/** Delay between items in a cascade, capped so long lists don't drag. */
export const STAGGER = { each: 0.035, amount: 0.6 } as const;

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
