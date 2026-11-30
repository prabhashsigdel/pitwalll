// Dates, clocks and countdowns for the schedule pages and the session bar.

import { useEffect, useState } from "react";

const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}

/** "2026-11-06", "2026-11-08" -> "06 – 08 NOV"; across months "30 OCT – 01 NOV". */
export function dateRange(start: string, end: string): string {
  const [, m1, d1] = parts(start);
  const [, m2, d2] = parts(end);
  const dd = (d: number) => String(d).padStart(2, "0");
  return m1 === m2 ? `${dd(d1)} – ${dd(d2)} ${MON[m2 - 1]}` : `${dd(d1)} ${MON[m1 - 1]} – ${dd(d2)} ${MON[m2 - 1]}`;
}

/** "2026-03-08" -> "08 Mar" */
export function shortDate(iso: string): string {
  const [, m, d] = parts(iso);
  const mon = MON[m - 1];
  return `${String(d).padStart(2, "0")} ${mon[0]}${mon.slice(1).toLowerCase()}`;
}

/** A Date at the track: UTC time shifted by the track's offset, read with getUTC*(). */
export function hhmm(date: Date, offsetMin: number | null): string {
  const d = offsetMin === null ? date : new Date(date.getTime() + offsetMin * 60_000);
  const h = offsetMin === null ? d.getHours() : d.getUTCHours();
  const m = offsetMin === null ? d.getMinutes() : d.getUTCMinutes();
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** "Sat 18:00" in the viewer's own time zone. */
export function localSession(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString(undefined, { weekday: "short" });
  return `${day} ${hhmm(d, null)}`;
}

/** The current time, ticking once a second (only while mounted). */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** Time until `iso` as [hours, minutes, seconds]; null once it has started. */
export function countdown(iso: string, now: Date): [number, number, number] | null {
  const ms = new Date(iso).getTime() - now.getTime();
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
}

/** Time until `iso`, read at a glance: "3d 23h" beyond a day, "4h 12m" beyond an hour,
 *  "12:04" (minutes:seconds) in the last hour; null once it has started. */
export function countdownLabel(iso: string, now: Date): string | null {
  const left = countdown(iso, now);
  if (!left) return null;
  const [h, m, s] = left;
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h >= 1) return `${h}h ${m}m`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** The viewer's timezone abbreviation, e.g. "GMT+5:45" or "CET", for labelling local times. */
export const LOCAL_TZ =
  new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? "local";
