// "Time lost in traffic": per lap loss vs the driver's clean air pace, and what it
// would have meant for the finishing position.

import { useMemo, useState } from "react";
import { useRace, useStrategies, useTraffic } from "../../api/hooks";
import type { Traffic } from "../../api/types";
import { Select } from "../../components/controls";
import { EmptyState, ErrorState } from "../../components/states";
import { Badge } from "../../components/ui/badge";
import { Card } from "../../components/ui/card";
import { SectionHeader } from "../../components/ui/section-header";
import { Skeleton } from "../../components/ui/skeleton";
import { signed } from "../../lib/format";
import { EChart } from "../../charts/EChart";
import type { ChartOption } from "../../charts/echarts";
import { cssColour } from "../../charts/theme";
import { Reveal } from "../../motion/Reveal";
import { ScrambleNumber } from "../../motion/ScrambleNumber";

const ANY = "__any__";
function lossOption(t: Traffic): ChartOption {
  const good = cssColour("var(--color-good)");
  const bad = cssColour("var(--color-bad)");
  return {
    grid: { left: 48, right: 12, top: 12, bottom: 28 },
    xAxis: { type: "category", data: t.per_lap.map((l) => l.lap), axisTick: { show: false } },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => signed(v, 1) } },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (ps: { dataIndex: number }[]) => {
        const l = t.per_lap[ps[0].dataIndex];
        return `Lap ${l.lap} · ${signed(l.lost)}s behind ${l.ahead ?? "?"}<br/>actual ${l.actual.toFixed(3)} · clean air ${l.clean_air.toFixed(3)}`;
      },
    },
    series: [{
      type: "bar",
      barMaxWidth: 18,
      itemStyle: { borderRadius: 1.5 },
      data: t.per_lap.map((l) => ({ value: l.lost, itemStyle: { color: l.lost > 0 ? bad : good } })),
      animationDelay: (i: number) => i * 12,
    }],
  };
}

function LossBars({ t }: { t: Traffic }) {
  const option = useMemo(() => lossOption(t), [t]);
  return (
    <EChart
      option={option}
      replace
      label={`Time lost per lap: ${t.per_lap.map((l) => `lap ${l.lap} ${signed(l.lost)} seconds`).join(", ")}`}
      className="h-[clamp(11rem,14vw,15rem)] w-full"
    />
  );
}

function Result({ t }: { t: Traffic }) {
  const clear = t.total_lost > 0 && t.total_lost > t.uncertainty;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Card label="Time lost">
        {clear ? (
          <p className="mt-1.5 font-display text-stat font-medium leading-none text-bad">
            <ScrambleNumber text={`${signed(t.total_lost, 1)}s`} /> <span className="text-base font-semibold text-muted">± {t.uncertainty.toFixed(1)}s</span>
          </p>
        ) : (
          <p className="mt-1.5 font-display text-stat font-medium leading-none">No clear time lost</p>
        )}
        <p className="mt-1 text-sm text-muted">
          {clear
            ? `95% range · ${t.per_lap.length} laps in traffic`
            : `${signed(t.total_lost, 1)}s ± ${t.uncertainty.toFixed(1)}s over ${t.per_lap.length} laps is within the model's uncertainty`}
        </p>
      </Card>
      <Card label="Finish on time alone">
        <p className="mt-1.5 font-display text-stat font-medium leading-none"><ScrambleNumber text={`P${t.new_pos}`} /></p>
        <p className="mt-1 text-sm text-muted">
          {clear ? `actually finished P${t.actual_pos}` : "no change: the loss is within the uncertainty"}
        </p>
      </Card>
      <Card label="Gap at the flag">
        <p className="mt-1.5 font-display text-stat font-medium leading-none"><ScrambleNumber text={t.car_ahead && t.gap_to_car_ahead !== null ? `${t.gap_to_car_ahead.toFixed(1)}s` : "–"} /></p>
        <p className="mt-1 text-sm text-muted">{t.car_ahead ? `behind ${t.car_ahead}` : "no car ahead on the same lap"}</p>
      </Card>
    </div>
  );
}

function TrafficResult({ round, driver, blocker }: { round: number; driver: string; blocker: string | null }) {
  const q = useTraffic(round, driver, blocker);
  if (q.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading traffic" className="flex flex-col gap-3">
        <Skeleton className="h-44" />
        <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      </div>
    );
  }
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const t = q.data;
  return (
    <Reveal>
    <div className={`flex flex-col gap-3 transition-opacity duration-150 ${q.isPlaceholderData ? "opacity-60" : ""}`}>
      {t.per_lap.length === 0 ? (
        <EmptyState title="No laps in traffic">
          {driver} was never within {t.traffic_gap_s}s behind {blocker ?? "another car"} on a lap that can be compared.
        </EmptyState>
      ) : (
        <>
          <figure className="panel p-3">
            <LossBars t={t} />
            <figcaption className="mt-1 text-xs text-muted">
              Seconds lost per lap vs {driver}'s clean air pace. Red = slower, green = no loss.
            </figcaption>
          </figure>
          <Result t={t} />
        </>
      )}
      <p className="text-sm text-muted">{t.caveat}</p>
      {t.skipped.length > 0 && (
        <details className="text-sm text-muted">
          <summary className="min-h-11 cursor-pointer content-center font-semibold text-text">
            {t.skipped.length} traffic lap{t.skipped.length === 1 ? "" : "s"} skipped
          </summary>
          <p>{t.skipped.map((s) => `lap ${s.lap}: ${s.reason}`).join(" · ")}</p>
        </details>
      )}
    </div>
    </Reveal>
  );
}

export function TrafficPanel({ round }: { round: number }) {
  const strategies = useStrategies(round);
  const race = useRace(round);
  const [driver, setDriver] = useState<string | null>(null);
  const [blocker, setBlocker] = useState<string>(ANY);

  const header = <SectionHeader label="Traffic" title="Time lost in traffic" id="traffic-title" />;
  if (strategies.isPending) {
    return <section>{header}<Skeleton className="h-11 w-80 max-w-full" /></section>;
  }
  if (strategies.isError) {
    return <section>{header}<ErrorState error={strategies.error} onRetry={() => strategies.refetch()} /></section>;
  }

  const finishers = strategies.data.drivers.filter((d) => d.status === "finished");
  if (finishers.length === 0) return <section>{header}<EmptyState title="No finishers in this race" /></section>;
  const current = driver ?? finishers[0].code;
  const others = strategies.data.drivers.filter((d) => d.code !== current);

  return (
    <section aria-labelledby="traffic-title">
      {header}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Select
          label="Driver"
          value={current}
          options={finishers.map((d) => ({ value: d.code, label: `P${d.position} · ${d.code} · ${d.team.name}` }))}
          onChange={(v) => {
            setDriver(v);
            if (v === blocker) setBlocker(ANY);
          }}
          className="w-full sm:w-72"
        />
        <Select
          label="Held up by"
          value={blocker}
          options={[{ value: ANY, label: "Any car" }, ...others.map((d) => ({ value: d.code, label: `${d.code} · ${d.team.name}` }))]}
          onChange={setBlocker}
          className="w-full sm:w-64"
        />
        {race.data?.is_reliable === false && (
          <div className="flex min-h-11 items-center">
            <Badge kind="bad">Race unreliable · wet laps excluded</Badge>
          </div>
        )}
      </div>
      <TrafficResult round={round} driver={current} blocker={blocker === ANY ? null : blocker} />
    </section>
  );
}
