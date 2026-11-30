// The strategy as one bar over the race distance. Drag a pit-stop handle to move the stop
// (snaps to whole laps; arrow keys on a focused handle), click a stint to pick it for a tyre
// change. Safety car / VSC laps are hatched across the bar, so dragging a stop into the window
// shows what a cheap stop is worth; the real plan sits underneath as a thin reference.

import { useRef, useState } from "react";
import type { NeutralLap, StintIn } from "../../api/types";
import { compoundInfo } from "../../lib/format";
import { ticks } from "../../lib/scale";
import { useElementWidth } from "../../lib/useElementWidth";
import { gsap, useGSAP } from "../../motion/gsap";
import { useReducedMotion } from "../../motion/useReducedMotion";
import { boundaries, moveBoundary, ranges, type Stint } from "./plan";

const MIN_LABEL_PX = 34;
const NEUTRAL_WORD = { sc: "SC", vsc: "VSC" } as const;

const pct = (lap: number, total: number) => `${(lap / total) * 100}%`;

/** "L19 · SC" when the stop's in-lap or out-lap is neutralised, else "L16 · Green". */
function stopTag(lap: number, neutral: Map<number, NeutralLap["kind"]>): string {
  const kind = neutral.get(lap) ?? neutral.get(lap + 1);
  return `L${lap} · ${kind ? NEUTRAL_WORD[kind] : "Green"}`;
}

function RealBar({ plan, total }: { plan: StintIn[]; total: number }) {
  let start = 0;
  return (
    <div className="mt-6 grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-2" aria-label={`Real strategy: ${plan.map((s) => `${compoundInfo(s.compound).label} ${s.laps}`).join(", ")}`}>
      <span className="text-[12px] text-muted">Real</span>
      <div className="relative h-1.5 rounded-[2px] bg-inner" aria-hidden>
        {plan.map((s, i) => {
          const left = start;
          start += s.laps;
          return (
            <span key={i} className="absolute inset-y-0 rounded-[2px] opacity-50" style={{ left: pct(left, total), width: `calc(${pct(s.laps, total)} - 2px)`, background: compoundInfo(s.compound).colour }} />
          );
        })}
        {boundaries(plan).map((l) => (
          <span key={l} className="absolute -inset-y-1 w-px bg-text/70" style={{ left: pct(l, total) }} />
        ))}
      </div>
    </div>
  );
}

export function RaceBar({ plan, realPlan, total, redFlagLap, neutralLaps, selected, onSelect, onChange }: {
  plan: Stint[];
  realPlan: StintIn[];
  total: number;
  redFlagLap: number | null;
  neutralLaps: NeutralLap[];
  selected: number | null;
  onSelect: (i: number | null) => void;
  onChange: (p: Stint[]) => void;
}) {
  const [barRef, width] = useElementWidth<HTMLDivElement>();
  const [dragging, setDragging] = useState<number | null>(null);
  const dragRef = useRef<number | null>(null); // same as `dragging`, readable inside the next event
  const planRef = useRef(plan);
  planRef.current = plan;
  const reduced = useReducedMotion();
  const pxPerLap = width / total;
  const stops = boundaries(plan);
  const neutral = new Map(neutralLaps.map((n) => [n.lap, n.kind]));
  const bands = (["sc", "vsc"] as const).flatMap((kind) =>
    ranges(neutralLaps.filter((n) => n.kind === kind).map((n) => n.lap)).map((r) => ({ ...r, kind })),
  );

  // a new plan shape (preset, +/- stop): segments settle into place
  useGSAP(
    () => {
      if (reduced || dragging !== null) return;
      gsap.fromTo("[data-seg]", { scaleY: 0.9, transformOrigin: "50% 50%" }, { scaleY: 1, duration: 0.3, ease: "power3.out", overwrite: true, clearProps: "transform" });
    },
    { scope: barRef, dependencies: [plan.length] },
  );

  const lapAt = (clientX: number) => {
    const box = barRef.current?.getBoundingClientRect();
    if (!box) return 1;
    return Math.round(((clientX - box.left) / box.width) * total);
  };

  const onPointerDown = (i: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = i;
    setDragging(i);
  };
  const onPointerMove = (i: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current !== i) return;
    const next = moveBoundary(planRef.current, i, lapAt(e.clientX));
    if (next !== planRef.current) onChange(next);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    dragRef.current = null;
    setDragging(null);
  };
  const onKey = (i: number) => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 5 : 1;
    const by = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -step : e.key === "ArrowRight" || e.key === "ArrowUp" ? step : 0;
    if (!by) return;
    e.preventDefault();
    onChange(moveBoundary(plan, i, stops[i] + by));
  };

  let start = 0;
  return (
    <div className="select-none pt-7">
      <div ref={barRef} className="relative h-14 rounded-[8px] bg-inner">
        {plan.map((s, i) => {
          const info = compoundInfo(s.compound);
          const left = start;
          start += s.laps;
          const picked = selected === i;
          return (
            <button
              key={i}
              type="button"
              data-seg
              data-no-press
              aria-pressed={picked}
              title={`${info.label} · laps ${left + 1}–${left + s.laps}`}
              aria-label={`Stint ${i + 1}: ${info.label}, ${s.laps} laps. Pick to change its tyre`}
              onClick={() => onSelect(picked ? null : i)}
              className={`absolute inset-y-1.5 flex items-center overflow-hidden rounded-[4px] transition-[filter,box-shadow] duration-150 hover:brightness-110 ${
                picked ? "shadow-[0_0_0_2px_var(--color-bg),0_0_0_3px_var(--color-text)]" : ""
              }`}
              style={{
                left: `calc(${pct(left, total)} + 2px)`,
                width: `calc(${pct(s.laps, total)} - 4px)`,
                backgroundColor: info.colour,
                color: info.text,
              }}
            >
              {s.laps * pxPerLap >= MIN_LABEL_PX && (
                <span aria-hidden className="num px-2 text-sm font-medium">
                  {info.letter}
                  <span className="ml-1 opacity-80">{s.laps}</span>
                </span>
              )}
            </button>
          );
        })}

        {/* safety car / VSC laps: hatched over the stints, never in the way of a click */}
        {bands.map((b) => (
          <span
            key={`${b.kind}-${b.from}`}
            aria-hidden
            className="pointer-events-none absolute inset-y-0 rounded-[2px] border-x border-warn/60"
            style={{
              left: pct(b.from - 1, total),
              width: pct(b.to - b.from + 1, total),
              background: "repeating-linear-gradient(135deg, color-mix(in srgb, var(--color-warn) 45%, transparent) 0 3px, transparent 3px 8px)",
            }}
          >
            <span className="num absolute left-0 top-full mt-1 whitespace-nowrap text-[11px] font-medium text-warn">
              {NEUTRAL_WORD[b.kind]} {b.from === b.to ? `L${b.from}` : `L${b.from}–${b.to}`}
            </span>
          </span>
        ))}

        {redFlagLap !== null && (
          <span aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-accent" style={{ left: pct(redFlagLap, total) }}>
            <span className="num absolute left-1.5 top-full mt-1 whitespace-nowrap text-[11px] text-accent-text">Red flag L{redFlagLap}</span>
          </span>
        )}

        {stops.map((lap, i) => {
          const active = dragging === i;
          const tag = stopTag(lap, neutral);
          return (
            <button
              key={i}
              type="button"
              role="slider"
              data-no-press
              aria-label={`Pit stop ${i + 1}`}
              aria-valuemin={(stops[i - 1] ?? 0) + 1}
              aria-valuemax={(stops[i + 1] ?? total) - 1}
              aria-valuenow={lap}
              aria-valuetext={`in on lap ${lap}, ${tag.split(" · ")[1]}`}
              onPointerDown={onPointerDown(i)}
              onPointerMove={onPointerMove(i)}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={onKey(i)}
              className="group absolute inset-y-0 w-6 -translate-x-1/2 cursor-ew-resize touch-none"
              style={{ left: pct(lap, total) }}
            >
              <span aria-hidden className={`absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors duration-150 ${active ? "bg-white" : "bg-text"}`} />
              <span
                aria-hidden
                className={`absolute left-1/2 top-1/2 h-6 w-3 -translate-x-1/2 -translate-y-1/2 rounded-[3px] border border-bg bg-text transition-transform duration-150 ${active ? "scale-110" : "group-hover:scale-105"}`}
              />
              <span
                aria-hidden
                className={`num pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-[4px] border px-1.5 py-0.5 text-[11px] font-medium transition-colors duration-150 ${
                  tag.endsWith("Green") ? "border-line-strong bg-raised text-text" : "border-warn/60 bg-raised text-warn"
                }`}
              >
                {tag}
              </span>
            </button>
          );
        })}
      </div>

      <RealBar plan={realPlan} total={total} />

      <div aria-hidden className="relative ml-[3rem] mt-1.5 h-4 text-[11px] text-muted">
        {[1, ...ticks(0, total, 8).filter((t) => t >= 5 && t <= total - 4), total].map((t) => (
          <span key={t} className="num absolute -translate-x-1/2" style={{ left: pct(t === 1 ? 0.5 : t === total ? total - 0.5 : t - 0.5, total) }}>
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}
