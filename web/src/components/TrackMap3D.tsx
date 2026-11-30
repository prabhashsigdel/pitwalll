// A circuit as a broadcast-style table model: a grey ground slab carrying the venue's real
// surroundings (OpenStreetMap roads, water, parkland, woods, gravel, car parks, buildings,
// lined up with the outline server-side), the track raised on it with white edge lines,
// and the three timing sectors in red / blue / yellow, all tilted back in CSS 3D.
//
// On arrival the slab tips from flat to tilted while one continuous pen runs the lap,
// changing colour at each sector line, then the sector tags drop in. After that it turns
// slowly all the way round like a turntable. Scroll zooms. In the big view a drag spins it
// (it carries on by itself shortly after) and a click drops to a straight-down drone view
// and back; it never slides around. Zooming heads for the cursor and redraws sharp once it
// settles. It is sized so a full turn never spills past its box.
// Terrain sits in its own static SVG layer, and the turning only moves the whole slab, so
// nothing is repainted while it turns; it stops writing altogether while off screen. Corner
// numbers and sector tags are HTML on the slab, each turned back by the slab's own turn (a
// CSS variable) so they always read upright, again without repainting anything.

import { useRef, type ReactNode, type RefObject } from "react";
import { useTerrain } from "../api/hooks";
import type { Circuit, Terrain } from "../api/types";
import { gsap, useGSAP } from "../motion/gsap";
import { useReducedMotion } from "../motion/useReducedMotion";

const SECTOR_COLOURS = ["#e10600", "#1e9bff", "#ffd400"];
const PAD = 170; // map units round the outline (matches VIEW_PAD in src/terrain.py)
const SLAB = 14; // depth of the slab's front edge, map units
const ROAD_EXAGGERATION = 1.6; // roads drawn wider than life so they read at this scale
const LAP_SECONDS = 1.8;
const TILT = { orbit: 52, drone: 0 }; // degrees back from flat: the turntable view, straight down
const SPIN_DEG_PER_S = 9; // one full turn every 40 s
const RESUME_AFTER_MS = 2500; // a drag pauses the spin; it picks up again after this
const ZOOM_LIMITS = [0.8, 2.4] as const; // relative to the size that fits a full turn
const DRAG_DEG_PER_PX = 0.4;
const CLICK_SLOP_PX = 4; // a press that moves less than this is a click, not a drag

const SHARPEN_AFTER_MS = 250; // once the wheel stops, redraw the slab at its new size

type Pose = { x: number; y: number; tilt: number; turn: number; zoom: number; alpha: number };

/** The transform, in this order: shift and zoom on screen (the shift keeps the point under
 *  the cursor fixed while zooming), tip back, then turn the slab in its own plane (GSAP's
 *  own rotation order would spin it in the screen plane instead). */
const transformOf = (p: Pose, fit: number) =>
  `translate(${p.x}px, ${p.y}px) scale(${p.zoom * fit}) rotateX(${p.tilt}deg) rotateZ(${p.turn}deg)`;

/** Scale at which the drawn slab can turn a full circle without leaving its box: its diagonal
 *  must fit across the box (and, tipped back, its foreshortened diagonal must fit the height). */
function fitScale(box: { width: number; height: number }, view: Circuit["view"], tilt: number): number {
  const [w, h] = [view.w + PAD * 2, view.h + PAD * 2 + SLAB];
  const s = Math.min(box.width / w, box.height / h);
  const diagonal = Math.hypot(w * s, h * s);
  const squash = Math.max(Math.cos((tilt * Math.PI) / 180), 0.62);
  return Math.min(1, box.width / diagonal, box.height / (diagonal * squash)) * 0.96;
}

type Pt = [number, number];

const toPath = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");

export function sectorPaths(c: Circuit): Pt[][] {
  const pts = c.points;
  const [a, b] = c.sectors;
  if (a == null || b == null || !(0 < a && a < b && b < pts.length)) return [[...pts, pts[0]]];
  return [pts.slice(0, a + 1), pts.slice(a, b + 1), [...pts.slice(b), pts[0]]];
}

/** Where a sector tag sits: the sector's middle point, pushed outwards from the track centre. */
function tagSpot(sector: Pt[], view: Circuit["view"]): Pt {
  const [x, y] = sector[Math.floor(sector.length / 2)];
  const [cx, cy] = [view.w / 2, view.h / 2];
  const len = Math.hypot(x - cx, y - cy) || 1;
  return [x + ((x - cx) / len) * 80, y + ((y - cy) / len) * 80];
}

function startLine(pts: Pt[]): { x1: number; y1: number; x2: number; y2: number } {
  const [[x0, y0], [x1, y1]] = [pts[0], pts[2] ?? pts[1]];
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [nx, ny] = [-(y1 - y0) / len, (x1 - x0) / len];
  return { x1: x0 + nx * 14, y1: y0 + ny * 14, x2: x0 - nx * 14, y2: y0 - ny * 14 };
}

/** Map units per metre, from the outline's drawn length against its real length. */
export function unitsPerMetre(c: Circuit): number {
  const pts = [...c.points, c.points[0]];
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return len / (c.length_km * 1000);
}

/** The venue round the track. Static: drawn once, never touched by the animations. */
function TerrainLayer({ terrain, upm, clip }: { terrain: Terrain; upm: number; clip: string }) {
  const a = terrain.areas;
  return (
    <g clipPath={`url(#${clip})`} data-terrain className="animate-[fade-in_600ms_ease-out]">
      {a.paved && <path d={a.paved} fill="#ccd0d5" />}
      {a.green && <path d={a.green} fill="#9cc98a" />}
      {a.wood && <path d={a.wood} fill="#5f9a56" />}
      {a.sand && <path d={a.sand} fill="#e4cf9f" />}
      {a.water && <path d={a.water} fill="#5ea7d6" stroke="#3f8cc0" strokeWidth="1.5" />}
      {terrain.rivers && <path d={terrain.rivers} fill="none" stroke="#5ea7d6" strokeWidth={Math.max(4, 22 * upm)} strokeLinecap="round" />}
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        {terrain.roads.map((r) => (
          <path key={r.w_m} d={r.d} stroke="#9aa1aa" strokeWidth={Math.max(1.5, r.w_m * upm * ROAD_EXAGGERATION)} />
        ))}
      </g>
      {a.buildings && (
        <>
          <path d={a.buildings} fill="rgba(20,24,30,0.22)" transform="translate(3 5)" />
          <path d={a.buildings} fill="#fbfbfc" stroke="#c4c9cf" strokeWidth="0.8" />
        </>
      )}
    </g>
  );
}

/** Lays the label layer exactly over the drawing (the SVGs letterbox their viewBox inside the
 *  box) and sets --u, pixels per map unit, which the labels are sized in. */
function placeLabels(layer: HTMLElement, box: { width: number; height: number }, view: Circuit["view"]) {
  const [w, h] = [view.w + PAD * 2, view.h + PAD * 2 + SLAB];
  const u = Math.min(box.width / w, box.height / h);
  Object.assign(layer.style, {
    width: `${w * u}px`,
    height: `${h * u}px`,
    left: `${(box.width - w * u) / 2}px`,
    top: `${(box.height - h * u) / 2}px`,
  });
  layer.style.setProperty("--u", `${u}px`);
}

/** A label pinned to a map point that stays upright however far the slab has turned. */
function Upright({ at: [x, y], view, children }: { at: Pt; view: Circuit["view"]; children: ReactNode }) {
  const [w, h] = [view.w + PAD * 2, view.h + PAD * 2 + SLAB];
  return (
    <div
      className="absolute will-change-transform [transform:translate(-50%,-50%)_rotate(calc(-1*var(--turn,0deg)))]"
      style={{ left: `${((x + PAD) / w) * 100}%`, top: `${((y + PAD) / h) * 100}%` }}
    >
      {children}
    </div>
  );
}

/**
 * The slab's pose, written once per frame from the GSAP ticker while the map is on screen.
 * The intro tips it up, then it turns on its own. The wheel zooms. In the big view a drag
 * spins it and a click toggles the drone view (straight down, no auto-turn). Nothing slides.
 */
function usePlate(scope: RefObject<HTMLDivElement | null>, circuit: Circuit, big: boolean, reduced: boolean) {
  const view = circuit.view;
  useGSAP(
    (_ctx, contextSafe) => {
      const root = scope.current;
      const plate = root?.querySelector<HTMLElement>("[data-plate]");
      if (!root || !plate || !contextSafe) return;
      const pose: Pose = reduced
        ? { x: 0, y: 0, tilt: TILT.orbit, turn: -6, zoom: 1, alpha: 1 }
        : { x: 0, y: 0, tilt: big ? TILT.orbit : 0, turn: -6, zoom: 0.9, alpha: 0 };
      let drone = false;
      let fit = 1;
      const labels = root.querySelector<HTMLElement>("[data-labels]");
      const refit = () => {
        const box = root.getBoundingClientRect();
        fit = fitScale(box, view, TILT.orbit);
        if (labels) placeLabels(labels, box, view);
      };
      const ro = new ResizeObserver(refit);
      ro.observe(root);
      refit();
      const write = () => {
        plate.style.transform = transformOf(pose, fit);
        plate.style.opacity = String(pose.alpha);
        plate.style.setProperty("--turn", `${pose.turn}deg`);
      };
      write();
      if (!reduced) gsap.to(pose, { tilt: TILT.orbit, zoom: 1, alpha: 1, duration: 1.2, ease: "expo.out" });

      let onScreen = true;
      const io = new IntersectionObserver(([entry]) => void (onScreen = entry.isIntersecting));
      io.observe(root);
      let heldUntil = 0; // performance.now() until which the auto-turn waits after a drag
      let drag: { x: number; moved: number } | null = null;
      const tick = (_time: number, deltaMs: number) => {
        if (!onScreen) return;
        const turning = !reduced && !drone && !drag && performance.now() > heldUntil;
        if (turning) pose.turn += (SPIN_DEG_PER_S * deltaMs) / 1000;
        write();
      };
      gsap.ticker.add(tick);

      const ease = { duration: 0.45, ease: "power3.out" };
      const zoomTo = gsap.quickTo(pose, "zoom", ease);
      const shiftX = gsap.quickTo(pose, "x", ease);
      const shiftY = gsap.quickTo(pose, "y", ease);
      const target = { zoom: 1, x: 0, y: 0 };
      // a will-change layer is rasterised once and then scaled, so zooming in blurs it like a
      // stretched image; dropping and restoring will-change makes the browser redraw it sharp
      let sharpen = 0;
      const resharpen = () => {
        plate.style.willChange = "auto";
        requestAnimationFrame(() => void (plate.style.willChange = "transform"));
      };
      const wheel = contextSafe((e: WheelEvent) => {
        e.preventDefault(); // zoom the model, not the page
        const next = gsap.utils.clamp(...ZOOM_LIMITS, target.zoom * Math.exp(-e.deltaY * 0.0015));
        if (next <= 1.001) {
          Object.assign(target, { zoom: next, x: 0, y: 0 }); // back at full view: recentre
        } else {
          // keep the point under the cursor where it is: c = t + S * p before and after
          const box = root.getBoundingClientRect();
          const cx = e.clientX - (box.left + box.width / 2);
          const cy = e.clientY - (box.top + box.height / 2);
          const k = next / target.zoom;
          Object.assign(target, { zoom: next, x: cx - (cx - target.x) * k, y: cy - (cy - target.y) * k });
        }
        zoomTo(target.zoom);
        shiftX(target.x);
        shiftY(target.y);
        window.clearTimeout(sharpen);
        sharpen = window.setTimeout(resharpen, SHARPEN_AFTER_MS + 450);
      });

      const down = (e: PointerEvent) => {
        if (!big || e.button !== 0) return;
        drag = { x: e.clientX, moved: 0 };
      };
      const move = (e: PointerEvent) => {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        drag = { x: e.clientX, moved: drag.moved + Math.abs(dx) };
        if (drag.moved > CLICK_SLOP_PX && !root.hasPointerCapture(e.pointerId)) root.setPointerCapture(e.pointerId);
        if (drag.moved > CLICK_SLOP_PX) pose.turn += dx * DRAG_DEG_PER_PX;
      };
      const up = contextSafe(() => {
        if (!drag) return;
        const wasClick = drag.moved <= CLICK_SLOP_PX;
        drag = null;
        heldUntil = performance.now() + RESUME_AFTER_MS;
        if (!wasClick) return;
        drone = !drone; // a click: straight down, or back to the turntable
        gsap.to(pose, { tilt: drone ? TILT.drone : TILT.orbit, duration: reduced ? 0 : 0.8, ease: "power3.inOut", overwrite: "auto" });
        if (!drone) heldUntil = 0;
      });

      root.addEventListener("wheel", wheel, { passive: false });
      root.addEventListener("pointerdown", down);
      root.addEventListener("pointermove", move);
      root.addEventListener("pointerup", up);
      root.addEventListener("pointercancel", up);
      return () => {
        window.clearTimeout(sharpen);
        gsap.ticker.remove(tick);
        io.disconnect();
        ro.disconnect();
        root.removeEventListener("wheel", wheel);
        root.removeEventListener("pointerdown", down);
        root.removeEventListener("pointermove", move);
        root.removeEventListener("pointerup", up);
        root.removeEventListener("pointercancel", up);
      };
    },
    { scope, dependencies: [circuit.round, big, reduced], revertOnUpdate: true },
  );
}

export function TrackMap3D({ circuit, showCorners = false, big = false, className = "" }: {
  circuit: Circuit;
  showCorners?: boolean;
  /** the full-screen view: drag to spin, click for the drone view */
  big?: boolean;
  className?: string;
}) {
  const scope = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const terrain = useTerrain(circuit.round).data;
  const { view } = circuit;
  const full = toPath([...circuit.points, circuit.points[0]]);
  const sectors = sectorPaths(circuit);
  const [w, h] = [view.w + PAD * 2, view.h + PAD * 2];
  const box = `${-PAD} ${-PAD} ${w} ${h + SLAB}`;
  const id = `map-${circuit.round}${big ? "-big" : ""}`; // clip / gradient ids stay unique with both on screen
  usePlate(scope, circuit, big, reduced);

  useGSAP(
    () => {
      if (reduced) return;
      // one pen for the whole lap: each sector's stroke fills while the pen is inside it,
      // so the colour hands over at the sector line without a pause
      const paths = gsap.utils.toArray<SVGPathElement>("[data-draw]");
      const share = sectors.map((s) => s.length / circuit.points.length);
      const starts = share.map((_, i) => share.slice(0, i).reduce((x, y) => x + y, 0));
      const pen = { p: 0 };
      const paint = () => {
        paths.forEach((el, i) => {
          const local = gsap.utils.clamp(0, 1, (pen.p - starts[i]) / share[i]);
          el.style.strokeDashoffset = String(1 - local);
        });
      };
      paint();
      gsap
        .timeline({ defaults: { ease: "expo.out" } })
        .from("[data-track]", { autoAlpha: 0, duration: 0.5, ease: "power2.out" }, 0.2)
        .to(pen, { p: 1, duration: LAP_SECONDS, ease: "power1.inOut", onUpdate: paint }, 0.35)
        .from("[data-tag]", { autoAlpha: 0, y: -12, duration: 0.5, stagger: 0.06 }, `-=${LAP_SECONDS * 0.35}`);
    },
    { scope, dependencies: [circuit.round, reduced], revertOnUpdate: true },
  );

  return (
    <div
      ref={scope}
      data-lenis-prevent
      className={`relative select-none [perspective:1400px] ${big ? "cursor-grab touch-none overflow-hidden active:cursor-grabbing" : "touch-pan-y"} ${className}`}
    >
      <div data-plate className="absolute inset-0 will-change-transform [transform-style:preserve-3d]">
        {/* ground: the slab and the venue, static */}
        <svg viewBox={box} className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <defs>
            <clipPath id={`${id}-clip`}>
              <rect x={-PAD} y={-PAD} width={w} height={h} rx="30" />
            </clipPath>
            <linearGradient id={`${id}-ground`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e9ebee" />
              <stop offset="100%" stopColor="#d3d7dc" />
            </linearGradient>
          </defs>
          <rect x={-PAD} y={-PAD + SLAB} width={w} height={h} rx="30" fill="#8d949d" />
          <rect x={-PAD} y={-PAD} width={w} height={h} rx="30" fill={`url(#${id}-ground)`} />
          {terrain && <TerrainLayer terrain={terrain} upm={unitsPerMetre(circuit)} clip={`${id}-clip`} />}
        </svg>

        {/* the track and its labels: the only layer the drawing animates */}
        <svg viewBox={box} className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={`${circuit.location} circuit map`}>
          <g data-track fill="none" strokeLinejoin="round" strokeLinecap="round">
            <path d={full} stroke="#3f8a3c" strokeWidth="56" strokeOpacity="0.9" />
            <path d={full} stroke="rgba(10,12,16,0.3)" strokeWidth="24" transform="translate(0 8)" />
            <path d={full} stroke="#f2f4f6" strokeWidth="24" />
            <path d={full} stroke="#2a2e34" strokeWidth="19" />
          </g>

          <g fill="none" strokeLinejoin="round" strokeLinecap="round">
            {sectors.map((pts, i) => (
              <path key={i} data-draw d={toPath(pts)} pathLength={1} strokeDasharray="1" stroke={SECTOR_COLOURS[i % 3]} strokeWidth="8" />
            ))}
          </g>

          <line {...startLine(circuit.points)} stroke="#fff" strokeWidth="6" strokeDasharray="4 4" />

        </svg>

        <div data-labels aria-hidden className="pointer-events-none absolute [transform-style:preserve-3d] font-bold text-white">
          {showCorners &&
            circuit.corners.map((c) => (
              <Upright key={c.n} at={[c.x, c.y]} view={view}>
                <span
                  data-tag
                  className="grid size-[calc(var(--u)*30)] place-items-center rounded-full border-[calc(var(--u)*2)] border-white/70 bg-[#0e1013] font-mono text-[calc(var(--u)*15)] leading-none"
                >
                  {c.n}
                </span>
              </Upright>
            ))}
          {sectors.length === 3 &&
            sectors.map((pts, i) => (
              <Upright key={i} at={tagSpot(pts, view)} view={view}>
                <span
                  data-tag
                  className="block -skew-x-12 whitespace-nowrap rounded-[calc(var(--u)*4)] border-t-[calc(var(--u)*5)] bg-[#0e1013] px-[calc(var(--u)*22)] py-[calc(var(--u)*8)] font-display text-[calc(var(--u)*30)] leading-none tracking-[calc(var(--u)*1)]"
                  style={{ borderTopColor: SECTOR_COLOURS[i], color: SECTOR_COLOURS[i] }}
                >
                  SECTOR {i + 1}
                </span>
              </Upright>
            ))}
        </div>
      </div>
      {/* the OpenStreetMap licence (ODbL) asks for this wherever its data is shown */}
      {terrain && (
        <span className="pointer-events-none absolute bottom-1 right-2 text-[10px] text-muted">© OpenStreetMap contributors</span>
      )}
    </div>
  );
}
