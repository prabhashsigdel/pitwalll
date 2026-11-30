// The selected car in detail at the current lap: sectors against its own bests, lap times,
// race info, a lap-time trace and the stints so far.

import { memo, useRef } from "react";
import type { ReplayDriver } from "../../../api/types";
import { TeamStrip } from "../../../components/ui/team-strip";
import { compoundInfo, lapTime, signed } from "../../../lib/format";
import { gsap, useGSAP } from "../../../motion/gsap";
import { useReducedMotion } from "../../../motion/useReducedMotion";
import { stintsUpTo, type Best, type Row } from "./snapshot";

const BEST_TEXT: Record<Best, string> = { overall: "text-fastest", personal: "text-good", none: "text-text" };
const OUTLIER = 1.25; // lap times over 25% slower than the driver's best are left off the trace

function Stat({ label, value, sub, cls = "" }: { label: string; value: React.ReactNode; sub?: React.ReactNode; cls?: string }) {
  return (
    <div className="rounded-md border border-line bg-inner px-3 py-2">
      <p className="label">{label}</p>
      <p className={`num mt-0.5 text-base font-medium leading-tight ${cls}`}>{value}</p>
      {sub && <p className="num mt-0.5 text-[0.6875rem] text-muted">{sub}</p>}
    </div>
  );
}

/** Lap times up to the current lap as a small polyline; the current lap is the dot. */
function Trace({ d, lap, colour }: { d: ReplayDriver; lap: number; colour: string }) {
  const laps = d.laps.filter((l) => l.lap <= lap && l.lap_time !== null && !l.pit_in && !l.pit_out);
  if (laps.length < 2) return null;
  const best = Math.min(...laps.map((l) => l.lap_time!));
  const shown = laps.filter((l) => l.lap_time! <= best * OUTLIER);
  const hi = Math.max(...shown.map((l) => l.lap_time!));
  const x = (n: number) => ((n - 1) / Math.max(1, d.laps_completed - 1)) * 100;
  const y = (t: number) => 28 - ((t - best) / Math.max(hi - best, 0.001)) * 24;
  const pts = shown.map((l) => `${x(l.lap).toFixed(2)},${y(l.lap_time!).toFixed(2)}`).join(" ");
  const last = shown[shown.length - 1];
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="mt-1 h-10 w-full" role="img" aria-label={`Lap time trace, best ${lapTime(best)}`}>
      <line x1="0" x2="100" y1="28" y2="28" stroke="var(--color-line)" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <polyline data-trace points={pts} fill="none" stroke={colour} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {last && <circle cx={x(last.lap)} cy={y(last.lap_time!)} r="2" fill={colour} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

export const DriverCard = memo(function DriverCard({ d, row, lap }: { d: ReplayDriver; row: Row | undefined; lap: number }) {
  const scope = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  // a new car: the card's blocks cascade in
  useGSAP(
    () => {
      if (reduced) return;
      gsap.from("[data-block]", { autoAlpha: 0, y: 8, duration: 0.35, stagger: 0.04, clearProps: "all" });
    },
    { scope, dependencies: [d.code] },
  );

  const cur = row?.lap;
  const onLap = cur?.lap === lap;
  const stints = stintsUpTo(d, lap);
  const sectors: [number | null, number | null, number | null] = onLap ? [cur.s1, cur.s2, cur.s3] : [null, null, null];
  const bestSectors = (["s1", "s2", "s3"] as const).map((k) =>
    d.laps.filter((l) => l.lap <= lap && !l.deleted && l[k] !== null).reduce<number | null>((m, l) => (m === null ? l[k] : Math.min(m, l[k]!)), null),
  );

  return (
    <div ref={scope} className="border-b border-line p-4">
      <div data-block className="flex items-center gap-3">
        <TeamStrip colour={d.team.colour} className="h-9" />
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-2">
            <span className="font-display text-2xl font-medium leading-none">{d.code}</span>
            {d.number && <span className="num text-sm text-muted">#{d.number}</span>}
          </p>
          <p className="truncate text-xs text-muted">{d.team.name}</p>
        </div>
        <span className="font-display text-3xl font-medium leading-none">{row ? `P${row.pos}` : "–"}</span>
      </div>

      <div data-block className="mt-3 grid grid-cols-3 gap-2">
        {sectors.map((v, i) => (
          <Stat
            key={i}
            label={`S${i + 1}`}
            value={v === null ? "–" : v.toFixed(3)}
            sub={`best ${bestSectors[i] === null ? "–" : bestSectors[i]!.toFixed(3)}`}
            cls={BEST_TEXT[row?.sectors[i] ?? "none"]}
          />
        ))}
      </div>

      <div data-block className="mt-2 grid grid-cols-2 gap-2">
        <Stat label="Last lap" value={onLap ? lapTime(cur.lap_time) : "–"} cls={BEST_TEXT[row?.lastBest ?? "none"]} sub={cur?.deleted ? "deleted" : undefined} />
        <Stat label="Best lap" value={lapTime(row?.best)} />
        <Stat label="Gap" value={row?.pos === 1 ? "Leader" : row?.gap === null || row === undefined ? "–" : signed(row.gap, 3)} />
        <Stat label="Interval" value={row?.interval === null || row === undefined ? "–" : signed(row.interval, 3)} />
      </div>

      <div data-block className="mt-3">
        <div className="flex items-center justify-between">
          <p className="label">Lap times</p>
          <p className="num text-[0.6875rem] text-muted">
            {row?.stops ?? 0} stop{row?.stops === 1 ? "" : "s"} · {cur?.lap ?? 0} laps · tyre age {cur?.tyre_age ?? "–"}
          </p>
        </div>
        <Trace d={d} lap={lap} colour={d.team.colour} />
      </div>

      <div data-block className="mt-3">
        <p className="label">Stints</p>
        <ol className="mt-1.5 flex flex-wrap gap-1.5">
          {stints.map((s, i) => {
            const info = compoundInfo(s.compound);
            return (
              <li
                key={i}
                className={`num inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[0.75rem] font-semibold ${s.current ? "" : "opacity-60"}`}
                style={{ borderColor: info.colour }}
              >
                <span style={{ color: info.colour }}>{info.letter}</span>
                <span>{s.laps}L</span>
                <span className="sr-only">{info.label}, {s.laps} laps{s.current ? ", current" : ""}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
});
