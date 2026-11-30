// Leaving the landing page: a red sheet wipes up over everything, then a dark one, and the
// dashboard page eases in underneath (Layout's page-in). Links call `exit(to)` instead of
// navigating directly.

import { createContext, useCallback, useContext, useRef, type AnchorHTMLAttributes, type MouseEvent, type ReactNode, type Ref } from "react";
import { Link, useNavigate } from "react-router";
import { prefersReducedMotion } from "../../motion/useReducedMotion";
import { gsap } from "./motion";

const ExitContext = createContext<(to: string) => void>(() => {});

export function PageExitProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const sheets = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  const exit = useCallback(
    (to: string) => {
      const go = () => {
        window.scrollTo(0, 0);
        navigate(to);
      };
      if (busy.current || !sheets.current || prefersReducedMotion()) return go();
      busy.current = true;
      gsap
        .timeline({ onComplete: go })
        .set(sheets.current, { autoAlpha: 1 })
        .fromTo(sheets.current.children, { clipPath: "inset(100% 0 0 0)" }, {
          clipPath: "inset(0% 0 0 0)", duration: 0.55, ease: "expo.inOut", stagger: 0.12,
        });
    },
    [navigate],
  );

  return (
    <ExitContext.Provider value={exit}>
      {children}
      <div ref={sheets} aria-hidden className="invisible fixed inset-0 z-50">
        <div className="absolute inset-0 bg-accent" />
        <div className="absolute inset-0 bg-bg" />
      </div>
    </ExitContext.Provider>
  );
}

/** A router link that plays the exit transition first (modified clicks open normally). Takes
 *  a ref and extra anchor props, like a router Link. */
export function ExitLink({ to, className, children, ref, ...rest }: {
  to: string;
  className?: string;
  children: ReactNode;
  ref?: Ref<HTMLAnchorElement>;
} & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick">) {
  const exit = useContext(ExitContext);
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    exit(to);
  };
  return <Link ref={ref} to={to} onClick={onClick} className={className} {...rest}>{children}</Link>;
}
