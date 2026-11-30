// "pitwall" ECharts themes (dark / light). Colours are read from the CSS tokens in index.css at first use,
// so the charts and the rest of the UI can't drift apart.

import type { Theme } from "../lib/theme";
import { echarts } from "./echarts";

export { cssColour } from "../lib/cssColour";


const FALLBACK = {
  text: "#e9ebee",
  muted: "#8d949e",
  line: "#20252c",
  lineStrong: "#323a44",
  surface: "#0e1013",
};

function token(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();
  return v || fallback;
}

const registered = new Set<Theme>();

/** Register the theme for the current colour mode once (needs the DOM, so it runs on first
 *  chart mount, not at import) and return its name. Each mode is its own ECharts theme. */
export function registerTheme(mode: Theme): string {
  const name = `pitwall-${mode}`;
  if (registered.has(mode)) return name;
  registered.add(mode);
  const text = token("text", FALLBACK.text);
  const muted = token("muted", FALLBACK.muted);
  const line = token("line", FALLBACK.line);
  const lineStrong = token("line-strong", FALLBACK.lineStrong);
  const surface = token("surface", FALLBACK.surface);
  const mono = getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || "monospace";

  const axis = {
    axisLine: { lineStyle: { color: lineStrong } },
    axisTick: { lineStyle: { color: lineStrong } },
    axisLabel: { color: muted, fontFamily: mono, fontSize: 11 },
    splitLine: { lineStyle: { color: line } },
    nameTextStyle: { color: muted, fontFamily: mono, fontSize: 11 },
  };

  echarts.registerTheme(name, {
    backgroundColor: "transparent",
    textStyle: { color: text, fontFamily: mono },
    grid: { left: 48, right: 16, top: 16, bottom: 36, containLabel: false },
    categoryAxis: axis,
    valueAxis: axis,
    timeAxis: axis,
    line: { symbol: "none", lineStyle: { width: 1.5 } },
    tooltip: {
      backgroundColor: surface,
      borderColor: lineStrong,
      borderWidth: 1,
      textStyle: { color: text, fontFamily: mono, fontSize: 12 },
      extraCssText: "border-radius: 4px; box-shadow: none;",
    },
    legend: { textStyle: { color: muted, fontFamily: mono, fontSize: 11 } },
    dataZoom: {
      borderColor: line,
      fillerColor: line,
      handleStyle: { color: muted, borderColor: lineStrong },
      textStyle: { color: muted },
      dataBackground: { lineStyle: { color: lineStrong }, areaStyle: { color: line } },
    },
  });
  return name;
}
