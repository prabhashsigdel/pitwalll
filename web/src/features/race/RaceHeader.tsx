// Race header (round line, name, badges, race picker) and the four stat cards.

import type { ReactNode } from "react";
import { useCircuits, useRace } from "../../api/hooks";
import type { RaceHeader as RaceHeaderData } from "../../api/types";
import { ErrorState } from "../../components/states";
import { sectorPaths } from "../../components/TrackMap3D";
import { Badge } from "../../components/ui/badge";
import { Card } from "../../components/ui/card";
import { TeamStrip } from "../../components/ui/team-strip";
import { fixed, raceDate } from "../../lib/format";
import { Reveal } from "../../motion/Reveal";
import { ScrambleNumber } from "../../motion/ScrambleNumber";
import { HeaderSkeleton } from "./RacePageSkeleton";

function Badges({ race }: { race: RaceHeaderData }) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {race.is_reliable === true && <Badge kind="ok">Reliable</Badge>}
      {race.is_reliable === false && <Badge kind="bad">Unreliable · {race.unreliable_reason}</Badge>}
      {race.fuel?.source === "estimated" && <Badge kind="ok">Fuel estimated</Badge>}
      {race.fuel?.source === "fixed" && (
        <Badge kind="warn" title="This race's own fuel estimate was out of range, so the season value is used">
          Fuel fixed
        </Badge>
      )}
      {race.red_flag_laps.map((lap) => (
        <Badge key={lap} kind="accent">Red flag lap {lap}</Badge>
      ))}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub: ReactNode }) {
  return (
    <Card label={label}>
      <div className="mt-2 font-display text-stat font-medium">{value}</div>
      <p className="mt-1 text-sm text-muted">{sub}</p>
    </Card>
  );
}

function StatCards({ race }: { race: RaceHeaderData }) {
  const { winner, fuel, track_temp: temp } = race;
  const fuelSub = !fuel
    ? "no fuel model"
    : fuel.source === "estimated"
      ? `Own estimate · 95% CI ${fixed(fuel.ci_low, 3)} – ${fixed(fuel.ci_high, 3)}`
      : `Season fallback · own estimate ${fixed(fuel.own_estimate, 3)} was out of range`;
  return (
    <Reveal className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Stat
        label="Winner"
        value={
          winner ? (
            <span className="flex items-center gap-2.5">
              <TeamStrip colour={winner.team.colour} className="h-7" />
              <span>{winner.code}</span>
              <span className="truncate text-base font-semibold text-muted">{winner.team.name}</span>
            </span>
          ) : (
            "–"
          )
        }
        sub={winner?.strategy ?? "no classified winner"}
      />
      <Stat
        label="Fuel + track"
        value={fuel ? <><ScrambleNumber text={fuel.value.toFixed(3)} /> <span className="text-base font-semibold text-muted">s/lap</span></> : "–"}
        sub={fuelSub}
      />
      <Stat
        label="Track temp"
        value={
          <>
            {fixed(temp.first_10, 1)}° <span className="text-muted" aria-label="to">→</span> {fixed(temp.last_10, 1)}°
            <span className="text-base font-semibold text-muted">C</span>
          </>
        }
        sub="First 10 → last 10 laps"
      />
      <Stat
        label="Model fit"
        value={<>R² <ScrambleNumber text={fixed(race.r_squared, 2)} /></>}
        sub={`${race.clean_laps ?? "–"} clean laps · ${race.drivers_in_model} drivers`}
      />
    </Reveal>
  );
}

const SECTOR_COLOURS = ["#ff4a40", "#1e9bff", "#ffd400"];

/** The circuit as a flat outline in a recessed panel, each timing sector in its colour;
 *  nothing until the outlines exist. */
function TrackPanel({ round }: { round: number }) {
  const circuit = useCircuits().data?.circuits.find((c) => c.round === round);
  if (!circuit) return null;
  const { w, h } = circuit.view;
  const pad = w * 0.06;
  const sectors = sectorPaths(circuit);
  return (
    <figure>
      <div className="rounded-[10px] border border-line bg-inner p-4">
        <svg
          viewBox={`${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`}
          className="mx-auto aspect-[16/9] w-full"
          role="img"
          aria-label={`${circuit.location} circuit outline, sectors 1 to 3 in red, blue and yellow`}
        >
          {sectors.map((pts, i) => (
            <path
              key={i}
              d={pts.map(([x, y], j) => `${j ? "L" : "M"}${x} ${y}`).join("")}
              fill="none"
              stroke={sectors.length === 3 ? SECTOR_COLOURS[i] : "currentColor"}
              strokeWidth={w / 90}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
        </svg>
      </div>
      <figcaption className="label mt-2 flex justify-between">
        <span>{circuit.length_km.toFixed(3)} km{circuit.corners.length > 0 && ` · ${circuit.corners.length} corners`}</span>
        <span className="flex gap-3" aria-label="Sector colours">
          {SECTOR_COLOURS.map((c, i) => <span key={c} style={{ color: c }}>S{i + 1}</span>)}
        </span>
      </figcaption>
    </figure>
  );
}

export function RaceHeader({ round }: { round: number }) {
  const race = useRace(round);
  if (race.isPending) return <HeaderSkeleton />;
  if (race.isError) return <ErrorState error={race.error} onRetry={() => race.refetch()} />;
  const r = race.data;
  return (
    <section aria-labelledby="race-title">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="min-w-0">
          <p className="eyebrow eyebrow-tick">
            Round {r.round} · {r.circuit} · {raceDate(r.date)}
          </p>
          <h1 id="race-title" className="mt-1 text-[32px] font-medium leading-[1.15] tracking-[-0.01em]">
            {r.event_name}
          </h1>
          <Badges race={r} />
        </div>
        <TrackPanel round={round} />
      </div>
      <StatCards race={r} />
    </section>
  );
}
