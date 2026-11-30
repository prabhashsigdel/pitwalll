// A track map that opens big when clicked: the same table model, full screen over the page,
// with corner numbers, to turn, tilt and zoom. Esc, the close button or a click on the
// backdrop closes it. Rendered in a portal so no parent's overflow or transform clips it.

import { Maximize2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Circuit } from "../api/types";
import { gsap, useGSAP } from "../motion/gsap";
import { prefersReducedMotion } from "../motion/useReducedMotion";
import { Flag } from "./Flag";
import { TrackMap3D } from "./TrackMap3D";

const SECTORS = [
  { label: "Sector 1", colour: "#e10600" },
  { label: "Sector 2", colour: "#1e9bff" },
  { label: "Sector 3", colour: "#ffd400" },
];

function Inspector({ circuit, title, countryCode, onClose }: {
  circuit: Circuit;
  title: string;
  countryCode: string | null;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  // Esc closes this view only (captured first, so the board behind stays open)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    const back = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      back?.focus();
    };
  }, [onClose]);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from("[data-backdrop]", { autoAlpha: 0, duration: 0.25, ease: "power2.out" });
      gsap.from("[data-sheet]", { autoAlpha: 0, scale: 0.96, duration: 0.35, ease: "expo.out" });
    },
    { scope: root },
  );

  const km = circuit.length_km.toFixed(3);
  const corners = circuit.corners.length;
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} circuit`}
      data-lenis-prevent
      className="fixed inset-0 z-[60] grid place-items-center p-[clamp(0.75rem,2vw,2rem)]"
    >
      <div data-backdrop className="absolute inset-0 bg-bg/80 backdrop-blur-sm" onClick={onClose} />
      <div data-sheet className="relative flex h-full max-h-[56rem] w-full max-w-[90rem] flex-col overflow-hidden rounded-[14px] border border-line bg-surface shadow-[0_40px_120px_-40px_rgba(0,0,0,0.7)]">
        <div aria-hidden className="h-1 shrink-0 bg-accent" />
        <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 px-[clamp(1rem,2vw,2rem)] pt-5">
          <h2 className="flex items-center gap-3 font-display text-[clamp(1.75rem,2.6vw,2.75rem)] font-bold uppercase leading-none">
            <Flag code={countryCode} className="h-6 w-9" />
            {title}
          </h2>
          <p className="label">
            {km} km{corners > 0 && ` · ${corners} corners`} · {circuit.location}
          </p>
          <button
            ref={closeBtn}
            type="button"
            onClick={onClose}
            aria-label="Close the circuit view"
            className="ml-auto grid size-10 place-items-center rounded-full border border-line text-muted transition-[color,border-color,transform] duration-150 hover:border-text hover:text-text active:scale-[0.94]"
          >
            <X aria-hidden className="size-4" />
          </button>
        </header>

        <TrackMap3D circuit={circuit} showCorners big className="min-h-0 flex-1" />

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-[clamp(1rem,2vw,2rem)] pb-4">
          <ul className="flex gap-4" aria-label="Sector colours">
            {SECTORS.map((s) => (
              <li key={s.label} className="label flex items-center gap-2">
                <span aria-hidden className="h-1 w-5 rounded-full" style={{ background: s.colour }} />
                {s.label}
              </li>
            ))}
          </ul>
          <p className="label">Drag to spin · click for drone view · scroll to zoom</p>
        </footer>
      </div>
    </div>
  );
}

/** The map as a button that opens the big view. `children` replaces the default map (optional). */
export function InspectableTrackMap({ circuit, title, countryCode, showCorners = false, className = "", children }: {
  circuit: Circuit;
  title: string;
  countryCode: string | null;
  showCorners?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Open the ${title} circuit map`}
        className={`group relative block cursor-zoom-in rounded-[14px] focus-visible:outline-offset-4 ${className}`}
      >
        {children ?? <TrackMap3D circuit={circuit} showCorners={showCorners} className="h-full w-full" />}
        <span
          aria-hidden
          className="absolute right-3 top-3 grid size-8 place-items-center rounded-full border border-line bg-surface/90 text-muted opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <Maximize2 className="size-3.5" />
        </span>
      </button>
      {open && createPortal(<Inspector circuit={circuit} title={title} countryCode={countryCode} onClose={close} />, document.body)}
    </>
  );
}
