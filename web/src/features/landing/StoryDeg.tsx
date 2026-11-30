// 02 Tyre degradation: three compound curves draw themselves across the scroll, softest
// first, with the latest race's fitted numbers beside them. Curve shapes are illustrative.

import { useRef } from "react";
import { useDeg, useRaces } from "../../api/hooks";
import { compoundInfo, signed } from "../../lib/format";
import { StoryFrame } from "./StoryFrame";
import { useStoryTimeline } from "./useStoryTimeline";

const W = 800;
const H = 420;
// lap time loss vs tyre age: soft is quick then falls off a cliff, hard barely moves
const CURVES = [
  { code: "HARD", d: "M60 330 C 260 322, 480 300, 760 262" },
  { code: "MEDIUM", d: "M60 300 C 240 286, 420 250, 600 196 S 720 150, 760 128" },
  { code: "SOFT", d: "M60 270 C 160 258, 260 236, 340 196 C 400 166, 430 110, 470 40" },
] as const;

function LatestDeg() {
  const races = useRaces();
  const last = races.data?.filter((r) => r.is_reliable !== false).at(-1);
  const deg = useDeg(last?.round ?? 0);
  const fitted = deg.data?.compounds.filter((c) => c.deg_per_lap !== null && !c.low_confidence) ?? [];
  if (!last || fitted.length === 0) return null;
  return (
    <div className="mt-8">
      <p className="text-[14px] text-muted">Fitted at the {last.event_name}</p>
      <ul className="mt-3 flex flex-wrap gap-x-8 gap-y-3">
        {fitted.map((c) => (
          <li key={c.compound}>
            <span className="flex items-center gap-2 text-sm text-muted">
              <span aria-hidden className="size-2 rounded-full" style={{ background: compoundInfo(c.compound).colour }} />
              {compoundInfo(c.compound).label}
            </span>
            <span className="num text-2xl font-medium text-text">{signed(c.deg_per_lap!, 3)}<span className="text-sm text-muted"> s/lap</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StoryDeg() {
  const scope = useRef<HTMLElement>(null);

  useStoryTimeline(scope, (tl) => {
    tl.from("[data-axis]", { drawSVG: 0, duration: 0.4, stagger: 0.1 }, 0);
    CURVES.forEach((c, i) => {
      tl.from(`[data-curve="${c.code}"]`, { drawSVG: 0, duration: 1, ease: "power1.inOut" }, 0.3 + i * 0.7)
        .from(`[data-curve-label="${c.code}"]`, { autoAlpha: 0, x: -8, duration: 0.3 }, 1.1 + i * 0.7);
    });
  });

  return (
    <StoryFrame
      ref={scope}
      index="02 / 04"
      kicker="Tyre degradation"
      title="Watch the rubber go off"
      copy={
        <>
          <p>Every clean lap is fuel corrected and set against the driver's own baseline, then fitted per compound, so you see what each tyre really costs per lap.</p>
          <LatestDeg />
        </>
      }
      visual={
        <figure>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img"
          aria-label="Illustration: lap time loss against tyre age. Soft degrades fastest, then medium, hard is flattest.">
          {[0, 1, 2, 3].map((i) => (
            <line key={i} x1={60} x2={760} y1={60 + i * 90} y2={60 + i * 90} stroke="var(--color-line)" strokeWidth={1} />
          ))}
          <line data-axis x1={60} x2={60} y1={20} y2={360} stroke="var(--color-line-strong)" strokeWidth={1.5} />
          <line data-axis x1={60} x2={770} y1={360} y2={360} stroke="var(--color-line-strong)" strokeWidth={1.5} />
          <text x={760} y={392} textAnchor="end" className="num" fontSize="13" fill="var(--color-muted)">Tyre age →</text>
          <text x={72} y={34} className="num" fontSize="13" fill="var(--color-muted)">↑ Lap time lost</text>
          {CURVES.map((c) => {
            const info = compoundInfo(c.code);
            return <path key={c.code} data-curve={c.code} d={c.d} fill="none" stroke={info.colour} strokeWidth={3} strokeLinecap="round" />;
          })}
          <text data-curve-label="SOFT" x={480} y={44} className="num" fontSize="15" fill="var(--color-soft)">Soft</text>
          <text data-curve-label="MEDIUM" x={770} y={124} textAnchor="end" className="num" fontSize="15" fill="var(--color-medium)" dy={-12}>Medium</text>
          <text data-curve-label="HARD" x={770} y={258} textAnchor="end" className="num" fontSize="15" fill="var(--color-hard)" dy={-12}>Hard</text>
        </svg>
        <figcaption className="mt-3 text-[13px] text-muted">Curve shapes are illustrative; the figures beside them are fitted from the last race</figcaption>
        </figure>
      }
    />
  );
}
