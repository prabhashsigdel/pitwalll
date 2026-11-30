// "/": the landing page. The season-globe hero, four pinned scroll stories, then the countdown
// and championship cards. Lenis, the shader and the scroll plugins live only in this route's
// chunk; leaving through any CTA plays the exit transition into the dashboard.

import { useRef } from "react";
import { useReducedMotion } from "../../motion/useReducedMotion";
import { Finale } from "./Finale";
import { Hero } from "./Hero";
import { PageExitProvider } from "./PageExit";
import { StoryBattle } from "./StoryBattle";
import { StoryDeg } from "./StoryDeg";
import { StoryReplay } from "./StoryReplay";
import { StoryStats } from "./StoryStats";
import { useLenis } from "./useLenis";
import { useScrollReveal } from "./useScrollReveal";

export function LandingPage() {
  const root = useRef<HTMLDivElement>(null);
  useLenis(!useReducedMotion());
  useScrollReveal(root);

  return (
    <PageExitProvider>
      {/* Layout renders "/" full bleed (no centred, padded column) */}
      <div ref={root} className="relative">
        <Hero />
        <StoryStats />
        <StoryDeg />
        <StoryBattle />
        <StoryReplay />
        <Finale />
      </div>
    </PageExitProvider>
  );
}
