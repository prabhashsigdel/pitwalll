// A circuit's outline as a bare SVG line (from /api/circuits), for backdrops and thumbnails.
// Nothing renders until the outlines have loaded, or for a venue without one.

import { useCircuits } from "../api/hooks";

export function TrackOutline({ round, className = "", strokeWidth = 1 / 40 }: {
  round: number;
  className?: string;
  /** line width as a share of the outline's width */
  strokeWidth?: number;
}) {
  const c = useCircuits().data?.circuits.find((x) => x.round === round);
  if (!c) return null;
  const d = c.points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("") + "Z";
  return (
    <svg viewBox={`0 0 ${c.view.w} ${c.view.h}`} className={className} aria-hidden>
      <path
        d={d}
        pathLength={1}
        fill="none"
        stroke="currentColor"
        strokeWidth={c.view.w * strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
