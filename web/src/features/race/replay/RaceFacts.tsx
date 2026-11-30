// The race so far, in the driver panel: a handful of facts that follow the replay lap,
// worked out from the same lap data the tower uses (no extra request).

import { memo } from "react";
import type { Replay } from "../../../api/types";
import { compoundInfo, lapTime, plural } from "../../../lib/format";
import type { Snapshot } from "./snapshot";

type Fact = { label: string; value: string; sub: string; cls?: string };

const NEUTRAL = { sc: "SC", vsc: "VSC", red: "Red" } as const;

function laps(n: number): string {
  return plural(n, "lap");
}

/** Every fact is up to and including lap `snap.lap`. */
function facts(data: Replay, snap: Snapshot): Fact[] {
  const L = snap.lap;
  const upTo = data.drivers.map((d) => ({ d, laps: d.laps.filter((l) => l.lap <= L) }));

  // laps led and lead changes
  const leaders = Array.from({ length: L }, (_, i) => upTo.find((x) => x.laps.find((l) => l.lap === i + 1)?.position === 1)?.d.code);
  const led = new Map<string, number>();
  leaders.forEach((c) => c && led.set(c, (led.get(c) ?? 0) + 1));
  const [topLeader, topLed] = [...led.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["–", 0];
  const changes = leaders.filter((c, i) => i > 0 && c && leaders[i - 1] && c !== leaders[i - 1]).length;

  // biggest climber since the end of lap 1
  const climbs = snap.rows
    .filter((r) => r.state !== "retired")
    .map((r) => {
      const first = data.drivers.find((d) => d.code === r.code)?.laps.find((l) => l.lap === 1)?.position;
      return { code: r.code, from: first ?? r.pos, gain: first ? first - r.pos : 0 };
    })
    .sort((a, b) => b.gain - a.gain);
  const climber = climbs[0];

  // neutralised laps by kind
  const neutral = { sc: 0, vsc: 0, red: 0 };
  data.laps.slice(0, L).forEach((m) => {
    if (m.status in neutral) neutral[m.status as keyof typeof neutral] += 1;
  });
  const neutralText = (Object.keys(NEUTRAL) as (keyof typeof NEUTRAL)[])
    .filter((k) => neutral[k] > 0)
    .map((k) => `${NEUTRAL[k]} ${neutral[k]}`)
    .join(" · ");

  // tyres on the cars still running
  const running = snap.rows.filter((r) => r.state !== "retired");
  const mix = new Map<string, number>();
  running.forEach((r) => mix.set(r.lap.compound, (mix.get(r.lap.compound) ?? 0) + 1));
  const tyres = [...mix.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${compoundInfo(c).letter} ${n}`).join(" · ");

  const stops = snap.rows.reduce((n, r) => n + r.stops, 0);
  const out = snap.rows.filter((r) => r.state === "retired");

  return [
    { label: "Most laps led", value: topLed ? topLeader : "–", sub: topLed ? `${laps(topLed)} of ${L}` : "no leader yet" },
    { label: "Lead changes", value: String(changes), sub: changes ? `${new Set(leaders.filter(Boolean)).size} different leaders` : "same leader all race" },
    climber && climber.gain > 0
      ? { label: "Biggest climber", value: `${climber.code} +${climber.gain}`, sub: `P${climber.from} after lap 1, P${climber.from - climber.gain} now`, cls: "text-good" }
      : { label: "Biggest climber", value: "–", sub: "nobody up on lap 1" },
    { label: "Fastest lap", value: snap.fastest ? lapTime(snap.fastest.time) : "–", sub: snap.fastest ? snap.fastest.code : "no clean lap yet", cls: "text-fastest" },
    { label: "Pit stops", value: String(stops), sub: `${plural(running.length, "car")} running` },
    { label: "Neutralised", value: neutralText ? laps(neutral.sc + neutral.vsc + neutral.red) : "0 laps", sub: neutralText || "green all the way" },
    { label: "Tyres now", value: tyres || "–", sub: "compound · cars on it" },
    { label: "Retired", value: String(out.length), sub: out.length ? out.map((r) => r.code).join(" · ") : "all still running", cls: out.length ? "text-accent-text" : undefined },
  ];
}

export const RaceFacts = memo(function RaceFacts({ data, snap }: { data: Replay; snap: Snapshot }) {
  return (
    <section aria-label={`The race so far, lap ${snap.lap}`} className="border-t border-line p-4">
      <p className="label">Race so far</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 @3xl:grid-cols-4">
        {facts(data, snap).map((f) => (
          <div key={f.label} className="rounded-md border border-line bg-inner/60 px-3 py-2.5">
            <dt className="label">{f.label}</dt>
            <dd className={`num mt-1 truncate text-lg font-semibold leading-tight ${f.cls ?? ""}`}>{f.value}</dd>
            <dd className="mt-0.5 truncate text-xs text-muted">{f.sub}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
});
