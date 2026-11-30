// The site's call to action, as on the landing hero: a signal-red pill whose label a band of
// light sweeps across every few seconds (React Bits ShinyText). The arrow walks out on hover.

import type { ComponentType, ReactNode } from "react";
import { Link } from "react-router";
import ShinyText from "./ShinyText";

type LinkLike = ComponentType<{ to: string; className?: string; children: ReactNode }>;

export function CtaLink({ to, children, as: As = Link, className = "" }: {
  to: string;
  children: string;
  /** the link element, e.g. the landing page's ExitLink (plays the exit transition) */
  as?: LinkLike;
  className?: string;
}) {
  return (
    <As
      to={to}
      className={`group inline-flex min-h-12 items-center gap-3 rounded-full bg-accent px-7 font-semibold text-white transition-[gap] duration-300 hover:gap-5 ${className}`}
    >
      <ShinyText text={children} color="#ffe1de" shineColor="#ffffff" speed={2.4} delay={1.2} shineWidth={45} glow={0.45} />
      <span aria-hidden>→</span>
    </As>
  );
}
