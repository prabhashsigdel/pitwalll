// The race's story as a list of moments, each pinned to the lap it became true, so the
// board can show only what has happened by the current lap:
//
// - pit stops (tyres on and off, places lost, cheap stops under a safety car), from the replay
// - undercuts and overcuts, from /battles, on the lap the result was read off
// - costly laps: a lap well off the driver's own pace around it, with the sector it went in,
//   unless most of the field was slow that lap too (rain, a yellow nobody logged)
// - tyre wear: drivers clearly harder or kinder on a compound than the field (/deg), and
//   stints that fell off a cliff, told once the stint is over
// - the winner's strategy at the flag

import type { Battle, Deg, Replay, ReplayDriver, ReplayLap, Tone } from "../../../api/types";
import { compoundInfo } from "../../../lib/format";

export type StoryKind = "pit" | "battle" | "pace" | "tyre" | "finish";

export interface StoryItem {
  id: string;
  lap: number;
  kind: StoryKind;
  tag: string; // the short label on the item
  codes: string[]; // drivers involved, first is the subject
  title: string;
  detail: string;
  tone: Tone;
}

const LOSS_S = 1.2; // a lap this much off the driver's own pace counts as costly
const FIELD_SHARE = 0.3; // ...unless this share of the field lost as much that lap
const WINDOW = 4; // laps either side used for the driver's own pace
const MIN_REF_LAPS = 3;

const letter = (c: string) => compoundInfo(c).letter;
const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function pitStops(r: Replay): StoryItem[] {
  const out: StoryItem[] = [];
  for (const d of r.drivers) {
    let stop = 0;
    d.laps.forEach((l, i) => {
      const next = d.laps[i + 1];
      if (!l.pit_in || !next) return;
      stop += 1;
      const status = r.laps[l.lap - 1]?.status;
      const cheap = status === "sc" || status === "vsc";
      const places = l.position !== null && next.position !== null ? next.position - l.position : null;
      const parts = [`${compoundInfo(l.compound).label} → ${compoundInfo(next.compound).label}`, `stop ${stop}`];
      if (places !== null && l.position !== null) parts.push(places > 0 ? `P${l.position} → P${next.position}` : `holds P${l.position}`);
      if (cheap) parts.push(`under the ${status === "sc" ? "safety car" : "VSC"}`);
      out.push({
        id: `pit-${d.code}-${l.lap}`,
        lap: l.lap,
        kind: "pit",
        tag: "Pit",
        codes: [d.code],
        title: `${d.code} pits`,
        detail: parts.join(" · "),
        tone: cheap ? "good" : "neutral",
      });
    });
  }
  return out;
}

function battleItems(battles: Battle[]): StoryItem[] {
  return battles
    .filter((b) => b.result_code && b.judged_lap !== null)
    .map((b) => {
      const gained = b.gained !== null && Math.abs(b.gained) >= 0.1 ? ` (${b.gained > 0 ? "+" : "−"}${Math.abs(b.gained).toFixed(1)}s)` : "";
      return {
        id: `battle-${b.attacker}-${b.defender}-${b.attacker_pit_lap}`,
        lap: b.judged_lap!,
        kind: "battle" as const,
        tag: b.result_code?.startsWith("overcut") ? "Overcut" : b.type_code === "undercut_window" ? "Undercut" : b.type,
        codes: [b.attacker, b.defender],
        title: `${b.attacker} vs ${b.defender}: ${b.result}${gained}`,
        detail: `${b.type} · ${b.attacker} stopped lap ${b.attacker_pit_lap}${b.defender_pit_lap ? `, ${b.defender} lap ${b.defender_pit_lap}` : ""} · ${b.gap_before_text} → ${b.gap_after_text}`,
        tone: b.tone,
      };
    });
}

const clean = (l: ReplayLap, r: Replay) =>
  l.lap > 1 && l.lap_time !== null && !l.pit_in && !l.pit_out && r.laps[l.lap - 1]?.status === "green";

/** Seconds a lap lost against the driver's own clean laps around it, per sector too. */
function lossOf(d: ReplayDriver, i: number, r: Replay): { lap: number; sectors: (number | null)[] } | null {
  const l = d.laps[i];
  if (!clean(l, r)) return null;
  const near = d.laps.slice(Math.max(0, i - WINDOW), i + WINDOW + 1).filter((x) => x !== l && clean(x, r));
  if (near.length < MIN_REF_LAPS) return null;
  const ref = median(near.map((x) => x.lap_time!));
  const sectors = (["s1", "s2", "s3"] as const).map((k) => {
    const v = near.map((x) => x[k]).filter((x): x is number => x !== null);
    return l[k] !== null && v.length >= MIN_REF_LAPS ? l[k]! - median(v) : null;
  });
  return { lap: l.lap_time! - ref, sectors };
}

function costlyLaps(r: Replay): StoryItem[] {
  const losses = new Map<number, { d: ReplayDriver; i: number; loss: NonNullable<ReturnType<typeof lossOf>> }[]>();
  for (const d of r.drivers) {
    d.laps.forEach((l, i) => {
      const loss = lossOf(d, i, r);
      if (loss && loss.lap >= LOSS_S) losses.set(l.lap, [...(losses.get(l.lap) ?? []), { d, i, loss }]);
    });
  }
  const out: StoryItem[] = [];
  for (const [lap, hits] of losses) {
    const running = r.drivers.filter((d) => d.laps.some((l) => l.lap === lap)).length;
    if (hits.length > running * FIELD_SHARE) continue; // the whole field was slow: conditions, not a mistake
    for (const { d, i, loss } of hits) {
      const l = d.laps[i];
      const prev = d.laps[i - 1];
      const worst = loss.sectors.reduce<number | null>((w, v, k) => (v !== null && (w === null || v > loss.sectors[w]!) ? k : w), null);
      const parts = [worst !== null ? `mostly in sector ${worst + 1} (+${loss.sectors[worst]!.toFixed(1)}s)` : "slow lap"];
      if (prev?.position != null && l.position != null && l.position > prev.position) parts.push(`P${prev.position} → P${l.position}`);
      if (l.deleted) parts.push("lap time deleted");
      out.push({
        id: `pace-${d.code}-${lap}`,
        lap,
        kind: "pace",
        tag: "Time lost",
        codes: [d.code],
        title: `${d.code} loses ${loss.lap.toFixed(1)}s`,
        detail: parts.join(" · "),
        tone: "bad",
      });
    }
  }
  return out;
}

/** Last lap of each stint, keyed by stint number (1 = first). */
function stintEnds(d: ReplayDriver): Map<number, { lap: number; compound: string }> {
  const ends = new Map<number, { lap: number; compound: string }>();
  let stint = 1;
  d.laps.forEach((l, i) => {
    if (i > 0 && d.laps[i - 1].pit_in) stint += 1;
    ends.set(stint, { lap: l.lap, compound: l.compound });
  });
  return ends;
}

function tyreItems(r: Replay, deg: Deg): StoryItem[] {
  const byCode = new Map(r.drivers.map((d) => [d.code, d]));
  const out: StoryItem[] = [];
  for (const x of deg.drivers) {
    const harder = x.ci_low > 0;
    if (!harder && x.ci_high >= 0) continue; // not clearly different from the field
    const d = byCode.get(x.driver);
    const last = d?.laps.filter((l) => l.compound === x.compound).at(-1);
    if (!last) continue;
    const name = compoundInfo(x.compound).label.toLowerCase();
    out.push({
      id: `tyre-${x.driver}-${x.compound}`,
      lap: last.lap,
      kind: "tyre",
      tag: "Tyres",
      codes: [x.driver],
      // the model is fitted on clean laps only (no SC, pit or traffic laps), so say so
      title: harder ? `${x.driver} struggled on the ${name}` : `${x.driver} was kind to the ${name} overall`,
      detail: `${Math.abs(x.deg_vs_field).toFixed(2)}s/lap ${harder ? "more" : "less"} wear than the field over ${x.n_laps} clean laps`,
      tone: harder ? "bad" : "good",
    });
  }
  for (const c of deg.cliffs) {
    const d = byCode.get(c.driver);
    const end = d && stintEnds(d).get(c.stint);
    if (!end) continue;
    const damage = c.kind === "probable_damage";
    out.push({
      id: `cliff-${c.driver}-${c.stint}`,
      lap: end.lap,
      kind: "tyre",
      tag: damage ? "Damage?" : "Tyre cliff",
      codes: [c.driver],
      title: damage ? `${c.driver}: likely damage on the ${compoundInfo(c.compound).label.toLowerCase()}` : `${c.driver}'s ${compoundInfo(c.compound).label.toLowerCase()} fell off a cliff`,
      detail: `the end of stint ${c.stint} ran ${c.avg_excess_s.toFixed(1)}s/lap off its trend`,
      tone: "bad",
    });
  }
  return out;
}

function finish(r: Replay): StoryItem[] {
  const winner = r.drivers.find((d) => d.final_position === 1);
  if (!winner) return [];
  const seq: string[] = [];
  winner.laps.forEach((l, i) => {
    if (i === 0 || l.pit_out) seq.push(letter(l.compound));
  });
  const stops = winner.laps.filter((l) => l.pit_in).length;
  return [{
    id: "finish",
    lap: r.total_laps,
    kind: "finish",
    tag: "Flag",
    codes: [winner.code],
    title: `${winner.code} wins`,
    detail: `${stops === 0 ? "no stops" : `${stops}-stop`} · ${seq.join(" → ")}`,
    tone: "good",
  }];
}

/** Every moment of the race, oldest first (same lap: in the order the kinds are listed). */
export function buildStory(r: Replay, battles: Battle[] | undefined, deg: Deg | undefined): StoryItem[] {
  const all = [
    ...pitStops(r),
    ...(battles ? battleItems(battles) : []),
    ...costlyLaps(r),
    ...(deg ? tyreItems(r, deg) : []),
    ...finish(r),
  ];
  return all.sort((a, b) => a.lap - b.lap);
}

/** Drivers grouped by the tyres they have run up to lap L, e.g. "S → H": NOR, PIA. */
export function strategyGroups(r: Replay, L: number): { seq: string[]; codes: string[] }[] {
  const groups = new Map<string, { seq: string[]; codes: string[] }>();
  for (const d of r.drivers) {
    const seq: string[] = [];
    for (const l of d.laps) {
      if (l.lap > L) break;
      if (seq.length === 0 || l.pit_out) seq.push(l.compound);
    }
    if (!seq.length) continue;
    const key = seq.join(">");
    groups.set(key, { seq, codes: [...(groups.get(key)?.codes ?? []), d.code] });
  }
  return [...groups.values()].sort((a, b) => b.codes.length - a.codes.length);
}
