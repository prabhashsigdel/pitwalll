// 03 Battles: the undercut told by two team-colour bars. The car behind pits first, loses
// time, then flies on fresh tyres and comes out ahead. Illustrative race, real team colours
// (the top two constructors).

import { useRef } from "react";
import { useStandings } from "../../api/hooks";
import { CarGlyph } from "../../components/CarGlyph";
import { gsap } from "./motion";
import { StoryFrame } from "./StoryFrame";
import { useStoryTimeline } from "./useStoryTimeline";

const FINAL = { attacker: 0.97, defender: 0.9 }; // share of the track at the end of the scrub
const SECONDS_PER_TRACK = 14; // turns the bar difference into a believable gap

/** A lane is a full-width bar slid in from the left: xPercent -100 = empty, 0 = full. */
const shift = (p: number) => (p - 1) * 100;

function Lane({ who, name, colour }: { who: "attacker" | "defender"; name: string; colour: string }) {
  return (
    <div>
      <p className="mb-2 flex items-center justify-between text-sm">
        <span className="font-medium">{name}</span>
        {who === "attacker" && (
          <span data-pit className="text-[13px] text-muted">Pits for fresh softs</span>
        )}
      </p>
      <div className="relative h-12 overflow-hidden rounded-lg bg-inner">
        <div
          data-lane={who}
          className="absolute inset-0 flex items-center justify-end"
          style={{
            transform: `translateX(${shift(FINAL[who])}%)`,
            background: colour,
          }}
        >
          <CarGlyph colour="var(--color-ink)" className="mr-2 h-7 w-auto" />
        </div>
      </div>
    </div>
  );
}

export function StoryBattle() {
  const scope = useRef<HTMLElement>(null);
  const teams = useStandings().data?.constructors ?? [];
  const defender = teams[0]?.team ?? { name: "Leader", colour: "var(--color-text)" };
  const attacker = teams[1]?.team ?? { name: "Chaser", colour: "var(--color-accent)" };

  useStoryTimeline(scope, (tl) => {
    const root = scope.current;
    const a = root?.querySelector<HTMLElement>("[data-lane=attacker]");
    const d = root?.querySelector<HTMLElement>("[data-lane=defender]");
    const gap = root?.querySelector<HTMLElement>("[data-gap]");
    if (!a || !d) return;
    const state = { a: 0, d: 0 };
    const sync = () => {
      gsap.set(a, { xPercent: shift(state.a), x: 0 });
      gsap.set(d, { xPercent: shift(state.d), x: 0 });
      if (gap) {
        const s = (state.a - state.d) * SECONDS_PER_TRACK;
        gap.textContent = `${s >= 0 ? "+" : "−"}${Math.abs(s).toFixed(1)}s`;
        gap.dataset.ahead = String(s >= 0);
      }
    };
    gsap.set([a, d], { transform: "none" }); // hand positioning over to xPercent
    tl.eventCallback("onUpdate", sync);
    tl.fromTo(state, { d: 0 }, { d: 0.62, duration: 1 }, 0)
      .to(state, { d: FINAL.defender, duration: 1.2 }, 1)
      .fromTo(state, { a: 0 }, { a: 0.58, duration: 0.9 }, 0)
      .to(state, { a: 0.6, duration: 0.4, ease: "power2.out" }, 0.9) // in the pit lane
      .to(state, { a: FINAL.attacker, duration: 0.9, ease: "power2.in" }, 1.3)
      .from("[data-pit]", { autoAlpha: 0, scale: 0.8, duration: 0.15 }, 0.85);
    sync();
  }, "+=170%");

  return (
    <StoryFrame
      ref={scope}
      index="03 / 04"
      kicker="Pit stop battles"
      title="Who jumped who"
      copy={
        <p>
          Every pit stop near another car becomes a battle: pit loss, tyre gain and car pace added up to show
          whether the undercut worked and why.
        </p>
      }
      visual={
        <div className="flex flex-col gap-6">
          <Lane who="defender" name={defender.name} colour={defender.colour} />
          <Lane who="attacker" name={attacker.name} colour={attacker.colour} />
          <div className="flex items-end justify-between border-t border-line pt-4">
            <span className="text-[14px] text-muted">{attacker.name} vs {defender.name}, illustrative undercut</span>
            <span className="text-right">
              <span data-gap data-ahead="true" className="num block text-[clamp(2rem,3.5vw,3rem)] font-medium leading-none data-[ahead=true]:text-good data-[ahead=false]:text-bad">
                +{((FINAL.attacker - FINAL.defender) * SECONDS_PER_TRACK).toFixed(1)}s
              </span>
              <span className="text-[13px] text-muted">Undercut gain</span>
            </span>
          </div>
        </div>
      }
    />
  );
}
