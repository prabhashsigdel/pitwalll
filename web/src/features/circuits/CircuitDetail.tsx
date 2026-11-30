// One circuit up close: its outline and record, then every visit since 2022: the safety
// cars, VSCs and red flags in words (with their laps), and as a bar over the race distance.

import type { CircuitHistory, CircuitVisit, Neutral } from "../../api/types";
import { TrackOutline } from "../../components/TrackOutline";
import { CircuitFacts } from "./CircuitFacts";
import { pct } from "./odds";

// Each kind gets its own lane, so periods never hide each other: safety car a solid yellow
// line, VSC a dotted yellow one, red flag solid red.
const LANES: Neutral["kind"][] = ["RED", "SC", "VSC"];
const KIND_STYLE: Record<Neutral["kind"], { label: string; short: string; line: string; chip: string }> = {
  SC: { label: "Safety car", short: "SC", line: "h-[5px] rounded-full bg-medium", chip: "border-medium bg-medium/20 text-text" },
  VSC: { label: "Virtual safety car", short: "VSC", line: "h-0 border-t-[5px] border-dotted border-medium", chip: "border-medium border-dashed text-text" },
  RED: { label: "Red flag", short: "Red flag", line: "h-[5px] rounded-full bg-accent", chip: "border-accent/60 bg-accent/10 text-accent-text" },
};

const lapText = (e: Neutral) =>
  e.start_lap === null ? "" : e.end_lap && e.end_lap !== e.start_lap ? `laps ${e.start_lap}–${e.end_lap}` : `lap ${e.start_lap}`;

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-[8px] border border-line bg-inner px-3 py-2.5">
      <p className="label">{label}</p>
      <p className="num mt-1 text-2xl font-medium leading-none">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </div>
  );
}

const TICK = 10; // a numbered tick every this many laps

function VisitBar({ v }: { v: CircuitVisit }) {
  const laps = v.total_laps ?? Math.max(1, ...v.events.map((e) => e.end_lap ?? e.start_lap ?? 1));
  // lap L runs from (L-1)/laps to L/laps of the bar
  const x = (lap: number) => `${((lap - 1) / laps) * 100}%`;
  const ticks = Array.from({ length: Math.floor(laps / TICK) }, (_, i) => (i + 1) * TICK).filter((t) => laps - t >= 3);
  const lanes = LANES.filter((k) => v.events.some((e) => e.kind === k));
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
        <p className="text-sm">
          <span className="num font-bold">{v.season}</span>
          <span className="ml-2 text-xs text-muted">
            {v.event_name.replace(" Grand Prix", " GP")} · {laps} laps{v.started_behind_sc && " · started behind the SC"}
          </span>
          {v.rain && <span className="ml-2 rounded-sm border border-wet/50 bg-wet/10 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-wet">Rain</span>}
        </p>
        {/* the same periods in words, in race order */}
        <ul className="flex flex-wrap gap-1.5">
          {v.events.length === 0 && <li className="text-xs font-medium text-good">Green all race</li>}
          {v.events.map((e, i) => (
            <li key={i} className={`num rounded-sm border px-1.5 py-0.5 text-[0.6875rem] font-semibold ${KIND_STYLE[e.kind].chip}`}>
              {KIND_STYLE[e.kind].short} <span className="font-normal text-muted">{lapText(e)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-2">
        {lanes.map((k) => (
          <div key={k} className="contents">
            <span className="num self-center text-[10px] font-semibold text-muted">{KIND_STYLE[k].short === "Red flag" ? "Red" : KIND_STYLE[k].short}</span>
            <div className="relative flex h-4 items-center">
              <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-line" />
              {v.events.filter((e) => e.kind === k).map((e, i) => {
                const start = e.start_lap ?? 1;
                const end = Math.max(start, e.end_lap ?? start);
                return (
                  <span
                    key={i}
                    className={`absolute ${KIND_STYLE[k].line}`}
                    style={{ left: x(start), width: `max(6px, ${((end - start + 1) / laps) * 100}%)` }}
                    title={`${KIND_STYLE[k].label}, ${lapText(e)}`}
                  />
                );
              })}
            </div>
          </div>
        ))}
        {lanes.length === 0 && (
          <>
            <span />
            <div className="relative h-4"><span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-line" /></div>
          </>
        )}
        {/* the lap scale */}
        <span className="num text-[10px] text-muted">Lap</span>
        <div aria-hidden className="num relative h-4 border-t border-line-strong text-[10px] text-muted">
          <span className="absolute left-0 top-0.5">1</span>
          {ticks.map((t) => (
            <span key={t} className="absolute top-0 -translate-x-1/2" style={{ left: x(t) }}>
              <span className="mx-auto block h-1 w-px bg-line-strong" />
              {t}
            </span>
          ))}
          <span className="absolute right-0 top-0.5">{laps}</span>
        </div>
      </div>
    </li>
  );
}

/** 0.25 of 4 races -> "1 of 4 races". */
function ofRaces(share: number, races: number): string {
  return `${Math.round(share * races)} of ${races} ${races === 1 ? "race" : "races"}`;
}

export function CircuitDetail({ c }: { c: CircuitHistory }) {
  const visits = [...c.visits].reverse();
  return (
    <section aria-labelledby="circuit-detail" className="panel grid gap-6 p-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:p-6">
      <div className="flex flex-col gap-4">
        <div>
          {c.next && <p className="label text-accent-text">Next race</p>}
          <h2 id="circuit-detail" className="text-[24px] font-medium leading-[1.2]">{c.name}</h2>
          <p className="text-sm text-muted">{c.races} {c.races === 1 ? "race" : "races"} since {c.visits[0]?.season}</p>
        </div>
        {c.round !== null && <TrackOutline round={c.round} className="mx-auto h-40 w-full text-text/80" strokeWidth={1 / 30} />}
        <div className="grid grid-cols-2 gap-2">
          <Stat label="Any neutralisation" value={pct(c.pct_any)} sub={ofRaces(c.pct_any, c.races)} />
          <Stat label="Safety car" value={pct(c.pct_sc)} sub={`${c.avg_sc.toFixed(1)} a race`} />
          <Stat label="Virtual SC" value={pct(c.pct_vsc)} sub={`${c.avg_vsc.toFixed(1)} a race`} />
          <Stat label="Red flag" value={pct(c.pct_red)} sub={`${ofRaces(c.pct_red, c.races)}${c.lap1_sc ? ` · ${c.lap1_sc} lap-1 SC` : ""}`} />
        </div>
      </div>
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="label">Every visit</p>
            <p className="text-xs text-muted">Each line runs the whole race, lap 1 to the flag.</p>
          </div>
          <ul className="flex flex-wrap gap-3 text-xs text-muted">
            {(["SC", "VSC", "RED"] as const).map((k) => (
              <li key={k} className="flex items-center gap-1.5">
                <span aria-hidden className={`inline-block w-6 ${KIND_STYLE[k].line}`} />
                {KIND_STYLE[k].label}
              </li>
            ))}
          </ul>
        </div>
        <ol className="divide-y divide-line">
          {visits.map((v) => <VisitBar key={`${v.season}-${v.round}`} v={v} />)}
        </ol>
        {c.races < 3 && <p className="mt-3 text-xs text-warn">Only {c.races} {c.races === 1 ? "visit" : "visits"} so far: read the odds loosely.</p>}
      </div>
      <div className="border-t border-line pt-5 lg:col-span-2">
        <CircuitFacts f={c.facts} />
      </div>
    </section>
  );
}
