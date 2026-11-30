// Lap by lap, two views. "delta": cumulative what-if minus real, faster up. "rival": the
// driver's race-time gap to the car they really finished behind, real (dashed) and what-if,
// ahead up, so an undercut that works shows the lines crossing zero. Pit stops and the red
// flag are marked above the plot, clear of the lap axis.
//
// The y axis is scaled to where the strategy plays out. Stopping a lap or two away from the real
// stop makes a pit-loss-sized spike (~30-50s) for those laps that would flatten a half-second
// gain into a hairline, so those laps are shaded, labelled and left off the scale (the line
// runs off the plot there).

import { useMemo } from "react";
import type { WhatIf } from "../../api/types";
import { EChart } from "../../charts/EChart";
import type { ChartOption } from "../../charts/echarts";
import { cssColour } from "../../charts/theme";
import { signed } from "../../lib/format";

export type ChartMode = "delta" | "rival";

type TooltipParam = { seriesName: string; data: [number, number] };

const LEVEL_S = 0.05;
const MIN_SPAN_S = 1; // a flat line still gets a readable +-1s axis

const PAD = 0.2; // share of the range added above and below
const RIVAL_TRIM = 0.1; // the rival view scales to its 10th-90th percentile: either car's stops run off

const secs = (v: number) => `${Math.abs(v) < LEVEL_S ? "0.0" : signed(v, 1)}s`;

function stopLaps(plan: WhatIf["whatif_plan"]): number[] {
  const out: number[] = [];
  let lap = 0;
  plan.slice(0, -1).forEach((s) => {
    lap += s.laps;
    if (!s.red_flag_change) out.push(lap);
  });
  return out;
}

/** Laps where one plan has paid for its stop and the other hasn't yet: the i-th real and i-th
 *  what-if stops, from the earlier in-lap up to the lap before the later one. */
export function pitWindows(r: WhatIf): { from: number; to: number }[] {
  const real = stopLaps(r.real_plan);
  const wi = stopLaps(r.whatif_plan);
  const out: { from: number; to: number }[] = [];
  for (let i = 0; i < Math.min(real.length, wi.length); i++) {
    if (real[i] !== wi[i]) out.push({ from: Math.min(real[i], wi[i]), to: Math.max(real[i], wi[i]) - 1 });
  }
  return out;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[i];
}

/** [lo, hi] for the y axis: zero and +-MIN_SPAN_S always in, padded, pit spikes left out. */
function scale(values: number[]): [number, number] {
  const lo = Math.min(-MIN_SPAN_S, ...values);
  const hi = Math.max(MIN_SPAN_S, ...values);
  const pad = (hi - lo) * PAD;
  return [Math.floor((lo - pad) * 2) / 2, Math.ceil((hi + pad) * 2) / 2];
}

function stopMarks(r: WhatIf, muted: string, accent: string) {
  const stops = stopLaps(r.whatif_plan);
  return [
    ...stops.map((l) => ({ xAxis: l, name: `Pit ${l}`, lineStyle: { color: muted }, label: { color: muted } })),
    ...(r.red ? [{ xAxis: r.red.lap, name: `Red flag ${r.red.lap}`, lineStyle: { color: accent, type: "solid" as const }, label: { color: accent } }] : []),
  ];
}

function buildOption(r: WhatIf, mode: ChartMode): ChartOption {
  const good = cssColour("var(--color-good)");
  const bad = cssColour("var(--color-bad)");
  const muted = cssColour("var(--color-muted)");
  const text = cssColour("var(--color-text)");
  const accent = cssColour("var(--color-accent)");
  const byLap = new Map(r.per_lap.map((p) => [p.lap, p.delta]));

  const lines =
    mode === "delta"
      ? [{ name: "What-if vs real", data: r.per_lap.map((p) => [p.lap, p.cumulative] as [number, number]), dashed: false }]
      : [
          { name: "Real", data: r.rival_gap.map((g) => [g.lap, g.real] as [number, number]), dashed: true },
          { name: "What-if", data: r.rival_gap.map((g) => [g.lap, g.whatif] as [number, number]), dashed: false },
        ];
  const windows = mode === "delta" ? pitWindows(r) : [];
  const offScale = (lap: number) => windows.some((w) => lap >= w.from && lap <= w.to);
  let values = lines.flatMap((l) => l.data.filter((d) => !offScale(d[0])).map((d) => d[1]));
  if (mode === "rival") {
    const sorted = [...values].sort((a, b) => a - b);
    values = [quantile(sorted, RIVAL_TRIM), quantile(sorted, 1 - RIVAL_TRIM)];
  }
  const [lo, hi] = scale(values);
  const end = lines[lines.length - 1].data.at(-1)?.[1] ?? 0;
  const colour = Math.abs(end) < LEVEL_S ? text : end < 0 ? good : bad;

  return {
    grid: { left: 56, right: 16, top: 40, bottom: 28 },
    tooltip: {
      trigger: "axis",
      formatter: (params: TooltipParam[]) => {
        const x = params[0].data[0];
        if (mode === "delta") return `Lap ${x}<br/>this lap ${signed(byLap.get(x) ?? 0, 2)}s<br/>so far ${secs(params[0].data[1])}`;
        return `Lap ${x}<br/>${params.map((p) => `${p.seriesName}: ${secs(p.data[1])} to ${r.rival}`).join("<br/>")}`;
      },
    },
    xAxis: { type: "value", min: 1, max: r.laps, splitLine: { show: false }, axisLabel: { formatter: "{value}" } },
    yAxis: {
      type: "value",
      inverse: true, // negative (faster / ahead) at the top
      min: lo,
      max: hi,
      splitNumber: 4,
      // the axis is inverted, so "start" is the top
      name: mode === "delta" ? "faster ↑" : `ahead of ${r.rival} ↑`,
      nameLocation: "start",
      nameGap: 12,
      nameTextStyle: { color: muted, fontSize: 11, align: "left", padding: [0, 0, 0, -48] },
      axisLabel: { formatter: (v: number) => secs(v) },
    },
    series: lines.map((l, i) => ({
      type: "line",
      name: l.name,
      showSymbol: false,
      smooth: 0.2,
      lineStyle: { color: l.dashed ? muted : colour, width: l.dashed ? 1.5 : 2.5, type: l.dashed ? "dashed" : "solid" },
      areaStyle: mode === "delta" ? { color: colour, opacity: 0.08, origin: 0 } : undefined,
      data: l.data,
      ...(i === 0
        ? {
            markArea: {
              silent: true,
              itemStyle: { color: muted, opacity: 0.08 },
              label: { color: muted, fontSize: 10, position: "insideBottom", distance: 6 },
              data: windows.map((w) => [{ xAxis: w.from - 0.5, name: "Pit offset · off scale" }, { xAxis: w.to + 0.5 }]),
            },
            markLine: {
              symbol: "none",
              silent: true,
              animation: false,
              lineStyle: { color: muted, type: "dashed", width: 1 },
              // inverted y axis: "start" puts the pit / red flag labels above the plot
              label: { color: muted, fontSize: 10, position: "start", distance: 4, formatter: ({ name }: { name: string }) => name },
              data: [{ yAxis: 0, name: mode === "rival" ? (r.rival ?? "") : "", label: { position: "insideStartTop" } }, ...stopMarks(r, muted, accent)],
            },
          }
        : {}),
    })),
  };
}

export function DeltaChart({ result, mode }: { result: WhatIf; mode: ChartMode }) {
  const option = useMemo(() => buildOption(result, mode), [result, mode]);
  const last = result.per_lap[result.per_lap.length - 1]?.cumulative ?? 0;
  const label =
    mode === "delta"
      ? `Cumulative time versus the real race, lap by lap; ${secs(last)} at the flag.`
      : `Gap to ${result.rival} lap by lap, real and what-if; ${secs(result.rival_gap.at(-1)?.whatif ?? 0)} at the flag with the what-if.`;
  return <EChart option={option} replace className="h-64 w-full" label={label} />;
}
