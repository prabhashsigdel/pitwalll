// A key number (lap time, gap, points) that decodes into place the first time it scrolls
// into view. Later value changes just swap the text: the scramble plays once per mount.

import { useRef, type MutableRefObject } from "react";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";
import { gsap, useGSAP } from "./gsap";
import { DURATION } from "./presets";
import { useReducedMotion } from "./useReducedMotion";

gsap.registerPlugin(ScrambleTextPlugin);

const DIGITS = "0123456789";

type SpanProps = { text: string; className?: string; played: MutableRefObject<boolean>; chars: string; ready: boolean };

function ScrambleSpan({ text, className, played, chars, ready }: SpanProps) {
  const el = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    (_ctx, contextSafe) => {
      const node = el.current;
      if (!node || reduced || played.current || !ready || !contextSafe) return;
      const play = contextSafe(() => {
        played.current = true;
        gsap.to(node, { duration: DURATION.slow * 0.7, ease: "none", scrambleText: { text, chars, speed: 0.8 } });
      });
      const io = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        play();
      }, { threshold: 0.5 });
      io.observe(node);
      return () => io.disconnect();
    },
    { scope: el, dependencies: [] },
  );

  return <span ref={el} className={className}>{text}</span>;
}

/** `chars`: characters shown while decoding (GSAP also accepts "upperCase" etc).
 *  `ready`: false while the real value is still loading, so the one-off scramble waits for it. */
export function ScrambleNumber({ text, className, chars = DIGITS, ready = true }: {
  text: string;
  className?: string;
  chars?: string;
  ready?: boolean;
}) {
  const played = useRef(false);
  // keyed by text: React never patches a text node GSAP has rewritten
  return <ScrambleSpan key={text} text={text} className={className} played={played} chars={chars} ready={ready} />;
}
