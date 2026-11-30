// A strategy plan: stints that add up to the driver's race distance. Pure helpers for the
// builder (moving a pit lap, swapping a compound, race scenarios) and the URL form "M20-H51".

import type { StintIn } from "../../api/types";

export type Stint = StintIn;

const LETTER: Record<string, string> = { SOFT: "S", MEDIUM: "M", HARD: "H", INTERMEDIATE: "I", WET: "W" };
const FROM_LETTER = Object.fromEntries(Object.entries(LETTER).map(([k, v]) => [v, k]));

export const total = (p: Stint[]) => p.reduce((s, x) => s + x.laps, 0);

export function encodePlan(p: Stint[]): string {
  return p.map((s) => `${LETTER[s.compound] ?? "?"}${s.laps}`).join("-");
}

/** "M20-H51" -> stints, or null when malformed or not adding up to `laps`. */
export function decodePlan(text: string, laps: number): Stint[] | null {
  const parts = text.split("-").map((x) => /^([SMHIW])(\d+)$/.exec(x));
  if (parts.length === 0 || parts.some((m) => m === null)) return null;
  const plan = parts.map((m) => ({ compound: FROM_LETTER[m![1]], laps: Number(m![2]) }));
  return plan.every((s) => s.laps >= 1) && total(plan) === laps ? plan : null;
}

/** Pit laps: the lap each stint but the last ends on. */
export function boundaries(p: Stint[]): number[] {
  const out: number[] = [];
  let lap = 0;
  for (const s of p.slice(0, -1)) out.push((lap += s.laps));
  return out;
}

/** Move pit stop `i` to end on `lap`; neighbouring stints keep at least one lap. */
export function moveBoundary(p: Stint[], i: number, lap: number): Stint[] {
  const b = boundaries(p);
  const lo = (b[i - 1] ?? 0) + 1;
  const hi = (b[i + 1] ?? total(p)) - 1;
  const next = Math.min(hi, Math.max(lo, lap));
  if (next === b[i]) return p;
  const shift = next - b[i];
  return p.map((s, k) => (k === i ? { ...s, laps: s.laps + shift } : k === i + 1 ? { ...s, laps: s.laps - shift } : s));
}

export function setCompound(p: Stint[], i: number, compound: string): Stint[] {
  return p.map((s, k) => (k === i ? { ...s, compound } : s));
}

/** Add a stop: the longest stint is cut in half, the new half on another compound. */
export function addStop(p: Stint[], compounds: string[]): Stint[] {
  const i = p.reduce((best, s, k) => (s.laps > p[best].laps ? k : best), 0);
  const s = p[i];
  if (s.laps < 2) return p;
  const first = Math.ceil(s.laps / 2);
  const other = compounds.find((c) => c !== s.compound) ?? s.compound;
  return [...p.slice(0, i), { ...s, laps: first }, { compound: other, laps: s.laps - first }, ...p.slice(i + 1)];
}

/** Remove the last stop: the last two stints merge onto the earlier compound. */
export function removeStop(p: Stint[]): Stint[] {
  if (p.length < 2) return p;
  const a = p[p.length - 2];
  const b = p[p.length - 1];
  return [...p.slice(0, -2), { compound: a.compound, laps: a.laps + b.laps }];
}

export const samePlan = (a: Stint[], b: Stint[]) => encodePlan(a) === encodePlan(b);

// --- race scenarios: one-click plans built from this race's own data -----------------

/** Contiguous lap ranges, e.g. SC laps 17..25 -> [{ from: 17, to: 25 }]. */
export function ranges(laps: number[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const l of [...laps].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && l === last.to + 1) last.to = l;
    else out.push({ from: l, to: l });
  }
  return out;
}

/** Stop two laps before the rival's first stop, keeping the driver's tyres. */
export function undercut(p: Stint[], rival: Stint[]): Stint[] | null {
  if (p.length < 2 || rival.length < 2) return null;
  const next = moveBoundary(p, 0, boundaries(rival)[0] - 2);
  return samePlan(next, p) ? null : next;
}

/** The same stint lengths with the compounds in the opposite order. */
export function opposite(p: Stint[]): Stint[] | null {
  const comps = p.map((s) => s.compound).reverse();
  const next = p.map((s, i) => ({ ...s, compound: comps[i] }));
  return samePlan(next, p) ? null : next;
}

/** One more stop than the real plan (split the longest stint), or one fewer when it already
 *  stopped twice or more. */
export function stopsSwing(p: Stint[], compounds: string[]): { plan: Stint[]; label: string } | null {
  const next = p.length <= 2 ? addStop(p, compounds) : removeStop(p);
  if (samePlan(next, p) || new Set(next.map((s) => s.compound)).size < 2) return null;
  return { plan: next, label: next.length > p.length ? `${next.length - 1}-stop attack` : `${next.length - 1}-stop` };
}

/** Move the stop nearest the first neutralised lap onto it, when no stop falls in the window. */
export function pitUnderNeutral(p: Stint[], neutral: number[]): Stint[] | null {
  if (p.length < 2 || neutral.length === 0) return null;
  const set = new Set(neutral);
  const stops = boundaries(p);
  if (stops.some((l) => set.has(l) || set.has(l + 1))) return null;
  const target = Math.min(...neutral);
  const i = stops.reduce((best, l, k) => (Math.abs(l - target) < Math.abs(stops[best] - target) ? k : best), 0);
  const next = moveBoundary(p, i, target);
  return samePlan(next, p) ? null : next;
}
