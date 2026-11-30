// Site-wide touch feedback, installed once in Layout and delegated from the document, so
// every control gets it without wiring each component:
//   - press: anything clickable dips on pointer down and springs back on release. The dip
//     scales with size (a small button dips ~5%, a wide row ~1%) so big things don't lurch.
//     Enter / Space on a focused control plays the same dip.
//   - ripple: buttons (and [data-ripple]) bloom a soft circle from the exact press point.
// Opt out with [data-no-press] (e.g. cards that Flip animates). Off under reduced motion.

import { useEffect } from "react";
import { gsap } from "./gsap";
import { prefersReducedMotion } from "./useReducedMotion";

const PRESSABLE = 'button, a[href], [role="tab"], summary, select, [data-press]';
const RIPPLES = "button:not([role=switch]), [data-ripple]";
const OPT_OUT = "[data-no-press]";

const DIP_PX = 6; // how far the edges move in, roughly, whatever the element's size
const MIN_DIP = 0.012;
const MAX_DIP = 0.05;

function target(e: Event): HTMLElement | null {
  const el = (e.target as Element | null)?.closest?.<HTMLElement>(PRESSABLE) ?? null;
  if (!el || el.closest(OPT_OUT) || el.matches(":disabled, [aria-disabled=true]")) return null;
  return el;
}

function dip(el: HTMLElement) {
  const amount = gsap.utils.clamp(MIN_DIP, MAX_DIP, DIP_PX / Math.max(el.offsetWidth, 1));
  gsap.to(el, { scale: 1 - amount, duration: 0.12, ease: "power2.out", overwrite: "auto" });
}

function release(el: HTMLElement) {
  gsap.to(el, { scale: 1, duration: 0.55, ease: "elastic.out(1, 0.45)", overwrite: "auto" });
}

/** A circle that blooms from the press point and fades as it grows; cleans itself up. */
function ripple(el: HTMLElement, x: number, y: number) {
  const box = el.getBoundingClientRect();
  const cx = x - box.left;
  const cy = y - box.top;
  const r = Math.hypot(Math.max(cx, box.width - cx), Math.max(cy, box.height - cy));
  if (getComputedStyle(el).position === "static") el.style.position = "relative";

  const clip = document.createElement("span");
  clip.setAttribute("aria-hidden", "true");
  clip.style.cssText = "position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none";
  const dot = document.createElement("span");
  dot.style.cssText = `position:absolute;left:${cx - r}px;top:${cy - r}px;width:${r * 2}px;height:${r * 2}px;border-radius:50%;background:currentColor;opacity:0.22;transform:scale(0)`;
  clip.appendChild(dot);
  el.appendChild(clip);

  gsap.timeline({ onComplete: () => clip.remove() })
    .to(dot, { scale: 1, duration: 0.6, ease: "power2.out" })
    .to(dot, { opacity: 0, duration: 0.45, ease: "power1.out" }, 0.15);
}

export function useInteractionFx() {
  useEffect(() => {
    let held: HTMLElement | null = null;

    const down = (e: PointerEvent) => {
      if (e.button !== 0 || prefersReducedMotion()) return;
      const el = target(e);
      if (!el) return;
      held = el;
      dip(el);
      if (el.matches(RIPPLES)) ripple(el, e.clientX, e.clientY);
    };
    const up = () => {
      if (held) release(held);
      held = null;
    };
    const key = (e: KeyboardEvent) => {
      if ((e.key !== "Enter" && e.key !== " ") || e.repeat || prefersReducedMotion()) return;
      const el = target(e);
      if (!el) return;
      dip(el);
      gsap.delayedCall(0.12, () => release(el));
    };

    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
      document.removeEventListener("keydown", key);
    };
  }, []);
}
