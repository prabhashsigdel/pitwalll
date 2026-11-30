// The board that swings out beside the globe when a pin is picked: the round, the circuit as
// a tilted table model, its key numbers, and where to go next (the race analysis and result
// once it has run, the session times before). Swapping races re-plays the swing.

import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useRef } from "react";
import type { Circuit } from "../../api/types";
import { Flag } from "../../components/Flag";
import { InspectableTrackMap } from "../../components/InspectableTrackMap";
import { localSession, dateRange } from "../../lib/time";
import { prefersReducedMotion } from "../../motion/useReducedMotion";
import type { GlobeRace } from "./circuits";
import { gsap, useGSAP } from "./motion";
import { ExitLink } from "./PageExit";

const STATUS = { past: "Raced", current: "This weekend", upcoming: "Coming up" } as const;

const PRIMARY = "inline-flex min-h-12 items-center gap-2 rounded-full bg-accent px-6 font-bold text-white transition-transform duration-150 ease-out active:scale-[0.97]";
const SECONDARY = "inline-flex min-h-12 items-center rounded-full border border-line-strong px-6 font-bold transition-[border-color,transform] duration-150 ease-out hover:border-text active:scale-[0.97]";
const STEP = "grid size-10 place-items-center rounded-full border border-line text-muted transition-[color,border-color,transform] duration-150 hover:border-text hover:text-text active:scale-[0.94] disabled:pointer-events-none disabled:opacity-30";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="num mt-1 text-2xl font-semibold leading-none">{children}</dd>
    </div>
  );
}

function Actions({ race }: { race: GlobeRace }) {
  if (race.status === "past") {
    return (
      <>
        <ExitLink to={`/race/${race.round}`} className={PRIMARY}>
          Race analysis <ArrowRight aria-hidden className="size-4" />
        </ExitLink>
        <ExitLink to={`/results/${race.round}`} className={SECONDARY}>Results</ExitLink>
      </>
    );
  }
  return (
    <ExitLink to="/schedule" className={PRIMARY}>
      Session times <ArrowRight aria-hidden className="size-4" />
    </ExitLink>
  );
}

export function RaceBoard({ race, circuit, prev, next, onStep, onClose }: {
  race: GlobeRace;
  circuit: Circuit | undefined;
  prev: GlobeRace | undefined;
  next: GlobeRace | undefined;
  onStep: (round: number) => void;
  onClose: () => void;
}) {
  const board = useRef<HTMLDivElement>(null);
  const raceStart = race.sessions.find((s) => s.name === "Race")?.utc;

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap
        .timeline({ defaults: { ease: "expo.out" } })
        .from(board.current, { rotateY: -38, x: 48, autoAlpha: 0, duration: 0.75, transformOrigin: "0% 50%" })
        .from("[data-line]", { y: 14, autoAlpha: 0, duration: 0.5, stagger: 0.05 }, 0.15);
    },
    { scope: board, dependencies: [race.round], revertOnUpdate: true },
  );

  return (
    <div className="[perspective:1600px]">
      <div
        ref={board}
        role="region"
        aria-label={`Round ${race.round}, ${race.event_name}`}
        className="relative overflow-hidden rounded-[14px] border border-line bg-surface/95 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)] lg:[transform:rotateY(-7deg)]"
      >
        <div aria-hidden className="h-1 bg-accent" />
        <div className="p-[clamp(1.25rem,2vw,2rem)]">
          <div className="flex items-start justify-between gap-4">
            <p data-line className="label flex items-center gap-2">
              Round {race.round} <span className={race.status === "current" ? "text-accent-text" : "text-muted"}>{STATUS[race.status]}</span>
            </p>
            <button type="button" onClick={onClose} aria-label="Close the race board" className={`${STEP} -mr-1 -mt-1 size-9`}>
              <X aria-hidden className="size-4" />
            </button>
          </div>
          <h3 data-line className="mt-2 flex items-center gap-3 font-display text-[clamp(2rem,3vw,3.25rem)] font-bold uppercase leading-[0.95]">
            <Flag code={race.country_code} className="h-6 w-9" />
            {race.event_name.replace(/ Grand Prix$/, "")}
          </h3>
          <p data-line className="mt-1 text-muted">
            {race.location} · {dateRange(race.start_date, race.end_date)}
          </p>

          <div className="relative -mx-4 mt-2 aspect-[16/11]">
            {circuit ? (
              <InspectableTrackMap key={circuit.round} circuit={circuit} title={race.event_name} countryCode={race.country_code} className="h-full w-full" />
            ) : (
              <p className="absolute inset-0 grid place-items-center text-sm text-muted">No map for this circuit yet</p>
            )}
          </div>

          <dl data-line className="grid grid-cols-3 gap-4 border-t border-line pt-4">
            <Fact label="Length">{circuit ? <>{circuit.length_km.toFixed(3)}<span className="ml-1 text-base text-muted">km</span></> : "–"}</Fact>
            <Fact label="Corners">{circuit?.corners.length || "–"}</Fact>
            {race.winner ? (
              <Fact label="Winner">{race.winner.code}</Fact>
            ) : (
              <Fact label="Lights out">{raceStart ? <span className="text-xl">{localSession(raceStart)}</span> : "–"}</Fact>
            )}
          </dl>
          {circuit && circuit.source.season < Number(race.start_date.slice(0, 4)) && (
            <p data-line className="mt-3 text-xs text-muted">Map from {circuit.source.season} qualifying, the latest run here.</p>
          )}

          <div data-line className="mt-6 flex flex-wrap items-center gap-3">
            <Actions race={race} />
            <div className="ml-auto flex gap-2">
              <button type="button" className={STEP} disabled={!prev} onClick={() => prev && onStep(prev.round)} aria-label={prev ? `Previous: ${prev.event_name}` : "No previous round"}>
                <ArrowLeft aria-hidden className="size-4" />
              </button>
              <button type="button" className={STEP} disabled={!next} onClick={() => next && onStep(next.round)} aria-label={next ? `Next: ${next.event_name}` : "No next round"}>
                <ArrowRight aria-hidden className="size-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
