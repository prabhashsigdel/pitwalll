// App shell: the slim top bar (see TopBar) and the content column, over the landing hero's
// still night sky (.page-sky). Panels everywhere pick up the pointer glow from here.

import { Suspense, useRef } from "react";
import { Outlet, useLocation } from "react-router";
import { useInteractionFx } from "../motion/useInteractionFx";
import { TopBar } from "./TopBar";
import { Skeleton } from "./ui/skeleton";

/** Shown while a lazily loaded page's code arrives: a title bar and a panel. */
function PageFallback() {
  return (
    <div aria-busy="true" aria-label="Loading page">
      <Skeleton className="mb-3 h-3 w-32" />
      <Skeleton className="mb-8 h-12 w-80 max-w-full" />
      <Skeleton className="h-96" />
    </div>
  );
}

export function Layout() {
  const { pathname } = useLocation();
  const shell = useRef<HTMLDivElement>(null);
  useInteractionFx();
  const landing = pathname === "/"; // full bleed, no column; and no page-in: a transformed
  // ancestor would break its pinned sections
  const race = pathname.startsWith("/race/"); // full width: the race list sits on the left edge
  // and the race page caps its own content column
  return (
    <div ref={shell} className="relative isolate min-h-dvh">
      {!landing && <div aria-hidden className="page-sky" />}
      <header className="sticky top-0 z-20">
        <TopBar />
      </header>
      <main className={landing ? undefined : `mx-auto w-full ${race ? "" : "max-w-[100rem]"} px-[clamp(1rem,2.8vw,2.5rem)] pb-20 pt-10 [overflow-y:clip]`}>
        {/* each section of the site eases in on arrival (main clips the few px it starts
            below, so the rise never makes the page scroll); moving within one (race to race)
            keeps the page mounted, and the page fades its own content in */}
        <div key={pathname.split("/")[1]} className={landing ? undefined : "page-in"}>
          <Suspense fallback={landing ? <div className="min-h-svh" /> : <PageFallback />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      <footer className="border-t border-line px-[clamp(1rem,2.8vw,2.5rem)] py-6 text-xs text-muted">
        <p className="mx-auto max-w-[100rem]">
          PITWALL is an unofficial fan project and isn't associated in any way with the Formula 1 companies.
          F1, FORMULA ONE and related marks are trade marks of Formula One Licensing B.V. Timing data via
          FastF1.
        </p>
      </footer>
    </div>
  );
}
