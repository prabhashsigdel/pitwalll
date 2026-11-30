// Full-bleed opener: a compact masthead (headline and tagline left, the two ways in right), then
// the product itself as a full-width deck (HeroPreview: the next round's circuit beside the latest
// analysed race's tyre stints, live from the API). The labelled season strip is the deck's bottom band.
// No WebGL here: the page paints at once.

import { useRef } from "react";
import { useReducedMotion } from "../../motion/useReducedMotion";
import { HeroPreview, useLatestRace } from "./HeroPreview";
import { gsap, useGSAP } from "./motion";
import { ExitLink } from "./PageExit";

const EDGE = "px-[clamp(1rem,2.8vw,2.5rem)]";
const PRIMARY = "inline-flex h-11 items-center gap-2 rounded-[8px] bg-accent px-5 font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#c90500] active:scale-[0.98]";
// secondary: a solid raised control with a hairline, not a hollow outline
const SECONDARY = "inline-flex h-11 items-center rounded-[8px] border border-line bg-raised px-5 font-medium shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] transition-[background-color,transform] duration-150 hover:bg-[#232936] active:scale-[0.98]";

export function Hero() {
  const scope = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const latest = useLatestRace();

  useGSAP(
    () => {
      if (reduced) return;
      // the one entrance on load: a short fade and rise, top to bottom
      gsap.from("[data-hero-fade]", { autoAlpha: 0, y: 8, duration: 0.4, ease: "expo.out", stagger: 0.05 });
    },
    { scope, dependencies: [reduced] },
  );

  return (
    <section ref={scope} aria-labelledby="home-title" className="relative">
      <div className={`pb-12 pt-12 ${EDGE}`}>
        <div className="grid items-end gap-8 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <h1
              id="home-title"
              data-hero-fade
              className="text-[40px] font-medium leading-[1.05] tracking-[-0.02em] md:text-[56px] md:tracking-[-0.03em]"
            >
              Read the race from the pit wall
            </h1>
            <p data-hero-fade className="mt-4 text-[18px] leading-[1.55] text-muted">
              Tyre stints, pit battles, what-ifs and forecasts for every 2026 round
            </p>
          </div>
          <div data-hero-fade className="flex flex-wrap gap-3">
            <ExitLink to={latest ? `/race/${latest.round}` : "/race"} className={PRIMARY}>
              {latest ? `Analyse the ${latest.event_name.replace(/ Grand Prix$/, " GP")}` : "Race analysis"} <span aria-hidden>→</span>
            </ExitLink>
            <ExitLink to="/sim" className={SECONDARY}>Try a strategy</ExitLink>
          </div>
        </div>
        <div data-hero-fade className="mt-10">
          <HeroPreview />
        </div>
      </div>
    </section>
  );
}
