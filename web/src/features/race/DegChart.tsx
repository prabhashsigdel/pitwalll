// Lap time vs tyre age (ECharts): clean laps relative to each driver's baseline, with the
// fitted line per compound and its 95% CI band (the area between the CI's low / high slope).
// Lines and bands draw in on first render.

import { useMemo } from "react";
import type { CompoundDeg, DegPoint, Line } from "../../api/types";
import { EChart } from "../../charts/EChart";
import type { ChartOption } from "../../charts/echarts";
import { cssColour } from "../../charts/theme";
import { compoundInfo, signed } from "../../lib/format";
import { quantile } from "../../lib/scale";

const DRAW_ORDER = ["HARD", "MEDIUM", "SOFT"] as const; // soft last = on top

type BandParams = { dataIndex: number };
type BandApi = { coord: (v: [number, number]) => number[] };

/** Custom series item: the CI band polygon in data coordinates. */
function bandSeries(c: CompoundDeg, colour: string) {
  const lo = c.band_low as Line;
  const hi = c.band_high as Line;
  const corners: [number, number][] = [
    [lo.x_start, lo.y_start],
    [lo.x_end, lo.y_end],
    [hi.x_end, hi.y_end],
    [hi.x_start, hi.y_start],
  ];
  return {
    type: "custom",
    name: `${compoundInfo(c.compound).label} band`,
    silent: true,
    z: 1,
    data: [0],
    renderItem: (_p: BandParams, api: BandApi) => ({
      type: "polygon",
      shape: { points: corners.map((pt) => api.coord(pt)) },
      style: { fill: colour, opacity: 0.16 },
    }),
  };
}

function buildOption(compounds: CompoundDeg[], points: DegPoint[]): ChartOption {
  const lines = compounds.filter((c) => c.line);
  const values = points.map((p) => p.value);
  const lineYs = lines.flatMap((c) => [c.line!.y_start, c.line!.y_end]);
  // y range: the middle 96% of the points (a few traffic-ish laps would squash everything)
  // and every fitted line, padded a little.
  const yLo = Math.min(quantile(values, 0.02), ...lineYs);
  const yHi = Math.max(quantile(values, 0.98), ...lineYs);
  const pad = (yHi - yLo) * 0.08 || 0.5;

  const series = DRAW_ORDER.flatMap((code) => {
    const colour = cssColour(compoundInfo(code).colour);
    const label = compoundInfo(code).label;
    const d = lines.find((l) => l.compound === code);
    const dots = {
      type: "scatter",
      name: label,
      z: 2,
      symbolSize: 4,
      itemStyle: { color: colour, opacity: 0.25 },
      data: points.filter((p) => p.compound === code).map((p) => [p.tyre_age, p.value]),
    };
    if (!d?.line) return [dots];
    const fitted = {
      type: "line",
      name: `${label} fit`,
      z: 3,
      silent: true,
      symbol: "none",
      lineStyle: { color: colour, width: 2.5, cap: "round" },
      data: [[d.line.x_start, d.line.y_start], [d.line.x_end, d.line.y_end]],
    };
    return d.band_low && d.band_high ? [dots, bandSeries(d, colour), fitted] : [dots, fitted];
  });

  return {
    grid: { left: 56, right: 16, top: 12, bottom: 44 },
    xAxis: { type: "value", min: 0, name: "Tyre age (laps)", nameLocation: "middle", nameGap: 28, splitLine: { show: false } },
    yAxis: {
      type: "value",
      min: Math.floor((yLo - pad) * 2) / 2,
      max: Math.ceil((yHi + pad) * 2) / 2,
      name: "Lap time vs baseline (s)",
      nameLocation: "middle",
      nameGap: 42,
      axisLabel: { formatter: (v: number) => signed(v, 1) },
    },
    tooltip: {
      trigger: "item",
      formatter: (p: { seriesName: string; value: [number, number] }) =>
        `${p.seriesName} · age ${p.value[0]} · ${signed(p.value[1], 3)}s`,
    },
    series,
  };
}

export function DegChart({ compounds, points }: { compounds: CompoundDeg[]; points: DegPoint[] }) {
  const option = useMemo(() => buildOption(compounds, points), [compounds, points]);
  const summary = compounds
    .filter((c) => c.line)
    .map((c) => `${compoundInfo(c.compound).label} ${signed(c.deg_per_lap ?? 0, 3)} seconds per lap`)
    .join(", ");
  return (
    <EChart
      option={option}
      replace
      label={`Tyre degradation: ${summary || "no fitted lines"}`}
      className="h-[clamp(16rem,22vw,22rem)] w-full"
    />
  );
}
