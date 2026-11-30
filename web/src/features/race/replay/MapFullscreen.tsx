// The track map on its own, filling the screen like a broadcast tracker: playback strip
// on top, a live order down the left (ON TRACK / PIT / OUT, by distance covered, so it
// changes the moment a car passes), and the map as big as the screen allows.
//
// It asks the browser for real fullscreen too; leaving that (Esc) closes the view.

import { Minimize2 } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Circuit, Team } from "../../../api/types";
import { TeamStrip } from "../../../components/ui/team-strip";
import type { CarAt, CarState } from "./carPositions";
import { mapBox, TrackMapLive } from "./TrackMapLive";

const STATE_TEXT: Record<CarState, { text: string; cls: string }> = {
  running: { text: "ON TRACK", cls: "text-white/70" },
  pit: { text: "PIT", cls: "text-accent-text" },
  finished: { text: "FINISHED", cls: "text-white/70" },
  retired: { text: "OUT", cls: "text-white/40" },
};

function LiveOrder({ cars, teams, selected, onSelect }: {
  cars: CarAt[];
  teams: Map<string, Team>;
  selected: string | null;
  onSelect: (code: string) => void;
}) {
  return (
    <ol className="num flex flex-col gap-px overflow-y-auto rounded-md bg-[#0e1013]/90 p-1.5 text-sm">
      {cars.map((c, i) => {
        const s = STATE_TEXT[c.state];
        const sel = c.code === selected;
        return (
          <li key={c.code}>
            <button
              type="button"
              onClick={() => onSelect(c.code)}
              aria-pressed={sel}
              className={`grid w-full grid-cols-[1.75rem_auto_1fr_auto] items-center gap-2 rounded-sm px-1.5 py-1 text-left hover:bg-white/5 ${sel ? "bg-white/10" : ""}`}
            >
              <span className={`text-center font-medium ${i === 0 ? "rounded-sm bg-accent text-white" : "text-white/80"}`}>{i + 1}</span>
              <TeamStrip colour={teams.get(c.code)?.colour ?? "#aab1ba"} className="h-4" />
              <span className="font-display text-base font-medium text-white">{c.code}</span>
              <span className={`text-[10px] font-semibold ${s.cls}`}>{s.text}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function MapFullscreen({ circuit, cars, teams, selected, onSelect, onClose, controls }: {
  circuit: Circuit;
  cars: CarAt[];
  teams: Map<string, Team>;
  selected: string | null;
  onSelect: (code: string) => void;
  onClose: () => void;
  /** the board's playback strip (status, lap, play, slider, speed) */
  controls: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { w, h } = mapBox(circuit);

  useEffect(() => {
    const el = root.current;
    el?.focus();
    el?.requestFullscreen?.().catch(() => {}); // refused (iframe, old Safari): the overlay still covers the page
    const onChange = () => {
      if (!document.fullscreenElement) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, []);

  return createPortal(
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Track map, full screen"
      className="fixed inset-0 z-[60] flex flex-col bg-bg outline-none"
    >
      <div className="flex items-start gap-2 border-b border-line bg-surface">
        <div className="min-w-0 flex-1">{controls}</div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Leave full screen"
          className="pressable m-3 inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-line bg-inner text-text hover:border-muted"
        >
          <Minimize2 className="size-4" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 gap-3 p-3">
        <div className="hidden w-56 shrink-0 md:flex md:flex-col">
          <LiveOrder cars={cars} teams={teams} selected={selected} onSelect={onSelect} />
        </div>
        {/* the map keeps its shape and grows until it meets either edge */}
        <div className="grid min-w-0 flex-1 place-items-center [container-type:size]">
          <div style={{ aspectRatio: `${w} / ${h}`, width: `min(100cqw, calc(100cqh * ${w / h}))` }}>
            <TrackMapLive big circuit={circuit} cars={cars} teams={teams} selected={selected} onSelect={onSelect} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
