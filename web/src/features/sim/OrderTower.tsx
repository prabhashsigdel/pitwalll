// Predicted finishing order, shown as the battle around the what-if driver (five places either
// side) with a toggle for the whole field. Every row that moved against the real result shows
// its arrow; the what-if driver's row Flips from where it was to where the sim puts it.

import { Flip } from "gsap/Flip";
import { useRef, useState } from "react";
import type { OrderRow } from "../../api/types";
import { TeamStrip } from "../../components/ui/team-strip";
import { gsap, useGSAP } from "../../motion/gsap";
import { DURATION, EASE } from "../../motion/presets";
import { prefersReducedMotion } from "../../motion/useReducedMotion";

gsap.registerPlugin(Flip);

const WINDOW = 5; // places shown either side of the what-if driver

function Move({ row }: { row: OrderRow }) {
  if (row.actual_position === null || row.actual_position === row.position) return null;
  const up = row.position < row.actual_position;
  const n = Math.abs(row.actual_position - row.position);
  const cls = row.whatif ? (up ? "text-good" : "text-bad") : "text-muted";
  return (
    <span className={`num ml-2 text-[11px] ${cls}`}>
      {up ? "▲" : "▼"}
      {n}
      <span className="sr-only"> places, actual P{row.actual_position}</span>
    </span>
  );
}

export function OrderTower({ order, actualPos }: { order: OrderRow[]; actualPos: number }) {
  const [all, setAll] = useState(false);
  const scope = useRef<HTMLOListElement>(null);
  const last = useRef<OrderRow[] | null>(null);
  const state = useRef<Flip.FlipState | null>(null);

  const me = order.findIndex((o) => o.whatif);
  const from = Math.max(0, Math.min(me - WINDOW, order.length - (2 * WINDOW + 1)));
  const shown = all || me < 0 ? order : order.slice(from, from + 2 * WINDOW + 1);
  const hidden = order.length - shown.length;

  // New order on the way in: record where every row is now, before React moves them.
  if (last.current !== order) {
    last.current = order;
    if (scope.current && !prefersReducedMotion()) state.current = Flip.getState(scope.current.querySelectorAll("[data-row]"));
  }

  useGSAP(
    () => {
      const prev = state.current;
      state.current = null;
      if (!prev) return;
      Flip.killFlipsOf("[data-row]", true);
      Flip.from(prev, { targets: "[data-row]", duration: DURATION.base * 1.3, ease: EASE.inOut });
    },
    { scope, dependencies: [order] },
  );

  return (
    <section className="panel self-start" aria-label="Predicted finishing order">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <p className="label">Predicted finish · actual P{actualPos}</p>
        {hidden > 0 || all ? (
          <button type="button" onClick={() => setAll((a) => !a)} className="text-[13px] text-muted transition-colors duration-150 hover:text-text">
            {all ? "Battle only" : `All ${order.length}`}
          </button>
        ) : null}
      </div>
      <ol ref={scope} aria-label="Predicted finishing order">
        {shown.map((o) => (
          <li
            key={o.driver}
            data-row
            className={`flex min-h-10 items-center gap-3 border-b border-line px-4 last:border-b-0 ${
              o.whatif ? "bg-raised shadow-[inset_2px_0_0_var(--color-accent)]" : ""
            }`}
          >
            <span className={`num w-6 text-right ${o.whatif ? "text-text" : "text-muted"}`}>{o.position}</span>
            <TeamStrip colour={o.team.colour} className="h-5" />
            <span className={`flex-1 font-medium ${o.whatif ? "" : "text-text/90"}`}>
              {o.driver}
              <Move row={o} />
            </span>
            <span className={`num text-[13px] ${o.whatif ? "text-text" : "text-muted"}`}>{o.gap}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
