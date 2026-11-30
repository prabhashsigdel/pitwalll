// The whole grid for one forecast stage: start, chances, likely finishing range, and the
// real result once the race has run.

import type { DriverForecast } from "../../api/types";
import { TeamStrip } from "../../components/ui/team-strip";
import { TD, TH, WIDE } from "../../components/ui/table";
import { pct } from "./format";

/** A chance as a number over a thin gauge in the team's colour (bar width = chance). */
function Chance({ v, colour, strong = false }: { v: number; colour: string; strong?: boolean }) {
  return (
    <span className="flex flex-col items-end gap-1">
      <span className={`num ${strong && v >= 0.2 ? "font-medium text-text" : v < 0.01 ? "text-muted" : ""}`}>{pct(v)}</span>
      <span aria-hidden className="hidden h-1 w-14 overflow-hidden rounded-[2px] bg-inner sm:block">
        <span className="block h-full rounded-[2px]" style={{ width: `${Math.min(100, v * 100)}%`, background: colour }} />
      </span>
    </span>
  );
}

/** Likely finishing range on a 1..n track: band = 10th to 90th percentile, tick = expected,
 *  red diamond = where they actually finished. */
function Range({ d, n }: { d: DriverForecast; n: number }) {
  const x = (p: number) => `${((p - 1) / Math.max(1, n - 1)) * 100}%`;
  const lo = d.p10 ?? d.exp_pos;
  const hi = d.p90 ?? d.exp_pos;
  return (
    <span
      className="relative block h-5 w-44"
      title={`Usually P${Math.round(lo)}–P${Math.round(hi)}, expected P${d.exp_pos.toFixed(1)}`}
    >
      <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-line" />
      <span
        aria-hidden
        className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full opacity-60"
        style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)} + 4px)`, background: d.team.colour }}
      />
      <span aria-hidden className="absolute top-0.5 h-4 w-0.5 bg-text" style={{ left: x(d.exp_pos) }} />
      {d.actual_pos !== null && (
        <span
          aria-hidden
          className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-accent-text"
          style={{ left: x(d.actual_pos) }}
        />
      )}
    </span>
  );
}

function Result({ d }: { d: DriverForecast }) {
  if (!d.actual) return null;
  if (d.actual_pos === null) return <span className="font-medium text-bad">{d.actual}</span>;
  const diff = Math.round(d.exp_pos - d.actual_pos);
  return (
    <span className="flex items-baseline justify-end gap-2">
      <span className="num text-[16px] font-medium">P{d.actual_pos}</span>
      <span className={`num w-8 text-xs ${diff > 0 ? "text-good" : diff < 0 ? "text-bad" : "text-muted"}`}>
        {diff === 0 ? "=" : diff > 0 ? `+${diff}` : diff}
      </span>
    </span>
  );
}

export function ForecastTable({ drivers, penalties }: { drivers: DriverForecast[]; penalties: Record<string, string> }) {
  const raced = drivers.some((d) => d.actual !== null);
  // before qualifying the start is the simulated average slot, shown to a decimal so a close
  // fight (2.9 / 3.0 / 3.2) doesn't read as three drivers on P3
  const gridKnown = drivers.every((d) => d.grid_known);
  const n = drivers.length;
  return (
    <div className="overflow-x-auto panel">
      <table className="w-full border-collapse sm:min-w-[860px]">
        <thead>
          <tr className="border-b border-line">
            <th className={TH}>#</th>
            <th className={TH}>Driver</th>
            <th className={`${TH} ${WIDE} text-right`} title={gridKnown ? "Starting slot" : "Average starting slot across the simulations"}>
              {gridKnown ? "Grid" : "Avg grid"}
            </th>
            <th className={`${TH} text-right`}>Win</th>
            <th className={`${TH} text-right`}>Podium</th>
            <th className={`${TH} ${WIDE} text-right`}>Points</th>
            <th className={`${TH} ${WIDE} text-right`}>DNF</th>
            <th className={`${TH} ${WIDE}`}>Likely finish</th>
            {raced && <th className={`${TH} text-right`}>Result</th>}
          </tr>
        </thead>
        <tbody>
          {drivers.map((d, i) => (
            <tr key={d.code} className="border-b border-line last:border-b-0">
              <td className={`${TD} num w-10 text-muted`}>{i + 1}</td>
              <td className={TD}>
                <span className="flex items-center gap-2.5">
                  <TeamStrip colour={d.team.colour} className="h-6" />
                  <span className="min-w-0">
                    <span className="flex items-baseline gap-2">
                      <span className="hidden font-medium sm:inline">{d.full_name}</span>
                      <span className="num font-medium sm:text-xs sm:font-normal sm:text-muted">{d.code}</span>
                    </span>
                    <span className="block text-xs text-muted">
                      {d.team.name}
                      {penalties[d.code] && <span className="ml-2 text-accent-text">{penalties[d.code]}</span>}
                    </span>
                  </span>
                </span>
              </td>
              <td className={`${TD} ${WIDE} num text-right`} title={d.grid_known ? "Starting slot" : "Expected starting slot"}>
                {d.grid_known ? `P${Math.round(d.grid)}` : <span className="text-muted">{d.grid.toFixed(1)}</span>}
              </td>
              <td className={`${TD} text-right`}><Chance v={d.win} colour={d.team.colour} strong /></td>
              <td className={`${TD} text-right`}><Chance v={d.podium} colour={d.team.colour} /></td>
              <td className={`${TD} ${WIDE} num text-right`}>{pct(d.points)}</td>
              <td className={`${TD} ${WIDE} num text-right ${d.dnf >= 0.25 ? "text-bad" : "text-muted"}`}>{pct(d.dnf)}</td>
              <td className={`${TD} ${WIDE}`}><Range d={d} n={n} /></td>
              {raced && <td className={`${TD} text-right`}><Result d={d} /></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
