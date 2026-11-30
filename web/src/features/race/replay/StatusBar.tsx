// Top strip of the replay board: track status, lap counter, transport controls, weather.

import { CloudRain, Droplets, Pause, Play, SkipBack, SkipForward, Thermometer } from "lucide-react";
import { useRef } from "react";
import type { ReplayLapMeta, TrackStatus } from "../../../api/types";
import { Badge } from "../../../components/ui/badge";
import { Slider } from "../../../components/ui/slider";
import { gsap, useGSAP } from "../../../motion/gsap";
import { useReducedMotion } from "../../../motion/useReducedMotion";
import { fixed } from "../../../lib/format";

/** times real race time: 1 plays a 90 s lap in 90 s */
export const SPEEDS = [1, 10, 30, 60] as const;
export type Speed = (typeof SPEEDS)[number];

type Status = TrackStatus | "chequered";

const STATUS: Record<Status, { label: string; kind: "ok" | "warn" | "alert" | "neutral" }> = {
  green: { label: "Green", kind: "ok" },
  yellow: { label: "Yellow", kind: "warn" },
  vsc: { label: "Virtual SC", kind: "warn" },
  sc: { label: "Safety car", kind: "warn" },
  red: { label: "Red flag", kind: "alert" },
  chequered: { label: "Chequered", kind: "neutral" },
};

/** The flag tag; a change of status crossfades through a touch of blur. */
function StatusTag({ status }: { status: Status }) {
  const el = useRef<HTMLSpanElement>(null);
  const first = useRef(true);
  const reduced = useReducedMotion();
  useGSAP(
    () => {
      if (first.current || reduced) {
        first.current = false;
        return;
      }
      gsap.fromTo(el.current, { opacity: 0.3, filter: "blur(3px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.28, clearProps: "filter" });
    },
    { dependencies: [status] },
  );
  const s = STATUS[status];
  return (
    <span ref={el} className="inline-flex" role="status">
      <Badge kind={s.kind} className="min-w-[6.5rem]">{s.label}</Badge>
    </span>
  );
}

function LapCounter({ lap, total }: { lap: number; total: number }) {
  const el = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  useGSAP(
    () => {
      if (reduced) return;
      gsap.fromTo(el.current, { y: "45%", opacity: 0 }, { y: 0, opacity: 1, duration: 0.3, overwrite: true });
    },
    { dependencies: [lap] },
  );
  return (
    <p className="num flex items-baseline gap-1.5" aria-live="off">
      <span className="label">Lap</span>
      <span className="inline-block overflow-hidden text-2xl font-medium leading-none">
        <span ref={el} className="inline-block">{lap}</span>
      </span>
      <span className="text-sm font-semibold text-muted">/ {total}</span>
    </p>
  );
}

function Weather({ meta }: { meta: ReplayLapMeta | undefined }) {
  const item = (icon: React.ReactNode, text: string, title: string) => (
    <span className="num inline-flex items-center gap-1.5 text-xs text-muted" title={title}>
      <span aria-hidden className="text-muted/80">{icon}</span>
      <span className="sr-only">{title} </span>
      {text}
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {item(<Thermometer className="size-3.5" />, `${fixed(meta?.air_temp, 1)}°`, "Air temperature")}
      {item(<Thermometer className="size-3.5 text-accent-text/80" />, `${fixed(meta?.track_temp, 1)}°`, "Track temperature")}
      {item(<Droplets className="size-3.5" />, `${fixed(meta?.humidity, 0)}%`, "Humidity")}
      {item(<CloudRain className="size-3.5" />, meta?.rainfall ? "Rain" : "Dry", "Rainfall")}
    </div>
  );
}

const ICON_BTN =
  "pressable inline-flex size-9 items-center justify-center rounded-md border border-line bg-inner text-text hover:border-muted disabled:opacity-40";

/** Playback speed: race speed, 10×, 30×, 60×. It sits in the driver panel beside the timing tower. */
export function SpeedPicker({ speed, onSpeed }: { speed: Speed; onSpeed: (s: Speed) => void }) {
  return (
    <div role="group" aria-label="Playback speed" className="num inline-flex rounded-md border border-line bg-inner p-0.5">
      {SPEEDS.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={speed === s}
          title={s === 1 ? "Race speed" : `${s} times race speed`}
          onClick={() => onSpeed(s)}
          className={`pressable min-w-9 rounded-sm px-2 py-1.5 text-xs font-medium transition-colors ${
            speed === s ? "bg-raised text-text" : "text-muted hover:text-text"
          }`}
        >
          {s === 1 ? "Real" : `${s}×`}
        </button>
      ))}
    </div>
  );
}

/** `t` is the fractional lap (43.6 = 60% through lap 44's period), so the thumb glides. */
export function StatusBar({ t, total, meta, playing, onPlay, onSeek }: {
  t: number;
  total: number;
  meta: ReplayLapMeta | undefined;
  playing: boolean;
  onPlay: (playing: boolean) => void;
  onSeek: (t: number) => void;
}) {
  const lap = Math.floor(t);
  const status: Status = lap >= total ? "chequered" : (meta?.status ?? "green");
  return (
    <div className="flex flex-col gap-3 border-b border-line px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex items-center gap-4">
          <StatusTag status={status} />
          <LapCounter lap={lap} total={total} />
        </div>
        <Weather meta={meta} />
      </div>
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <button type="button" className={ICON_BTN} aria-label="Back to lap 1" onClick={() => onSeek(1)} disabled={t <= 1}>
            <SkipBack className="size-4" />
          </button>
          <button
            type="button"
            className={`${ICON_BTN} border-accent/60 bg-accent/15 text-accent-text hover:border-accent`}
            aria-label={playing ? "Pause" : "Play"}
            aria-pressed={playing}
            onClick={() => onPlay(!playing)}
          >
            {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
          </button>
          <button type="button" className={ICON_BTN} aria-label="Jump to the last lap" onClick={() => onSeek(total)} disabled={t >= total}>
            <SkipForward className="size-4" />
          </button>
        </div>
        <Slider
          aria-label="Lap"
          aria-valuetext={`Lap ${lap} of ${total}`}
          min={1}
          max={total}
          step={0.01}
          value={[t]}
          onValueChange={([v]) => onSeek(v)}
          className="min-w-0 flex-1"
        />
      </div>
    </div>
  );
}
