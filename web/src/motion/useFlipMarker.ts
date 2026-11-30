// Slides a selection marker (tab highlight, selected-row bar) from its old spot to its new
// one with Flip. Call `capture()` right before the state change; the marker elements share
// a data-flip-id, so Flip pairs the unmounted old one with the newly mounted one.

import { useLayoutEffect, useRef } from "react";
import { Flip } from "gsap/Flip";
import { gsap } from "./gsap";
import { DURATION, EASE } from "./presets";
import { prefersReducedMotion } from "./useReducedMotion";

gsap.registerPlugin(Flip);

export function useFlipMarker(flipId: string, dep: unknown) {
  const state = useRef<Flip.FlipState | null>(null);

  useLayoutEffect(() => {
    const prev = state.current;
    state.current = null;
    if (!prev || prefersReducedMotion()) return;
    const target = document.querySelector(`[data-flip-id="${flipId}"]`);
    if (!target) return;
    const tween = Flip.from(prev, { targets: target, duration: DURATION.base * 0.8, ease: EASE.out, absolute: true });
    return () => {
      tween.kill();
    };
  }, [flipId, dep]);

  return () => {
    state.current = Flip.getState(`[data-flip-id="${flipId}"]`);
  };
}
