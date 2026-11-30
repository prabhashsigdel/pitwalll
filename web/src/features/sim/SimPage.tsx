// /sim: build another strategy for a driver and see where they would have finished.
// The whole what-if lives in the URL (?round=19&driver=VER&plan=M20-H51&rf=S), so it can
// be shared; every change re-runs the sim after a short pause.
//
// With nothing in the URL it opens on the closest fight at the flag (the simulable driver
// nearest the car ahead) running the best strategy the model can find, so the first frame
// already shows a gain and a position change rather than a flat 0.0s.

import { Minus, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useBestPlan, useRaces, useSimOptions, useWhatIf } from "../../api/hooks";
import type { BestPlan, SimDriver, SimOptions, WhatIfRequest } from "../../api/types";
import { Select, Toggle } from "../../components/controls";
import { ErrorState } from "../../components/states";
import { Badge } from "../../components/ui/badge";
import { PageTitle } from "../../components/ui/page-title";
import { Skeleton } from "../../components/ui/skeleton";
import { compoundInfo, signed } from "../../lib/format";
import { useDebounced } from "../../lib/useDebounced";
import {
  addStop, decodePlan, encodePlan, opposite, pitUnderNeutral, removeStop, samePlan, setCompound, stopsSwing, total, undercut, type Stint,
} from "./plan";
import { RaceBar } from "./RaceBar";
import { ResultPanel } from "./ResultPanel";

const DEBOUNCE_MS = 300;
const MAX_STINTS = 4;
const SAME_AS_REAL_S = 0.05; // a "best" this close to the real plan isn't worth opening on
const LETTER_TO_COMPOUND: Record<string, string> = { S: "SOFT", M: "MEDIUM", H: "HARD" };

type Params = { round?: number; driver?: string; plan?: Stint[]; rf?: string };
type Scenario = { key: string; label: string; plan: Stint[]; hint?: string };

/** The simulable driver who finished closest behind another car: the liveliest place to start. */
function closestFight(drivers: SimDriver[]): SimDriver | undefined {
  const fights = drivers.filter((d) => d.simulable && d.position > 1 && d.gap_ahead_s !== null);
  return [...fights].sort((a, b) => (a.gap_ahead_s ?? 0) - (b.gap_ahead_s ?? 0))[0];
}

/** One-click plans built from this race: the model's best, an undercut on the car ahead,
 *  the compounds flipped, one stop more (or fewer), and a stop under the safety car. */
function scenarios(o: SimOptions, driver: SimDriver, best: BestPlan | undefined): Scenario[] {
  const real = driver.real_plan;
  const ahead = o.drivers.find((d) => d.position === driver.position - 1) ?? o.drivers.find((d) => d.position === 2);
  const neutral = o.neutral_laps.map((n) => n.lap);
  const swing = stopsSwing(real, o.compounds);
  const list: (Scenario | null)[] = [
    { key: "real", label: "Real", plan: real },
    best ? { key: "best", label: "Best possible", plan: best.plan, hint: `${signed(best.delta, 1)}s · ${best.tried} plans tried` } : null,
    ahead && ahead.code !== driver.code ? mk("undercut", `Undercut ${ahead.code}`, undercut(real, ahead.real_plan), `stop 2 laps before ${ahead.code}`) : null,
    mk("opposite", "Opposite compounds", opposite(real)),
    swing ? mk("stops", swing.label, swing.plan) : null,
    mk("neutral", o.neutral_laps.some((n) => n.kind === "sc") ? "Pit under the SC" : "Pit under the VSC", pitUnderNeutral(real, neutral)),
  ];
  // one chip per distinct plan: a scenario that lands on an earlier one's plan isn't shown twice
  const seen = new Set<string>();
  return list.filter((s): s is Scenario => {
    if (s === null || seen.has(encodePlan(s.plan))) return false;
    seen.add(encodePlan(s.plan));
    return true;
  });
}

function mk(key: string, label: string, plan: Stint[] | null, hint?: string): Scenario | null {
  return plan ? { key, label, plan, hint } : null;
}

function Chip({ active, onClick, children, hint }: { active?: boolean; onClick: () => void; children: React.ReactNode; hint?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={hint}
      onClick={onClick}
      className={`pressable min-h-9 rounded-[8px] border px-3 text-[13px] font-medium transition-colors duration-150 ${
        active ? "border-line-strong bg-raised text-text" : "border-line bg-inner text-muted hover:border-line-strong hover:text-text"
      }`}
    >
      {children}
    </button>
  );
}

function TyrePicker({ plan, index, compounds, onChange }: { plan: Stint[]; index: number | null; compounds: string[]; onChange: (p: Stint[]) => void }) {
  if (index === null || !plan[index]) {
    return <p className="text-[13px] text-muted">Drag a stop to move it · pick a stint to change its tyre</p>;
  }
  const start = plan.slice(0, index).reduce((n, s) => n + s.laps, 0);
  const s = plan[index];
  return (
    <div className="flex flex-wrap items-center gap-3" role="group" aria-label={`Tyre for stint ${index + 1}`}>
      <span className="num text-[13px] text-muted">
        Stint {index + 1} · laps {start + 1}–{start + s.laps}
      </span>
      <div className="flex gap-1">
        {compounds.map((c) => {
          const info = compoundInfo(c);
          const on = s.compound === c;
          return (
            <button
              key={c}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(setCompound(plan, index, c))}
              className={`pressable flex h-8 items-center gap-1.5 rounded-[6px] border px-2.5 text-[13px] transition-colors duration-150 ${
                on ? "border-line-strong bg-raised text-text" : "border-line bg-inner text-muted hover:text-text"
              }`}
            >
              <span aria-hidden className="size-2.5 rounded-full" style={{ background: info.colour }} />
              {info.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Builder({ o, driver, plan, rf, best, update }: {
  o: SimOptions;
  driver: SimDriver;
  plan: Stint[];
  rf: string;
  best: BestPlan | undefined;
  update: (p: Params) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const compounds = o.compounds;
  const setPlan = (p: Stint[]) => {
    if (picked !== null && picked >= p.length) setPicked(null);
    update({ plan: p });
  };
  const realSet = new Set(driver.real_plan.map((s) => s.compound));
  const swapped = plan.some((s) => !realSet.has(s.compound));
  const red = o.red_flag_lap !== null;
  const presets = scenarios(o, driver, best);

  return (
    <section className="panel p-4 md:p-5" aria-label="Strategy builder">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Select
          label="Driver"
          value={driver.code}
          onChange={(v) => update({ driver: v })}
          options={o.drivers.map((d) => ({ value: d.code, label: `P${d.position} ${d.code}${d.simulable ? "" : " · no baseline"}` }))}
          className="w-44"
        />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Race scenarios">
          {presets.map((s) => (
            <Chip key={s.key} active={samePlan(plan, s.plan)} hint={s.hint} onClick={() => setPlan(s.plan)}>
              {s.label}
              {s.key === "best" && best && <span className="num ml-1.5 text-good">{signed(best.delta, 1)}s</span>}
            </Chip>
          ))}
        </div>
      </div>

      <div className="mt-6">
        <RaceBar
          plan={plan}
          realPlan={driver.real_plan}
          total={driver.laps}
          redFlagLap={o.red_flag_lap}
          neutralLaps={o.neutral_laps}
          selected={picked}
          onSelect={setPicked}
          onChange={setPlan}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <TyrePicker plan={plan} index={picked} compounds={compounds} onChange={setPlan} />
        <div className="flex items-center gap-1.5" role="group" aria-label="Stops">
          <button
            type="button"
            aria-label="Remove a stop"
            disabled={plan.length <= 2}
            onClick={() => setPlan(removeStop(plan))}
            className="pressable inline-flex size-9 items-center justify-center rounded-[8px] border border-line bg-inner hover:border-line-strong disabled:opacity-40"
          >
            <Minus className="size-4" />
          </button>
          <span className="num w-16 text-center text-[13px] text-muted">{plan.length - 1} stop{plan.length === 2 ? "" : "s"}</span>
          <button
            type="button"
            aria-label="Add a stop"
            disabled={plan.length >= MAX_STINTS}
            onClick={() => setPlan(addStop(plan, compounds))}
            className="pressable inline-flex size-9 items-center justify-center rounded-[8px] border border-line bg-inner hover:border-line-strong disabled:opacity-40"
          >
            <Plus className="size-4" />
          </button>
        </div>
      </div>

      {red && (
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-4">
          <Toggle label="Free tyre change at the red flag" checked={rf !== "0"} onChange={(v) => update({ rf: v ? "same" : "0" })} />
          {rf !== "0" && (
            <Select
              label="Fresh set after the red flag"
              value={rf === "same" ? "same" : rf}
              onChange={(v) => update({ rf: v })}
              options={[{ value: "same", label: "Same compound" }, ...compounds.map((c) => ({ value: c[0], label: compoundInfo(c).label }))]}
              className="w-56"
            />
          )}
          <p className="basis-full text-[13px] text-muted">
            Red flag race: the field restarts bunched up, so only the order at the stoppage carries over. Time gained before it can move the driver up or down the restart order; only time gained after the restart counts toward the finish.
          </p>
        </div>
      )}

      {(o.sim_warning || !driver.simulable || swapped) && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {o.sim_warning && <Badge kind="warn" title={o.sim_warning}>Sim unreliable · {o.sim_warning}</Badge>}
          {!driver.simulable && <Badge kind="bad">Too few clean laps for a baseline</Badge>}
          {swapped && <Badge kind="warn" title="The model's gaps between compounds are compressed">Compound swap · lower confidence</Badge>}
        </div>
      )}
    </section>
  );
}

function BuilderSkeleton() {
  return (
    <div className="panel p-5" aria-busy="true" aria-label="Loading the builder">
      <div className="flex justify-between"><Skeleton className="h-11 w-44" /><Skeleton className="h-9 w-80 max-w-full" /></div>
      <Skeleton className="mt-8 h-14 w-full" />
      <Skeleton className="mt-4 h-4 w-72 max-w-full" />
    </div>
  );
}

export function SimPage() {
  const [params, setParams] = useSearchParams();
  const races = useRaces();

  // the latest reliable race, unless the URL says otherwise
  const fallbackRound = useMemo(() => {
    const list = races.data ?? [];
    return (list.filter((r) => r.is_reliable !== false).at(-1) ?? list.at(-1))?.round ?? 0;
  }, [races.data]);
  const round = Number(params.get("round")) || fallbackRound;
  const o = useSimOptions(round);

  const driver = useMemo(() => {
    const list = o.data?.drivers ?? [];
    return list.find((d) => d.code === params.get("driver")) ?? closestFight(list) ?? list.find((d) => d.simulable) ?? list[0];
  }, [o.data, params]);
  const best = useBestPlan(round, o.data?.reliable && driver?.simulable ? driver.code : null);
  const urlPlan = driver ? decodePlan(params.get("plan") ?? "", driver.laps) : null;
  const plan = useMemo(() => {
    if (!driver) return null;
    if (urlPlan) return urlPlan;
    // nothing chosen yet: open on the model's best plan when it beats reality
    const b = best.data;
    return b && b.delta < -SAME_AS_REAL_S && total(b.plan) === driver.laps ? b.plan : driver.real_plan;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- urlPlan is derived from params
  }, [driver, params, best.data]);
  const rf = params.get("rf") ?? "same";

  const update = (p: Params) => {
    const next = new URLSearchParams(params);
    if (p.round !== undefined) {
      next.set("round", String(p.round));
      next.delete("driver");
      next.delete("plan");
      next.delete("rf");
    }
    if (p.driver !== undefined) {
      next.set("driver", p.driver);
      next.delete("plan");
    }
    if (p.plan !== undefined) next.set("plan", encodePlan(p.plan));
    if (p.rf !== undefined) next.set("rf", p.rf);
    setParams(next, { replace: true });
  };

  const req: WhatIfRequest | null =
    o.data && o.data.reliable && driver && plan && total(plan) === driver.laps
      ? {
          round,
          driver: driver.code,
          stints: plan,
          red_flag_change: rf !== "0",
          red_flag_compound: rf === "0" || rf === "same" ? null : (LETTER_TO_COMPOUND[rf] ?? null),
        }
      : null;
  const settled = useDebounced(req, DEBOUNCE_MS, req ? JSON.stringify(req) : null);
  const result = useWhatIf(settled);

  const racePicker = races.data && (
    <Select
      label="Race"
      value={String(round)}
      onChange={(v) => update({ round: Number(v) })}
      options={[...races.data].reverse().map((r) => ({
        value: String(r.round),
        label: `${r.event_name}${r.is_reliable === false ? " · disabled" : ""}`,
      }))}
      className="w-full sm:w-72"
    />
  );

  return (
    <div className="flex flex-col gap-10">
      <PageTitle kicker="What if" title="Strategy simulator" aside={racePicker} />
      {o.isPending && <BuilderSkeleton />}
      {o.isError && <ErrorState error={o.error} onRetry={() => o.refetch()} />}
      {o.data && !o.data.reliable && (
        <ErrorState error={new Error(`${o.data.event_name} is marked unreliable (${o.data.unreliable_reason ?? "no model"}), so the simulator is switched off for it. Pick another race.`)} />
      )}
      {o.data?.reliable && driver && plan && (
        <>
          <Builder key={`${round}-${driver.code}`} o={o.data} driver={driver} plan={plan} rf={rf} best={best.data} update={update} />
          <ResultPanel result={result.data} error={result.error} fetching={result.isFetching || settled !== req} />
        </>
      )}
    </div>
  );
}
