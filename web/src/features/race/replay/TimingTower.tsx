// The timing tower: one row per car, re-ordered with Flip as positions change.
// While playing, slides take a whole lap period at constant speed and the gap / interval
// numbers roll towards their next value, so the board moves continuously.

import { Flip } from "gsap/Flip";
import type { MutableRefObject } from "react";
import { memo, useRef } from "react";
import { TeamStrip } from "../../../components/ui/team-strip";
import { compoundInfo, lapTime, signed } from "../../../lib/format";
import { gsap, useGSAP } from "../../../motion/gsap";
import { EASE } from "../../../motion/presets";
import { useReducedMotion } from "../../../motion/useReducedMotion";
import type { Best, Row, Snapshot } from "./snapshot";

gsap.registerPlugin(Flip);

export type FlipState = Flip.FlipState;

export const GRID =
  "grid grid-cols-[2.25rem_6.5rem_4rem_4.5rem_4.5rem_5rem_3.75rem_3.75rem_3.75rem_4rem] items-center gap-x-2 px-4";

const BEST_TEXT: Record<Best, string> = { overall: "text-fastest", personal: "text-good", none: "" };

const STATE_TAG: Partial<Record<Row["state"], { text: string; cls: string }>> = {
  pit: { text: "Pit", cls: "bg-warn/15 text-warn" },
  outlap: { text: "Out lap", cls: "bg-text/[0.05] text-muted" },
  retired: { text: "Retired", cls: "bg-accent/15 text-accent-text" },
};

export function TowerHeader() {
  return (
    <div className={`${GRID} h-8 border-b border-line label`} aria-hidden>
      <span>Pos</span>
      <span>Driver</span>
      <span>Tyre</span>
      <span className="text-right">Gap</span>
      <span className="text-right">Int</span>
      <span className="text-right">Last</span>
      <span className="text-right">S1</span>
      <span className="text-right">S2</span>
      <span className="text-right">S3</span>
      <span className="text-right">Laps</span>
    </div>
  );
}

/** A number that rolls from the value it showed to the new one (GSAP writes the text
 *  node directly, so twenty rows rolling costs no React renders). */
function Rolling({ value, fallback, ms, className }: { value: number | null; fallback: string; ms: number; className: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      const node = el.current;
      if (!node) return;
      const from = shown.current;
      if (value === null || from === null || reduced) {
        shown.current = value;
        node.textContent = value === null ? fallback : signed(value, 3);
        return;
      }
      const o = { v: from };
      node.textContent = signed(from, 3); // React just wrote the final value; start from the shown one
      gsap.to(o, {
        v: value,
        duration: ms / 1000,
        ease: "none",
        onUpdate: () => {
          shown.current = o.v;
          node.textContent = signed(o.v, 3);
        },
      });
    },
    { dependencies: [value] },
  );

  return <span ref={el} className={className}>{value === null ? fallback : signed(value, 3)}</span>;
}

function Tyre({ row }: { row: Row }) {
  const info = compoundInfo(row.lap.compound);
  return (
    <span className="flex items-center gap-1.5">
      <span
        aria-hidden
        className="num inline-flex size-5 shrink-0 items-center justify-center rounded-full border-2 text-[0.6875rem] font-medium"
        style={{ borderColor: info.colour, color: info.colour }}
      >
        {info.letter}
      </span>
      <span className="num text-xs text-muted">
        <span className="sr-only">{info.label}, </span>
        {row.lap.tyre_age ?? "–"}
        <span className="sr-only"> laps old</span>
      </span>
    </span>
  );
}

function Delta({ n }: { n: number }) {
  if (n === 0) return null;
  return (
    <span className={`num ml-1 text-[0.6875rem] font-semibold ${n > 0 ? "text-good" : "text-bad"}`} aria-label={`${n > 0 ? "gained" : "lost"} ${Math.abs(n)}`}>
      {n > 0 ? "▲" : "▼"}
      {Math.abs(n)}
    </span>
  );
}

function Sector({ value, best }: { value: number | null; best: Best }) {
  return <span className={`num text-right text-xs ${BEST_TEXT[best] || "text-muted"}`}>{value === null ? "–" : value.toFixed(3)}</span>;
}

function Status({ row, lap }: { row: Row; lap: number }) {
  const tag = STATE_TAG[row.state];
  if (tag) {
    return <span className={`num justify-self-end whitespace-nowrap px-1.5 py-0.5 text-[0.6875rem] font-medium ${tag.cls}`}>{tag.text}</span>;
  }
  return <span className="num text-right text-xs text-muted">{row.state === "lapped" ? row.lap.lap : lap}</span>;
}

function gapFallback(row: Row): string {
  if (row.pos === 1) return "Leader";
  if (row.lapsDown > 0 && row.state !== "retired") return `+${row.lapsDown} lap${row.lapsDown > 1 ? "s" : ""}`;
  return "–";
}

function TowerRow({ row, lap, selected, onSelect, moveMs }: {
  row: Row;
  lap: number;
  selected: boolean;
  onSelect: (code: string) => void;
  moveMs: number;
}) {
  const dim = row.state === "retired";
  const onLap = row.lap.lap === lap;
  return (
    <li data-row data-code={row.code} className="border-b border-line last:border-b-0">
      <button
        type="button"
        data-press
        aria-pressed={selected}
        onClick={() => onSelect(row.code)}
        className={`${GRID} min-h-[1.875rem] w-full text-left transition-colors duration-200 hover:bg-raised ${
          selected ? "bg-raised shadow-[inset_2px_0_0_var(--color-accent)]" : ""
        } ${dim ? "opacity-50" : ""}`}
      >
        <span className="num flex items-baseline font-medium">
          <span>{row.pos}</span>
          <Delta n={row.posDelta} />
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <TeamStrip colour={row.team.colour} className="h-4" />
          {/* one line per car, so a screen shows the whole field */}
          <span className="flex min-w-0 items-baseline gap-1.5 leading-none">
            <span className="font-medium">{row.code}</span>
            <span className="num truncate text-[0.6875rem] text-muted">{row.number ? `#${row.number}` : ""}</span>
          </span>
        </span>
        <Tyre row={row} />
        <Rolling value={row.pos === 1 ? null : row.gap} fallback={gapFallback(row)} ms={moveMs} className={`num text-right text-xs ${row.pos === 1 ? "label" : "text-text"}`} />
        <Rolling value={row.interval} fallback="–" ms={moveMs} className="num text-right text-xs text-good" />
        <span className={`num text-right text-sm font-semibold ${BEST_TEXT[row.lastBest]} ${row.lap.deleted ? "line-through text-muted" : ""}`}>
          {onLap ? lapTime(row.lap.lap_time) : "–"}
        </span>
        <Sector value={onLap ? row.lap.s1 : null} best={row.sectors[0]} />
        <Sector value={onLap ? row.lap.s2 : null} best={row.sectors[1]} />
        <Sector value={onLap ? row.lap.s3 : null} best={row.sectors[2]} />
        <Status row={row} lap={lap} />
      </button>
    </li>
  );
}

/** `flipState` holds the rows' places captured right before the lap changed (see
 *  ReplayPanel.moveTo): the rows then slide from there to their new order. `continuous`
 *  (playing) makes each slide last the whole lap period at constant speed. */
export const TimingTower = memo(function TimingTower({ snap, selected, onSelect, flipState, moveMs, continuous }: {
  snap: Snapshot;
  selected: string | null;
  onSelect: (code: string) => void;
  flipState: MutableRefObject<Flip.FlipState | null>;
  moveMs: number;
  continuous: boolean;
}) {
  const scope = useRef<HTMLOListElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      const prev = flipState.current;
      flipState.current = null;
      if (!prev || reduced) return;
      Flip.from(prev, {
        targets: "[data-row]",
        duration: moveMs / 1000,
        ease: continuous ? EASE.linear : EASE.out,
        onEnter: (els) => gsap.fromTo(els, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3 }),
      });
    },
    { scope, dependencies: [snap.lap] },
  );

  return (
    <ol ref={scope} aria-label={`Timing at the end of lap ${snap.lap}`}>
      {snap.rows.map((row) => (
        <TowerRow key={row.code} row={row} lap={snap.lap} selected={selected === row.code} onSelect={onSelect} moveMs={moveMs} />
      ))}
    </ol>
  );
});

/** Capture the rows' current places; call right before changing the lap. A slide still
 *  in progress is finished first, so the places are the real ones. */
export function captureRows(root: HTMLElement | null): Flip.FlipState | null {
  if (!root) return null;
  Flip.killFlipsOf("[data-row]", true);
  return Flip.getState(root.querySelectorAll("[data-row]"));
}
