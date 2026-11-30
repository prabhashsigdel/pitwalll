// "What to expect" at a circuit: the track, its race-day weather since 2022, this season's
// tyre wear and strategy there, and how much the starting order has mattered.

import type { CircuitFacts as Facts } from "../../api/types";
import { compoundInfo } from "../../lib/format";
import { pct } from "./odds";

const LETTER_NAME: Record<string, string> = { S: "soft", M: "medium", H: "hard", I: "inter", W: "wet" };

const LOTS_OF_MOVEMENT = 4; // average places a finisher moves from the grid
const LITTLE_MOVEMENT = 2.5;

const WEAR: Record<"high" | "medium" | "low", { text: string; cls: string }> = {
  high: { text: "High wear", cls: "border-bad/50 bg-bad/10 text-bad" },
  medium: { text: "Medium wear", cls: "border-warn/50 bg-warn/10 text-warn" },
  low: { text: "Low wear", cls: "border-good/50 bg-good/10 text-good" },
};

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-[8px] border border-line bg-inner p-4">
      <p className="label">{title}</p>
      {children}
    </div>
  );
}

const Big = ({ children, muted = false }: { children: React.ReactNode; muted?: boolean }) => (
  <p className={`num text-2xl font-medium leading-none ${muted ? "text-muted" : ""}`}>{children}</p>
);
const Line = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-muted">{children}</p>;

/** 1.0 -> "P1", 2.25 -> "P2.3": whole places without a stray ".0". */
function winnerStart(grid: number): string {
  return Number.isInteger(Math.round(grid * 10) / 10) ? `P${Math.round(grid)}` : `P${grid.toFixed(1)}`;
}

export function CircuitFacts({ f }: { f: Facts }) {
  const w = f.weather;
  const t = f.tyres;
  const st = f.starts;
  const moved = st?.places_moved ?? null;
  return (
    <section aria-labelledby="expect-title" className="flex flex-col gap-3">
      <h3 id="expect-title" className="label">What to expect</h3>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card title="Track">
          <Big>{f.length_km ? `${f.length_km.toFixed(3)} km` : "–"}</Big>
          <Line>
            {[f.corners && `${f.corners} corners`, f.laps && `${f.laps} laps`].filter(Boolean).join(" · ") || "No outline for this venue"}
          </Line>
        </Card>

        <Card title="Rain on race day">
          {w ? (
            <>
              <Big>{pct(w.rain_races / w.races)}</Big>
              <Line>
                Rain in {w.rain_races} of {w.races} races since 2022
                {w.track_temp !== null && <> · track {Math.round(w.track_temp)}°C, air {Math.round(w.air_temp ?? 0)}°C on average</>}
              </Line>
            </>
          ) : (
            <>
              <Big muted>–</Big>
              <Line>No weather data</Line>
            </>
          )}
        </Card>

        <Card title="Tyres this season">
          {t ? (
            <>
              {t.wet && <p className="text-sm font-medium text-wet">Wet race: no wear reading</p>}
              <div className="flex items-center gap-2">
                {t.level && <span className={`rounded-[4px] border px-1.5 py-0.5 text-xs font-medium ${WEAR[t.level].cls}`}>{WEAR[t.level].text}</span>}
                {t.vs_season !== null && <span className="num text-xs text-muted">{t.vs_season.toFixed(1)}× a typical track</span>}
              </div>
              <ul className="num flex flex-wrap gap-x-3 text-xs">
                {t.compounds.map((c) => (
                  <li key={c.compound}>
                    <span className="font-medium" style={{ color: compoundInfo(c.compound).colour }}>{compoundInfo(c.compound).letter}</span>{" "}
                    +{c.deg_per_lap.toFixed(3)}s/lap
                  </li>
                ))}
              </ul>
              <Line>
                {t.stops !== null && `Most finishers stopped ${t.stops === 1 ? "once" : `${t.stops} times`}`}
                {t.winner && <> · winner ran {t.winner.split("-").map((c) => LETTER_NAME[c] ?? c).join(" → ")}</>}
              </Line>
            </>
          ) : (
            <>
              <Big muted>Pending</Big>
              <Line>This year&apos;s race here hasn&apos;t run yet, so there&apos;s no wear reading.</Line>
            </>
          )}
        </Card>

        <Card title="Start order">
          {st ? (
            <>
              <Big>{st.pole_wins} of {st.races}</Big>
              <Line>
                won from pole
                {st.winner_grid !== null && <> · average winner start {winnerStart(st.winner_grid)}</>}
              </Line>
              {moved !== null && (
                <Line>
                  Finishers moved {moved.toFixed(1)} places from the grid on average
                  {moved >= LOTS_OF_MOVEMENT ? ": plenty of overtaking" : moved <= LITTLE_MOVEMENT ? ": track position is king" : ""}
                </Line>
              )}
            </>
          ) : (
            <>
              <Big muted>–</Big>
              <Line>No results yet</Line>
            </>
          )}
        </Card>
      </div>
    </section>
  );
}
