// 04 Replay teaser: a circuit outline draws itself, then a car runs a lap along it.
// The track is the shared Las Vegas outline (see track.ts).

import { useRef } from "react";
import { StoryFrame } from "./StoryFrame";
import { SECTORS, START_LINE, TRACK, TRACK_VIEWBOX_ATTR } from "./track";
import { useStoryTimeline } from "./useStoryTimeline";


export function StoryReplay() {
  const scope = useRef<HTMLElement>(null);

  useStoryTimeline(scope, (tl) => {
    tl.from("[data-track]", { drawSVG: 0, duration: 1.4, ease: "power1.inOut", stagger: 0.15 }, 0)
      .from("[data-sector]", { autoAlpha: 0, y: 6, duration: 0.25, stagger: 0.3 }, 0.4)
      .from("[data-car]", { autoAlpha: 0, duration: 0.1 }, 1.5)
      .to("[data-car]", {
        duration: 1.6,
        ease: "power1.inOut",
        motionPath: { path: "#replay-track", align: "#replay-track", alignOrigin: [0.5, 0.5] },
      }, 1.5);
  }, "+=200%");

  return (
    <StoryFrame
      ref={scope}
      index="04 / 04"
      kicker="Race replay"
      title="Replay any lap"
      copy={<p>Car positions, lap by lap, on the real circuit: scrub through a race and watch the strategy play out on track.</p>}
      visual={
        <svg viewBox={TRACK_VIEWBOX_ATTR} className="h-auto w-full" role="img" aria-label="Illustration: a circuit outline with a car lapping it.">
          <path data-track d={TRACK} fill="none" stroke="var(--color-line-strong)" strokeWidth={22} strokeLinejoin="round" />
          <path data-track id="replay-track" d={TRACK} fill="none" stroke="var(--color-accent)" strokeWidth={2.5} strokeLinejoin="round" />
          <line x1={START_LINE.x1} x2={START_LINE.x2} y1={START_LINE.y} y2={START_LINE.y} stroke="var(--color-text)" strokeWidth={3} />
          {SECTORS.map((s) => (
            <text key={s.label} data-sector x={s.x} y={s.y} className="num" fontSize="14" fill="var(--color-muted)">{s.label}</text>
          ))}
          <circle data-car cx={0} cy={0} r={9} fill="var(--color-text)" stroke="var(--color-accent)" strokeWidth={3}
            transform="translate(668 92)" />
        </svg>
      }
    />
  );
}
