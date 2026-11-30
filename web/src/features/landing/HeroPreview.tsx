// The landing hero's product view, a full-width deck of what Pitwall actually shows, straight
// from the API. Left, the next round's circuit (outline from qualifying position data) on a
// recessed stage, start/finish marked, with its key numbers; right, how the front of the latest
// analysed race ran its tyres, one stint bar per driver.

import { useCircuits, useRaces, useSchedule, useSeasonStats, useStrategies } from "../../api/hooks";
import type { Circuit, DriverStrategy, ScheduleRound } from "../../api/types";
import { Flag } from "../../components/Flag";
import { TeamStrip } from "../../components/ui/team-strip";
import { compoundInfo } from "../../lib/format";
import { dateRange, LOCAL_TZ, localSession } from "../../lib/time";
import { ExitLink } from "./PageExit";

const STINT_ROWS = 10; // the points finishers
const STINT_GAP_PX = 2;
const MIN_LABEL_SHARE = 0.12; // stints shorter than this share of the race get no "S19" label


function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="num mt-1 text-[18px] leading-none">{children}</dd>
    </div>
  );
}

/** The circuit outline with a small accent dot on the start/finish line (the first point). */
function MapStage({ circuit }: { circuit: Circuit | undefined }) {
  return (
    <div className="mt-5 flex h-56 items-center justify-center rounded-[8px] border border-line bg-inner p-4 text-text/80">
      {circuit && (
        <svg viewBox={`0 0 ${circuit.view.w} ${circuit.view.h}`} className="h-full w-auto max-w-full" role="img" aria-label={`${circuit.location} circuit outline`}>
          <path
            d={circuit.points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("") + "Z"}
            fill="none"
            stroke="currentColor"
            strokeWidth={circuit.view.w / 90}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {circuit.points[0] && (
            <circle cx={circuit.points[0][0]} cy={circuit.points[0][1]} r={circuit.view.w / 55} fill="var(--color-accent)" />
          )}
        </svg>
      )}
    </div>
  );
}

function NextRound({ round }: { round: ScheduleRound }) {
  const circuit = useCircuits().data?.circuits.find((c) => c.round === round.round);
  const lightsOut = round.sessions.find((s) => s.name === "Race")?.utc;
  return (
    <section aria-label={`Next round: ${round.event_name}`} className="flex flex-col p-5 sm:p-6">
      <p className="text-[13px] text-muted">Next round · {round.round}</p>
      <h2 className="mt-1 flex items-center gap-2.5 text-[20px] font-medium">
        <Flag code={round.country_code} className="h-4 w-6" />
        {round.event_name}
      </h2>
      <p className="mt-1 text-[14px] text-muted">
        {round.held_at ?? round.location} · {dateRange(round.start_date, round.end_date)}
      </p>
      <MapStage circuit={circuit} />
      <div className="h-5 shrink-0" />
      <dl className="mt-auto grid grid-cols-3 gap-4 border-t border-line pt-4">
        <Fact label="Length">{circuit ? `${circuit.length_km.toFixed(3)} km` : "–"}</Fact>
        <Fact label="Corners">{circuit?.corners.length || "–"}</Fact>
        <Fact label={`Lights out, ${LOCAL_TZ}`}>{lightsOut ? localSession(lightsOut) : "–"}</Fact>
      </dl>
    </section>
  );
}

/** Each stint a segment in its compound colour, labelled "S19" (compound letter and laps) so
 *  it reads without telling colours apart; segments too short for a label keep the tooltip. */
function StintBar({ d, total }: { d: DriverStrategy; total: number }) {
  return (
    <div className="relative h-4 flex-1">
      {d.stints.map((s, i) => {
        const laps = s.end_lap - s.start_lap + 1;
        const info = compoundInfo(s.compound);
        const last = i === d.stints.length - 1;
        return (
          <span
            key={s.start_lap}
            title={`${info.label}, laps ${s.start_lap}–${s.end_lap}`}
            className={`absolute inset-y-0 flex items-center overflow-hidden rounded-[3px] ${s.red_flag_change ? "striped" : ""}`}
            style={{
              left: `${((s.start_lap - 1) / total) * 100}%`,
              width: `calc(${(laps / total) * 100}% - ${last ? 0 : STINT_GAP_PX}px)`,
              backgroundColor: info.colour,
            }}
          >
            {laps / total >= MIN_LABEL_SHARE && (
              <span aria-hidden className="num px-1.5 text-[11px] font-medium leading-none" style={{ color: info.text }}>
                {info.letter}{laps}
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

/** The strategy most of the front ran: "1 stop, S → M", or null without data. */
function mostCommon(drivers: DriverStrategy[]): string | null {
  const counts = drivers.reduce<Map<string, number>>((acc, d) => {
    const key = `${d.stops} ${d.stops === 1 ? "stop" : "stops"}, ${d.stints.map((s) => compoundInfo(s.compound).letter).join(" → ")}`;
    return new Map(acc).set(key, (acc.get(key) ?? 0) + 1);
  }, new Map());
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return top ? `${top[0]} (${top[1]} of ${drivers.length})` : null;
}

function LastRaceStints({ round, name }: { round: number; name: string }) {
  const data = useStrategies(round).data;
  const front = (data?.drivers ?? []).filter((d) => d.position !== null).slice(0, STINT_ROWS);
  const common = mostCommon(front);
  return (
    <section aria-label={`Tyre stints, ${name}`} className="flex flex-col border-t border-line p-5 sm:p-6 md:border-l md:border-t-0">
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-[13px] text-muted">Latest analysed · {name.replace(/ Grand Prix$/, " GP")}</p>
        <p className="text-[13px] text-muted">Tyre stints, top {STINT_ROWS}</p>
      </div>
      <ol className="mt-4 mb-5 flex flex-col gap-2.5">
        {front.map((d) => (
          <li key={d.code} className="flex items-center gap-3 text-[13px]">
            <span className="num w-4 text-right text-muted">{d.position}</span>
            <span className="flex w-14 items-center gap-2">
              <TeamStrip colour={d.team.colour} className="h-3" />
              <span className="num">{d.code}</span>
            </span>
            {data && <StintBar d={d} total={data.total_laps} />}
            <span className="w-14 text-right text-muted">{d.stops} {d.stops === 1 ? "stop" : "stops"}</span>
          </li>
        ))}
      </ol>
      <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-line pt-4 text-[13px]">
        <p className="text-muted">Most common <span className="num text-text">{common ?? "–"}</span></p>
        <ExitLink to={`/race/${round}`} className="font-medium transition-colors duration-150 hover:text-accent-text">
          Full race analysis <span aria-hidden>→</span>
        </ExitLink>
      </div>
    </section>
  );
}

/** Season so far, docked as the deck's bottom band: every figure with its label. */
function SeasonStrip() {
  const stats = useSeasonStats().data;
  const total = useSchedule().data?.rounds.length;
  const items = stats
    ? [
        { value: total ? `${stats.races} of ${total}` : String(stats.races), label: "races analysed" },
        { value: stats.pit_stops.toLocaleString("en-GB"), label: "pit stops" },
        { value: stats.places_gained.toLocaleString("en-GB"), label: "places gained, grid to flag" },
        { value: stats.laps.toLocaleString("en-GB"), label: "laps" },
      ]
    : [];
  return (
    <dl className="flex h-12 items-center gap-x-8 overflow-x-auto border-t border-line bg-inner px-5 text-[13px] sm:px-6 md:col-span-2">
      {items.map((i) => (
        <div key={i.label} className="flex shrink-0 items-baseline gap-2">
          <dd className="num text-text">{i.value}</dd>
          <dt className="text-muted">{i.label}</dt>
        </div>
      ))}
    </dl>
  );
}

export function HeroPreview() {
  const rounds = useSchedule().data?.rounds ?? [];
  const next = rounds.find((r) => r.status === "current") ?? rounds.find((r) => r.status === "upcoming");
  const last = useLatestRace();
  return (
    <div className="panel grid overflow-hidden md:grid-cols-2">
      {next && <NextRound round={next} />}
      {last && <LastRaceStints round={last.round} name={last.event_name} />}
      <SeasonStrip />
    </div>
  );
}

/** The latest race with analysis, for the hero's primary action. */
export function useLatestRace() {
  const races = useRaces().data ?? [];
  return races.reduce<(typeof races)[number] | undefined>((a, r) => (!a || r.round > a.round ? r : a), undefined);
}
