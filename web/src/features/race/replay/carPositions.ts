// Where every car is on the track outline at a moment of the race, worked out from lap
// and sector times (there is no GPS in the replay payload).
//
// The board's clock is the fractional lap `t`; it maps onto session time by gliding
// between the leader's lap-end times, so at a whole `t` the leader is on the line, just
// as the timing tower shows. Each car then sits where its own lap says it should: it
// crosses each sector line exactly when the sector times put it there, and moves at an
// even pace in between. Laps without all three sectors are spread evenly over the lap.

import type { Circuit, Replay, ReplayDriver } from "../../../api/types";

type Pt = [number, number];

export interface Track {
  pts: Pt[]; // closed: the first point repeated at the end
  cum: number[]; // distance along the outline to each point
  /** distance at the start line, sector 2 line, sector 3 line, and once round */
  marks: [number, number, number, number];
}

export type CarState = "running" | "pit" | "finished" | "retired";

export interface CarAt {
  code: string;
  x: number;
  y: number;
  state: CarState;
  /** laps run plus the share of the current one, for live order */
  progress: number;
  /** session time the car last crossed the line (breaks ties between finishers) */
  crossed: number;
}

export function buildTrack(c: Circuit): Track {
  const pts: Pt[] = [...c.points, c.points[0]];
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  const [a, b] = c.sectors;
  const ok = a != null && b != null && 0 < a && a < b && b < c.points.length;
  // without sector lines, treat the lap as three equal thirds
  const marks: Track["marks"] = ok ? [0, cum[a], cum[b], len] : [0, len / 3, (2 * len) / 3, len];
  return { pts, cum, marks };
}

export function pointAt(track: Track, dist: number): Pt {
  const { pts, cum } = track;
  const len = cum[cum.length - 1];
  const d = ((dist % len) + len) % len;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo] || 1;
  const k = (d - cum[lo]) / seg;
  return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * k, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * k];
}

/** Session time for the board's fractional lap `t`. */
export function sessionTime(r: Replay, t: number): number | null {
  const end = (lap: number) => r.laps[lap - 1]?.leader_elapsed ?? null;
  const L = Math.floor(t);
  const a = end(L);
  const b = end(L + 1);
  if (a === null) return null;
  if (b === null) return a;
  return a + (t - L) * (b - a);
}

/** The board's fractional lap for session time T (the inverse of sessionTime). */
export function lapAt(r: Replay, T: number): number {
  const ends = r.laps.map((l) => l.leader_elapsed);
  let L = 1;
  while (L < ends.length && (ends[L] ?? Number.POSITIVE_INFINITY) <= T) L++;
  const a = ends[L - 1];
  const b = ends[L];
  if (a == null || b == null || b <= a) return L;
  return L + Math.min(1, Math.max(0, (T - a) / (b - a)));
}

const SECTOR_SLACK_S = 1; // sector times must add up to the lap time within this

/** Where a car is at session time T: distance along the outline, in-pit flag, laps done. */
function carAt(d: ReplayDriver, T: number, track: Track): Omit<CarAt, "x" | "y" | "code"> & { dist: number } {
  const [m0, m1, m2, m3] = track.marks;
  let crossed = Number.NEGATIVE_INFINITY;
  let done = 0;
  for (const l of d.laps) {
    if (l.elapsed === null || l.lap_time === null) continue;
    const start = l.elapsed - l.lap_time;
    if (T < start) break;
    if (T >= l.elapsed) {
      crossed = l.elapsed;
      done = l.lap;
      continue;
    }
    const into = T - start;
    let share: number; // 0..1 of the way round
    let sector = 0;
    const { s1, s2, s3 } = l;
    if (s1 !== null && s2 !== null && s3 !== null && Math.abs(s1 + s2 + s3 - l.lap_time) < SECTOR_SLACK_S) {
      if (into < s1) share = (m0 + (into / s1) * (m1 - m0)) / m3;
      else if (into < s1 + s2) {
        sector = 1;
        share = (m1 + ((into - s1) / s2) * (m2 - m1)) / m3;
      } else {
        sector = 2;
        share = (m2 + Math.min(1, (into - s1 - s2) / s3) * (m3 - m2)) / m3;
      }
    } else {
      share = into / l.lap_time;
      sector = Math.min(2, Math.floor(share * 3));
    }
    const pit = (l.pit_in && sector === 2) || (l.pit_out && sector === 0);
    return { dist: share * m3, state: pit ? "pit" : "running", progress: l.lap - 1 + share, crossed };
  }
  // before the first lap, or past the last one the car ran
  const state: CarState = done === 0 ? "running" : d.finished ? "finished" : "retired";
  return { dist: 0, state, progress: done, crossed };
}

/** Every car's spot at the board's fractional lap `t`, in live race order. Cars that
 *  retired are left out of the map (`onTrack`) but kept at the foot of the order. */
export function carsAt(r: Replay, t: number, track: Track): CarAt[] {
  const T = sessionTime(r, t);
  if (T === null) return [];
  const cars = r.drivers.map((d) => {
    const c = carAt(d, T, track);
    const [x, y] = pointAt(track, c.dist);
    return { code: d.code, x, y, state: c.state, progress: c.progress, crossed: c.crossed };
  });
  const out = (c: CarAt) => (c.state === "retired" ? 1 : 0);
  return cars.sort((a, b) => out(a) - out(b) || b.progress - a.progress || a.crossed - b.crossed);
}
