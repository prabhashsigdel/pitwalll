// What the sim says: time vs real, the predicted finish and where the first stop drops the
// driver back in; the lap-by-lap chart (time vs real, or the gap to the rival); the notes and
// limitations; and the finishing order around the driver.

import { useState } from "react";
import type { WhatIf } from "../../api/types";
import { ApiError } from "../../api/client";
import { ErrorState } from "../../components/states";
import { Badge } from "../../components/ui/badge";
import { Segmented } from "../../components/ui/segmented";
import { fixed, plural, signed } from "../../lib/format";
import { RollingNumber } from "../../motion/RollingNumber";
import { DeltaChart, type ChartMode } from "./DeltaChart";
import { OrderTower } from "./OrderTower";

const LEVEL_S = 0.05; // under this the what-if is level with reality: neither green nor red

const tone = (v: number) => (v < -LEVEL_S ? "text-good" : v > LEVEL_S ? "text-bad" : "text-text");

function Stat({ label, children, sub }: { label: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-[10px] border border-line bg-inner px-4 py-3">
      <p className="label">{label}</p>
      <div className="num mt-2 text-[28px] font-medium leading-none">{children}</div>
      {sub && <p className="mt-2 text-[13px] text-muted">{sub}</p>}
    </div>
  );
}

function Rejoin({ r }: { r: WhatIf }) {
  const first = r.rejoins[0];
  if (!first) return <Stat label="Rejoins" sub="no stop to rejoin from">–</Stat>;
  const where = first.ahead
    ? `${fixed(first.gap_ahead_s, 1)}s behind ${first.ahead}${first.clean_air ? " · clean air" : " · in traffic"}`
    : "leading on the road";
  const more = r.rejoins.length > 1 ? ` · then P${r.rejoins.slice(1).map((x) => x.position).join(", P")}` : "";
  return (
    <Stat label={`Rejoins after the L${first.stop_lap} stop`} sub={`${where}${more}`}>
      P{first.position}
    </Stat>
  );
}

function Hero({ r }: { r: WhatIf }) {
  const moved = r.pred_pos - r.actual_pos;
  const words = r.delta < -LEVEL_S ? "faster than the real strategy" : r.delta > LEVEL_S ? "slower than the real strategy" : "level with the real strategy";
  return (
    <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
      <div className="rounded-[10px] border border-line bg-inner px-4 py-3">
        <p className="label">Time vs real</p>
        <p className={`num mt-2 text-[48px] font-medium leading-none ${tone(r.delta)}`}>
          <RollingNumber value={r.delta} format={(v) => `${Math.abs(v) < LEVEL_S ? "0.0" : signed(v, 1)}s`} duration={0.6} />
        </p>
        <p className="mt-2 text-[13px] text-muted">{words}</p>
      </div>
      <Stat label="Predicted finish" sub={`Finished P${r.actual_pos}`}>
        <span className={moved < 0 ? "text-good" : moved > 0 ? "text-bad" : ""}>P{r.pred_pos}</span>
        {moved !== 0 && <span className="ml-2 text-[16px] text-muted">{moved < 0 ? "▲" : "▼"}{Math.abs(moved)}</span>}
      </Stat>
      <Rejoin r={r} />
    </div>
  );
}

function Limitations({ r }: { r: WhatIf }) {
  return (
    <details className="text-[13px] text-muted">
      <summary className="cursor-pointer select-none hover:text-text">Limitations and pit loss</summary>
      <ul className="mt-2 list-disc space-y-1 pl-4">
        <li>
          Pit loss here: {fixed(r.pit_loss.green, 1)}s under green ({`median of ${plural(r.pit_loss.n_green_stops, "stop")}`}),{" "}
          {fixed(r.pit_loss.sc, 1)}s under a safety car or VSC ({r.pit_loss.sc_source}).
        </li>
        <li>Cars run independently: no traffic and no overtaking. Rejoin places use everyone's real lap times.</li>
        <li>Tyre wear is a straight line, which underestimates the end of long stints (about +0.09 s/lap over the last 5 laps).</li>
        <li>Rivals don't react to the new strategy.</li>
        <li>New tyre sets after every stop.</li>
        <li>Compound swaps are lower confidence: the model's gaps between compounds are compressed.</li>
      </ul>
    </details>
  );
}

function ChartPanel({ r }: { r: WhatIf }) {
  const rivalKey = r.rival && r.rival_gap.length > 0 ? `gap to ${r.rival}` : null;
  // the rival view opens first when there is one: the lines crossing is the story
  const [mode, setMode] = useState<string>(rivalKey ?? "time vs real");
  const current: ChartMode = rivalKey && mode === rivalKey ? "rival" : "delta";
  return (
    <section className="panel p-4" aria-labelledby="delta-chart-title">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <p id="delta-chart-title" className="label">
          {current === "rival" ? `${r.driver} against ${r.rival}, lap by lap` : "Where the time went, lap by lap"}
        </p>
        {rivalKey && (
          <Segmented label="Chart" options={["time vs real", rivalKey] as const} value={current === "rival" ? rivalKey : "time vs real"} onChange={setMode} />
        )}
      </div>
      <DeltaChart result={r} mode={current} />
    </section>
  );
}

export function ResultPanel({ result, error, fetching }: { result: WhatIf | undefined; error: unknown; fetching: boolean }) {
  if (!result) {
    if (error) return <ErrorState error={error} />;
    return <div className="panel min-h-[24rem]" aria-busy="true" aria-label="Running the what-if" />;
  }
  const refused = error instanceof ApiError && error.kind === "refused";
  const r = result;
  return (
    <div className={`flex flex-col gap-6 transition-opacity duration-300 ${fetching ? "opacity-60" : ""}`} aria-busy={fetching}>
      {refused && (
        <p role="alert" className="rounded-[8px] border border-bad/40 bg-bad/5 px-4 py-2.5 text-sm">
          <span className="font-medium text-bad">Can't run that plan.</span> <span className="text-text">{(error as ApiError).message}</span>
          <span className="text-muted"> Showing the last result that worked.</span>
        </p>
      )}
      {(r.sim_warning || r.red) && (
        <div className="flex flex-wrap gap-2">
          {r.sim_warning && <Badge kind="warn" title={r.sim_warning}>Sim unreliable for this race</Badge>}
          {r.red && <Badge kind="accent">Red flag lap {r.red.lap}</Badge>}
        </div>
      )}
      <Hero r={r} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-4">
          <ChartPanel r={r} />
          {(r.notes.length > 0 || r.red) && (
            <ul className="flex flex-col gap-1.5 text-[13px] text-muted">
              {r.notes.map((n) => <li key={n}>{n.charAt(0).toUpperCase() + n.slice(1)}</li>)}
              {r.red && (
                <li>
                  Red flag on lap {r.red.lap}: {signed(r.red.pre_delta, 1)}s before the stoppage moved the restart slot P{r.red.slot_actual} → P{r.red.slot_sim} (gaps reset); {signed(r.red.post_delta, 1)}s after the restart counts toward the finish.
                </li>
              )}
            </ul>
          )}
          <Limitations r={r} />
        </div>
        <OrderTower order={r.finishing_order} actualPos={r.actual_pos} />
      </div>
    </div>
  );
}
