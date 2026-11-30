// Closing section: countdown to the next session and the championship top three as cards.
// Clicking a card features it (the same three cards re-flow, animated with Flip); switching
// drivers / constructors swaps in a new set, which rises in.

import { useLayoutEffect, useRef, useState } from "react";
import { useSchedule, useStandings } from "../../api/hooks";
import type { Standings } from "../../api/types";
import { CarGlyph } from "../../components/CarGlyph";
import { Flag } from "../../components/Flag";
import { Segmented } from "../../components/ui/segmented";
import { countdown, useNow } from "../../lib/time";
import { prefersReducedMotion } from "../../motion/useReducedMotion";
import { Flip, gsap, useGSAP } from "./motion";
import { ExitLink } from "./PageExit";

type Tab = "drivers" | "constructors";
type Card = { id: string; name: string; sub: string; colour: string; points: number };

function topThree(s: Standings, tab: Tab): Card[] {
  return tab === "drivers"
    ? s.drivers.slice(0, 3).map((d) => ({ id: d.code, name: d.full_name, sub: d.team.name, colour: d.team.colour, points: d.points }))
    : s.constructors.slice(0, 3).map((t) => ({
        id: t.team.name, name: t.team.name, sub: `${t.wins} ${t.wins === 1 ? "win" : "wins"}`, colour: t.team.colour, points: t.points,
      }));
}

function Countdown() {
  const next = useSchedule().data?.next_session;
  const now = useNow();
  const left = next ? countdown(next.utc, now) : null;
  if (!next) return <p className="text-2xl font-medium">Season complete</p>;
  const [h, m, s] = left ?? [0, 0, 0];
  const parts = [
    { v: Math.floor(h / 24), l: "days" },
    { v: h % 24, l: "hrs" },
    { v: m, l: "min" },
    { v: s, l: "sec" },
  ];
  return (
    <div>
      <p className="flex items-center gap-2 text-[15px] text-muted">
        {left ? "Next session" : "Live now"} · <Flag code={next.country_code} /> {next.event_name}, {next.name}
      </p>
      <p className="mt-4 flex gap-[clamp(0.75rem,2vw,2rem)]" aria-label={left ? `${parts.map((p) => `${p.v} ${p.l}`).join(", ")} to go` : "Session under way"}>
        {parts.map((p) => (
          <span key={p.l} aria-hidden className="flex flex-col">
            <span className="num text-[clamp(2.5rem,5vw,4.5rem)] font-medium leading-none tracking-[-0.03em]">
              {String(p.v).padStart(2, "0")}
            </span>
            <span className="mt-2 text-[13px] text-muted">{p.l}</span>
          </span>
        ))}
      </p>
    </div>
  );
}

function TopCards({ data }: { data: Standings }) {
  const [tab, setTab] = useState<Tab>("drivers");
  const [featured, setFeatured] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  const state = useRef<Flip.FlipState | null>(null);
  const cards = topThree(data, tab);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from("[data-card]", {
        y: 40,
        autoAlpha: 0,
        duration: 0.9,
        ease: "expo.out",
        stagger: 0.1,
        clearProps: "transform,opacity,visibility", // hand the cards back to Flip
        scrollTrigger: { trigger: grid.current, start: "top 85%", once: true },
      });
    },
    { scope: grid, dependencies: [] },
  );

  const capture = () => {
    if (grid.current) state.current = Flip.getState(grid.current.querySelectorAll("[data-card]"));
  };

  // featured swap: same cards, new grid slots. If interrupted, jump to the end so no card is
  // ever left with half-applied Flip sizes (killing it mid-way did exactly that)
  useLayoutEffect(() => {
    const prev = state.current;
    state.current = null;
    if (!prev || !grid.current || prefersReducedMotion()) return;
    const tl = Flip.from(prev, {
      targets: grid.current.querySelectorAll("[data-card]"),
      duration: 0.7,
      ease: "expo.inOut",
      scale: false,
    });
    return () => {
      tl.progress(1);
    };
  }, [featured]);

  // drivers <-> constructors: a different set of cards, so nothing to morph; they rise in, P1 first
  const shownTab = useRef(tab);
  useGSAP(
    () => {
      if (shownTab.current === tab) return;
      shownTab.current = tab;
      if (prefersReducedMotion()) return;
      gsap.from("[data-card]", {
        y: 24,
        autoAlpha: 0,
        duration: 0.6,
        ease: "expo.out",
        stagger: 0.08,
        clearProps: "transform,opacity,visibility",
      });
    },
    { scope: grid, dependencies: [tab] },
  );

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="text-[15px] text-muted">Championship after round {data.after_round}</p>
        <Segmented
          label="Championship"
          options={["drivers", "constructors"] as const}
          value={tab}
          onChange={(t) => {
            setTab(t);
            setFeatured(0);
          }}
        />
      </div>
      <div ref={grid} className="mt-5 grid min-h-[clamp(20rem,30vw,28rem)] grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] grid-rows-2 gap-4">
        {cards.map((c, i) => {
          const isFeatured = i === featured;
          return (
            <button
              key={c.id}
              type="button"
              data-card
              data-no-press
              data-flip-id={c.id}
              aria-pressed={isFeatured}
              onClick={() => {
                if (isFeatured) return;
                capture();
                setFeatured(i);
              }}
              className={`panel group relative overflow-hidden p-6 text-left transition-colors duration-150 hover:bg-raised ${
                isFeatured ? "col-start-1 row-span-2 row-start-1" : "col-start-2"
              }`}
            >
              <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: c.colour }} />
              <span className="relative flex h-full flex-col justify-end">
                <span className="num text-[13px] text-muted">P{i + 1}</span>
                <span className={`mt-1 block font-medium leading-[1.1] tracking-[-0.01em] ${isFeatured ? "text-[clamp(1.75rem,3vw,2.75rem)]" : "text-[clamp(1.1rem,1.5vw,1.5rem)]"}`}>
                  {c.name}
                </span>
                <span className="mt-1 block text-sm text-muted">{c.sub}</span>
                <span className={`num mt-3 block font-medium ${isFeatured ? "text-[clamp(2.25rem,3.5vw,3.5rem)]" : "text-2xl"}`}>
                  {c.points}<span className="text-sm text-muted"> pts</span>
                </span>
              </span>
              {isFeatured && (
                <CarGlyph colour={c.colour} className="pointer-events-none absolute right-[-6%] top-[22%] h-[28%] w-auto opacity-90" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Finale() {
  const standings = useStandings();
  return (
    <section aria-label="Next session and championship" className="relative border-t border-line py-[clamp(4rem,12vh,9rem)]">
      <div className="mx-auto grid w-full max-w-[1920px] gap-[clamp(2.5rem,5vw,6rem)] px-[clamp(1rem,4vw,4rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex flex-col justify-between gap-12">
          <Countdown />
          <div>
            <h2 data-reveal-words className="mt-2 text-[32px] font-medium leading-[1.15] tracking-[-0.01em]">
              Every round of the season, read from the pit wall
            </h2>
            <div className="mt-8 flex flex-wrap gap-3">
              <ExitLink to="/race" className="inline-flex h-12 items-center gap-2 rounded-[10px] bg-accent px-5 font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#c90500] active:scale-[0.98]">
                Open race analysis <span aria-hidden>→</span>
              </ExitLink>
              <ExitLink to="/standings" className="inline-flex h-12 items-center rounded-[10px] border border-line-strong px-5 font-medium transition-[background-color,transform] duration-150 hover:bg-raised active:scale-[0.98]">
                Full standings
              </ExitLink>
            </div>
          </div>
        </div>
        {standings.data ? <TopCards data={standings.data} /> : <div className="panel min-h-[20rem]" />}
      </div>
    </section>
  );
}
