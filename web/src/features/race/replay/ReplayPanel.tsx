// "Lap by lap": a live-timing style board you can scrub and play through the race.
// Timing tower on the left (Flip re-orders rows) with the race story and race control under
// it; on the right a live track map (which can go full screen), the selected car and the race
// so far.
//
// Playback is one linear GSAP tween over session time, read back as a fractional lap `t`
// (43.6 = 60% through lap 44's period), so at 1× a lap takes as long as it did in the
// race: the slider glides, and every lap change hands the tower a Flip state captured
// just before, so rows slide continuously instead of stepping. The board opens on the
// final lap; Play from there starts again at lap 1.

import { Maximize2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCircuits, useReplay } from "../../../api/hooks";
import type { Replay } from "../../../api/types";
import { EmptyState, ErrorState } from "../../../components/states";
import { SectionHeader } from "../../../components/ui/section-header";
import { gsap } from "../../../motion/gsap";
import { TowerSkeleton } from "../RacePageSkeleton";
import { buildTrack, carsAt, lapAt, sessionTime } from "./carPositions";
import { DriverCard } from "./DriverCard";
import { MapFullscreen } from "./MapFullscreen";
import { RaceControlFeed } from "./RaceControlFeed";
import { RaceFacts } from "./RaceFacts";
import { RaceStory } from "./RaceStory";
import { snapshot } from "./snapshot";
import { SpeedPicker, StatusBar, type Speed } from "./StatusBar";
import { TimingTower, TowerHeader, captureRows, type FlipState } from "./TimingTower";
import { mapBox, TrackMapLive } from "./TrackMapLive";

const MAX_FLIP_MS = 1200; // tower rows never take longer than this to slide
const MAP_MAX_H_REM = 24; // the panel map grows no taller than this

function Board({ data }: { data: Replay }) {
  // opens on the chequered flag, so every panel has the whole race in it; Play starts from lap 1
  const [t, setT] = useState(data.total_laps);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [selected, setSelected] = useState<string | null>(data.drivers[0]?.code ?? null);
  const [full, setFull] = useState(false);
  const circuit = useCircuits().data?.circuits.find((c) => c.round === data.round);
  const track = useMemo(() => (circuit ? buildTrack(circuit) : null), [circuit]);
  const tower = useRef<HTMLDivElement>(null);
  const flipState = useRef<FlipState | null>(null);
  const pos = useRef({ t: data.total_laps }); // where the board is
  const clock = useRef({ T: 0 }); // what the tween drives: session time
  const lapRef = useRef(data.total_laps);
  const tween = useRef<gsap.core.Tween | null>(null);
  const total = data.total_laps;
  const lapS = (L: number) => {
    const a = sessionTime(data, L);
    const b = sessionTime(data, L + 1);
    return a !== null && b !== null ? b - a : 90;
  };
  const lapMs = Math.min(MAX_FLIP_MS, (lapS(Math.floor(t)) * 1000) / speed);

  // Every move goes through here: on a lap change the rows' places are captured first,
  // so the tower can Flip them to their new order.
  const moveTo = (v: number) => {
    const next = Math.floor(v);
    if (next !== lapRef.current) {
      flipState.current = captureRows(tower.current);
      lapRef.current = next;
    }
    setT(v);
  };

  const stop = () => {
    tween.current?.kill();
    tween.current = null;
  };
  const run = (from: number) => {
    stop();
    pos.current.t = from;
    const start = sessionTime(data, from);
    const end = sessionTime(data, total);
    if (start === null || end === null) return;
    clock.current.T = start;
    tween.current = gsap.to(clock.current, {
      T: end,
      duration: (end - start) / speed,
      ease: "none",
      onUpdate: () => {
        pos.current.t = lapAt(data, clock.current.T);
        moveTo(pos.current.t);
      },
      onComplete: () => setPlaying(false),
    });
  };

  // play / pause / speed change: (re)start the tween from where we are
  useEffect(() => {
    if (playing) run(pos.current.t);
    else stop();
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run/stop read the latest refs
  }, [playing, speed]);

  const seek = (v: number) => {
    const next = Math.min(total, Math.max(1, v));
    pos.current.t = next;
    moveTo(next);
    if (playing) run(next);
  };
  const play = (on: boolean) => {
    if (on && pos.current.t >= total) seek(1);
    setPlaying(on);
  };

  const lap = Math.min(total, Math.floor(t));
  const snap = useMemo(() => snapshot(data, lap), [data, lap]);
  const teams = useMemo(() => new Map(data.drivers.map((d) => [d.code, d.team])), [data]);
  const driver = data.drivers.find((d) => d.code === selected) ?? data.drivers[0];
  const row = snap.rows.find((r) => r.code === driver?.code);
  const cars = useMemo(() => (track ? carsAt(data, t, track) : []), [data, t, track]);
  const box = circuit ? mapBox(circuit) : null;

  return (
    <div className="panel overflow-hidden">
      <StatusBar t={t} total={total} meta={snap.meta} playing={playing} onPlay={play} onSeek={seek} />
      {full && circuit && (
        <MapFullscreen
          circuit={circuit}
          cars={cars}
          teams={teams}
          selected={driver?.code ?? null}
          onSelect={setSelected}
          onClose={() => setFull(false)}
          controls={
            <div className="flex items-end gap-3">
              <div className="min-w-0 flex-1 [&>div]:border-b-0">
                <StatusBar t={t} total={total} meta={snap.meta} playing={playing} onPlay={play} onSeek={seek} />
              </div>
              <div className="pb-3"><SpeedPicker speed={speed} onSpeed={setSpeed} /></div>
            </div>
          }
        />
      )}
      {/* the tower takes only the width its columns need; the driver panel fills the rest
          (two columns of its own once it's wide enough) */}
      <div className="grid lg:grid-cols-[minmax(0,max-content)_minmax(21rem,1fr)]">
        <div className="flex min-w-0 flex-col">
        <div ref={tower} className="overflow-x-auto" tabIndex={0} aria-label="Timing tower, scrolls sideways">
          <div className="min-w-[46rem]">
            <TowerHeader />
            <TimingTower
              snap={snap}
              selected={driver?.code ?? null}
              onSelect={setSelected}
              flipState={flipState}
              moveMs={playing ? lapMs : 350}
              continuous={playing}
            />
          </div>
          <p className="num border-t border-line px-4 py-2 text-xs text-muted">
            <span className="text-fastest">Purple</span> fastest of the race
            <span className="ml-3 text-good">Green</span> personal best
          </p>
        </div>
        {/* zero width of its own so its text never widens the tower's column; it takes the
            height the map side leaves */}
        <div className="flex w-0 min-w-full flex-1 flex-col border-t border-line">
          <RaceStory data={data} lap={lap} teams={teams} selected={driver?.code ?? null} onSelect={setSelected} />
          <div className="flex h-[20rem] flex-col border-t border-line">
            <RaceControlFeed events={data.events} lap={lap} teams={teams} />
          </div>
        </div>
        </div>
        <aside className="@container flex flex-col border-t border-line lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
            <p className="label">Playback</p>
            <SpeedPicker speed={speed} onSpeed={setSpeed} />
          </div>
          {circuit && box && (
            <div className="border-b border-line p-3">
              <div
                className="relative mx-auto"
                style={{ aspectRatio: `${box.w} / ${box.h}`, width: `min(100%, ${(MAP_MAX_H_REM * box.w) / box.h}rem)` }}
              >
                <TrackMapLive circuit={circuit} cars={cars} teams={teams} selected={driver?.code ?? null} onSelect={setSelected} />
                <button
                  type="button"
                  onClick={() => setFull(true)}
                  aria-label="Watch the map full screen"
                  title="Full screen"
                  className="pressable absolute right-2 top-2 inline-flex size-8 items-center justify-center rounded-md border border-white/15 bg-[#0b0d10]/80 text-white hover:border-white/40"
                >
                  <Maximize2 className="size-4" />
                </button>
              </div>
            </div>
          )}
          {/* the selected driver, then the race so far; race control sits under the race
              story on the left, so neither side runs on alone */}
          {driver && <DriverCard d={driver} row={row} lap={lap} />}
          <RaceFacts data={data} snap={snap} />
        </aside>
      </div>
    </div>
  );
}

export function ReplayPanel({ round }: { round: number }) {
  const q = useReplay(round);
  const header = <SectionHeader label="Replay" title="Lap by lap" id="replay-title" />;
  if (q.isPending) return <section>{header}<TowerSkeleton rows={12} /></section>;
  if (q.isError) return <section>{header}<ErrorState error={q.error} onRetry={() => q.refetch()} /></section>;
  if (q.data.total_laps === 0 || q.data.drivers.length === 0) {
    return <section>{header}<EmptyState title="No lap data for this race" /></section>;
  }
  return (
    <section aria-labelledby="replay-title">
      {header}
      <Board data={q.data} />
    </section>
  );
}
