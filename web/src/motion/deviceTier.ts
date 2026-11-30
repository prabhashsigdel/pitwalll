// Rough device capability check, used to decide whether heavy effects (the WebGL shader
// hero) run at all. "low" gets the static fallback. Measured once per page load.
// Reduced motion is NOT part of this: it can change while the page is open, so callers
// check useReducedMotion() alongside the tier.

export type DeviceTier = "high" | "low";

const MIN_CORES = 4;
const MIN_MEMORY_GB = 4;

interface NavigatorHints {
  deviceMemory?: number; // Chromium only
  connection?: { saveData?: boolean };
}

function hasWebGL2(): boolean {
  try {
    return document.createElement("canvas").getContext("webgl2") !== null;
  } catch {
    return false;
  }
}

function measure(): DeviceTier {
  const nav = navigator as Navigator & NavigatorHints;
  if (nav.connection?.saveData) return "low";
  if ((nav.hardwareConcurrency ?? MIN_CORES) < MIN_CORES) return "low";
  if ((nav.deviceMemory ?? MIN_MEMORY_GB) < MIN_MEMORY_GB) return "low";
  return hasWebGL2() ? "high" : "low";
}

let cached: DeviceTier | null = null;

/** "high" when the device can afford the WebGL hero; otherwise "low". */
export function deviceTier(): DeviceTier {
  cached ??= measure();
  return cached;
}
