// The OS "reduce motion" setting, live: flipping it updates every component that reads it.
// When true, GSAP effects jump to their end state (or are skipped) instead of animating.

import { useSyncExternalStore } from "react";
import { REDUCED_MOTION_QUERY } from "./presets";

function query(): MediaQueryList | null {
  return typeof window !== "undefined" && "matchMedia" in window ? window.matchMedia(REDUCED_MOTION_QUERY) : null;
}

function subscribe(onChange: () => void): () => void {
  const mq = query();
  mq?.addEventListener("change", onChange);
  return () => mq?.removeEventListener("change", onChange);
}

/** Non-hook version for code outside React (chart options, one-off tweens). */
export function prefersReducedMotion(): boolean {
  return query()?.matches ?? false;
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
