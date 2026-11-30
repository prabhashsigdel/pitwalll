// Shared wording and number formats for the predictions page.

import type { ForecastStage } from "../../api/types";

export const STAGE_LABEL: Record<ForecastStage, string> = {
  pre: "Pre-practice",
  practice: "Post-practice",
  quali: "Post-quali",
};

export const STAGE_BLURB: Record<ForecastStage, string> = {
  pre: "Season form and circuit history only: recent race pace, recent grid slots, how each driver usually goes here.",
  practice: "Adds practice pace: best soft-tyre laps for one lap, long runs for race pace.",
  quali: "Adds the real starting grid (penalties included); qualifying laps sharpen race pace.",
};

/** 0.354 -> "35%", tiny non-zero chances -> "<1%". */
export function pct(v: number | null | undefined): string {
  if (v === null || v === undefined) return "–";
  if (v > 0 && v < 0.005) return "<1%";
  return `${Math.round(v * 100)}%`;
}

/** ISO time -> "Mon 16 Nov 21:44" in the viewer's own time zone. */
export function localStamp(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short" });
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day} ${time}`;
}
