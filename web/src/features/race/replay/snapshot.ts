// The timing screen at the end of lap L, worked out from the replay payload.
//
// A driver's "current lap" is their lap L, or the last one they completed when they are
// lapped (finished the race with fewer laps) or retired. Cars on the leader's lap are
// ordered by the timing position at the end of the lap; lapped cars follow, most laps
// first; retired cars sit at the bottom.

import type { Replay, ReplayDriver, ReplayLap, ReplayLapMeta, Team } from "../../../api/types";

/** How a time compares with everything run so far: the race's best (purple), the driver's
 *  own best (green), or neither. */
export type Best = "overall" | "personal" | "none";

export type RowState = "running" | "pit" | "outlap" | "lapped" | "retired";

export interface Row {
  code: string;
  number: string | null;
  team: Team;
  pos: number;
  posDelta: number; // places gained since the previous lap (negative = lost)
  lap: ReplayLap;
  lapsDown: number;
  state: RowState;
  gap: number | null; // to the leader, s (null when not on the same lap)
  interval: number | null; // to the car ahead, s
  best: number | null; // best lap so far
  lastBest: Best;
  sectors: [Best, Best, Best];
  stops: number;
}

export interface Snapshot {
  lap: number;
  meta: ReplayLapMeta | undefined;
  rows: Row[];
  fastest: { code: string; time: number } | null;
}

interface Placed {
  d: ReplayDriver;
  cur: ReplayLap;
}

const big = (v: number | null) => (v === null ? Number.POSITIVE_INFINITY : v);

function current(d: ReplayDriver, L: number): ReplayLap | null {
  let cur: ReplayLap | null = null;
  for (const l of d.laps) {
    if (l.lap > L) break;
    cur = l;
  }
  return cur;
}

/** Drivers in timing order at the end of lap L. */
export function order(r: Replay, L: number): Placed[] {
  const placed = r.drivers.flatMap((d) => {
    const cur = current(d, L);
    return cur ? [{ d, cur }] : [];
  });
  const retired = (p: Placed) => p.cur.lap < L && !p.d.finished;
  return placed.sort((a, b) => {
    const ra = retired(a) ? 1 : 0;
    const rb = retired(b) ? 1 : 0;
    if (ra !== rb) return ra - rb;
    if (a.cur.lap !== b.cur.lap) return b.cur.lap - a.cur.lap;
    return big(a.cur.position) - big(b.cur.position) || big(a.cur.elapsed) - big(b.cur.elapsed);
  });
}

function stateOf(p: Placed, L: number): RowState {
  if (p.cur.lap < L) return p.d.finished ? "lapped" : "retired";
  if (p.cur.pit_in) return "pit";
  if (p.cur.pit_out) return "outlap";
  return "running";
}

interface Bests {
  lap: number | null;
  s: [number | null, number | null, number | null];
  stops: number;
}

const min = (a: number | null, b: number | null) => (b === null ? a : a === null ? b : Math.min(a, b));

/** Best lap and sectors a driver has run up to lap L (deleted laps don't count). */
function bestsUpTo(d: ReplayDriver, L: number): Bests {
  const out: Bests = { lap: null, s: [null, null, null], stops: 0 };
  for (const l of d.laps) {
    if (l.lap > L) break;
    if (l.pit_in) out.stops += 1;
    if (l.deleted) continue;
    out.lap = min(out.lap, l.lap_time);
    out.s = [min(out.s[0], l.s1), min(out.s[1], l.s2), min(out.s[2], l.s3)];
  }
  return out;
}

function rate(value: number | null, personal: number | null, overall: number | null): Best {
  if (value === null) return "none";
  if (overall !== null && value <= overall) return "overall";
  if (personal !== null && value <= personal) return "personal";
  return "none";
}

export function snapshot(r: Replay, L: number): Snapshot {
  const placed = order(r, L);
  const before = new Map(order(r, L - 1).map((p, i) => [p.d.code, i + 1]));
  const bests = new Map(placed.map((p) => [p.d.code, bestsUpTo(p.d, L)]));

  // the race's best lap / sectors so far
  let overallLap: number | null = null;
  let fastest: Snapshot["fastest"] = null;
  const overallS: [number | null, number | null, number | null] = [null, null, null];
  for (const [code, b] of bests) {
    if (b.lap !== null && (overallLap === null || b.lap < overallLap)) {
      overallLap = b.lap;
      fastest = { code, time: b.lap };
    }
    overallS[0] = min(overallS[0], b.s[0]);
    overallS[1] = min(overallS[1], b.s[1]);
    overallS[2] = min(overallS[2], b.s[2]);
  }

  const leader = placed[0]?.cur.elapsed ?? null;
  let prevGap: number | null = null;
  const rows = placed.map((p, i): Row => {
    const b = bests.get(p.d.code)!;
    const sameLap = p.cur.lap === L && p.cur.elapsed !== null && leader !== null;
    const gap = sameLap ? p.cur.elapsed! - leader : null;
    const interval = gap !== null && prevGap !== null ? gap - prevGap : null;
    prevGap = gap;
    const pos = i + 1;
    const prevPos = before.get(p.d.code);
    return {
      code: p.d.code,
      number: p.d.number,
      team: p.d.team,
      pos,
      posDelta: prevPos === undefined ? 0 : prevPos - pos,
      lap: p.cur,
      lapsDown: L - p.cur.lap,
      state: stateOf(p, L),
      gap,
      interval,
      best: b.lap,
      lastBest: p.cur.lap === L && !p.cur.deleted ? rate(p.cur.lap_time, b.lap, overallLap) : "none",
      sectors:
        p.cur.lap === L && !p.cur.deleted
          ? [rate(p.cur.s1, b.s[0], overallS[0]), rate(p.cur.s2, b.s[1], overallS[1]), rate(p.cur.s3, b.s[2], overallS[2])]
          : ["none", "none", "none"],
      stops: b.stops,
    };
  });

  return { lap: L, meta: r.laps[L - 1], rows, fastest };
}

/** The stints a driver has run up to lap L: compound and laps on it. */
export function stintsUpTo(d: ReplayDriver, L: number): { compound: string; laps: number; current: boolean }[] {
  const out: { compound: string; laps: number; current: boolean }[] = [];
  for (const l of d.laps) {
    if (l.lap > L) break;
    const last = out[out.length - 1];
    if (last && last.compound === l.compound && !l.pit_out) last.laps += 1;
    else out.push({ compound: l.compound, laps: 1, current: false });
  }
  if (out.length) out[out.length - 1].current = true;
  return out;
}
