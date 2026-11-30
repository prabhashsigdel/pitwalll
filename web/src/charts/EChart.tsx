// One ECharts canvas: created on mount with the pitwall theme, updated when `option`
// changes, resized with its box, disposed on unmount. Animation is off when the OS asks
// for reduced motion. Callers build the option; this component owns the lifecycle.

import { useEffect, useRef } from "react";
import { useReducedMotion } from "@/motion/useReducedMotion";
import { echarts, type ChartOption } from "./echarts";
import { useTheme } from "@/lib/theme";
import { registerTheme } from "./theme";

// First render draws in (lines wipe left to right, bars grow); later updates are quick.
const ANIMATION = {
  animationDuration: 800,
  animationEasing: "cubicOut",
  animationDurationUpdate: 300,
  animationEasingUpdate: "cubicOut",
} as const;

type Props = {
  option: ChartOption;
  /** Accessible summary of what the chart shows (canvas content isn't read out). */
  label: string;
  className?: string;
  /** Replace the whole option on update instead of merging (use when series come and go). */
  replace?: boolean;
};

export function EChart({ option, label, className = "h-72 w-full", replace = false }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const reduced = useReducedMotion();
  const theme = useTheme();

  // create / dispose (again on a theme switch: ECharts themes are fixed at init)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const instance = echarts.init(el, registerTheme(theme), { renderer: "canvas" });
    chart.current = instance;
    const ro = new ResizeObserver(() => instance.resize());
    ro.observe(el);
    return () => {
      ro.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, [theme]);

  // data / option updates
  useEffect(() => {
    chart.current?.setOption({ ...ANIMATION, animation: !reduced, ...option }, { notMerge: replace, lazyUpdate: true });
  }, [option, reduced, replace, theme]);

  return <div ref={box} role="img" aria-label={label} className={className} />;
}
