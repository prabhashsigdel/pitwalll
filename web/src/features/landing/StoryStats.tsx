// 01 How the season was run: three findings from DuckDB instead of raw totals (those live in
// the hero's strip). One stacked bar of every race lap by compound, then the longest stint on
// one set of tyres and the biggest climb from the grid. When the section first comes into
// view the bar draws once, left to right, and the two findings rise after it; no scrubbing,
// and nothing moves with reduced motion. The wrappers are always rendered, so the animation
// has targets even before the data arrives.

import { useRef } from "react";
import { useSeasonFindings } from "../../api/hooks";
import type { SeasonFindings } from "../../api/types";
import { TeamStrip } from "../../components/ui/team-strip";
import { compoundInfo } from "../../lib/format";
import { useReducedMotion } from "../../motion/useReducedMotion";
import { gsap, useGSAP } from "./motion";

const fmt = (n: number) => n.toLocaleString("en-GB");
const gp = (name: string) => name.replace(/ Grand Prix$/, " GP");

function CompoundChip({ compound, children }: { compound: string; children: React.ReactNode }) {
  const info = compoundInfo(compound);
  return (
    <span className="num inline-flex h-5 items-center rounded-[4px] px-1.5 text-[11px] font-medium" style={{ backgroundColor: info.colour, color: info.text }}>
      {children}
    </span>
  );
}

/** Race laps by compound: one bar with 2px gaps, then the list. Only the real compounds are
 *  drawn; the few laps the timing data has no compound for go in a footnote, so the figures
 *  still reconcile with the strip's official total. */
function Mileage({ data }: { data: SeasonFindings | undefined }) {
  const parts = (data?.compounds ?? []).filter((p) => p.compound !== "UNKNOWN");
  const unknown = data?.compounds.find((p) => p.compound === "UNKNOWN")?.laps ?? 0;
  const total = parts.reduce((n, p) => n + p.laps, 0);
  return (
    <section aria-labelledby="mileage-title" className="panel p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h3 id="mileage-title" className="text-[15px] font-medium">Laps by compound</h3>
        <p className="text-[13px] text-muted">{total ? <><span className="num">{fmt(total)}</span> race laps</> : "–"}</p>
      </div>
      <div
        data-bar
        role="img"
        aria-label={parts.map((p) => `${compoundInfo(p.compound).label} ${p.laps} laps`).join(", ")}
        className="mt-4 flex h-4 gap-0.5 overflow-hidden rounded-[4px] bg-inner"
      >
        {parts.map((p) => (
          <span key={p.compound} style={{ flexGrow: p.laps, backgroundColor: compoundInfo(p.compound).colour }} />
        ))}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
        {parts.map((p) => (
          <li key={p.compound} className="flex items-center gap-2 text-[14px]">
            <CompoundChip compound={p.compound}>{compoundInfo(p.compound).letter}</CompoundChip>
            <span className="text-muted">{compoundInfo(p.compound).label}</span>
            <span className="num">{fmt(p.laps)}</span>
            <span className="num text-muted">{total ? `${((p.laps / total) * 100).toFixed(1)}%` : ""}</span>
          </li>
        ))}
      </ul>
      {unknown > 0 && data && (
        <p className="mt-4 text-[12px] text-muted">
          The other <span className="num">{fmt(unknown)}</span> of the season's <span className="num">{fmt(data.total_laps)}</span> classified laps have no compound in the timing data
        </p>
      )}
    </section>
  );
}

function Finding({ label, figure, children }: { label: string; figure: React.ReactNode; children: React.ReactNode }) {
  return (
    <div data-finding className="panel p-6">
      <p className="text-[14px] text-muted">{label}</p>
      <p className="num mt-3 text-[clamp(2.25rem,4vw,3.5rem)] font-medium leading-none tracking-[-0.03em]">{figure}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-[14px]">{children}</div>
    </div>
  );
}

export function StoryStats() {
  const scope = useRef<HTMLElement>(null);
  const data = useSeasonFindings().data;
  const stint = data?.longest_stint;
  const climb = data?.biggest_climb;

  const reduced = useReducedMotion();

  useGSAP(
    () => {
      if (reduced) return;
      gsap
        .timeline({ scrollTrigger: { trigger: scope.current, start: "top 70%", once: true } })
        .from("[data-bar]", { clipPath: "inset(0 100% 0 0)", duration: 0.8, ease: "expo.out" })
        .from("[data-finding]", { autoAlpha: 0, y: 12, stagger: 0.06, duration: 0.4, ease: "expo.out" }, 0.2);
    },
    { scope, dependencies: [reduced] },
  );

  return (
    <section ref={scope} aria-labelledby="stats-title" className="relative">
      <div className="py-24">
        <div className="mx-auto w-full max-w-[1920px] px-[clamp(1rem,4vw,4rem)]">
          <p className="num text-[clamp(0.75rem,0.9vw,0.875rem)] text-muted">01 / 04</p>
          <p className="mt-3 text-[15px] text-muted">Season findings</p>
          <h2 id="stats-title" data-reveal-words className="mt-2 text-[32px] font-medium leading-[1.15] tracking-[-0.01em]">
            How the season was run
          </h2>
          <div className="mt-12 grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <Mileage data={data} />
            <Finding label="Longest stint on one set" figure={stint ? <>{stint.laps}<span className="text-[0.4em] text-muted"> laps</span></> : "–"}>
              {stint && (
                <>
                  <CompoundChip compound={stint.compound}>{compoundInfo(stint.compound).letter}</CompoundChip>
                  <TeamStrip colour={stint.team.colour} className="h-4" />
                  <span>{stint.full_name}</span>
                  <span className="text-muted">{gp(stint.event_name)}</span>
                </>
              )}
            </Finding>
            <Finding label="Biggest climb from the grid" figure={climb ? <>P{climb.grid} <span className="text-muted">→</span> P{climb.finish}</> : "–"}>
              {climb && (
                <>
                  <TeamStrip colour={climb.team.colour} className="h-4" />
                  <span>{climb.full_name}</span>
                  <span className="text-muted">{gp(climb.event_name)}</span>
                </>
              )}
            </Finding>
          </div>
        </div>
      </div>
    </section>
  );
}
