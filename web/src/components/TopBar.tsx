// The slim top bar: wordmark (left), sections (centre), next session (right).
// Motion, all GSAP and all event-driven: the wordmark spells itself in and the bar drops in
// once on first load; the tab under the pointer (else the active one) swells like jelly and
// its neighbours spring aside, one after another; the red underline stretches across to a
// newly active tab and settles; the bar slides away
// while scrolling down and comes back on any scroll up. Reduced motion: everything snaps, nothing slides.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useSchedule } from "../api/hooks";
import { countdownLabel, hhmm, useNow } from "../lib/time";
import { gsap, useGSAP } from "../motion/gsap";
import { useJelly } from "../motion/useJelly";
import { prefersReducedMotion, useReducedMotion } from "../motion/useReducedMotion";
import { Flag } from "./Flag";
import { ThemeToggle } from "./ThemeToggle";

const TABS = [
  { to: "/schedule", label: "Schedule" },
  { to: "/results", label: "Results" },
  { to: "/standings", label: "Standings" },
  { to: "/race", label: "Race analysis" },
  { to: "/sim", label: "Strategy sim" },
  { to: "/predictions", label: "Predictions" },
  { to: "/circuits", label: "Circuits" },
];

const TAB_INSET = 12; // underline inset from the tab edges, px

/** Left edge and width of a tab, relative to the tab list. Uses the layout width, so a tab
 *  caught mid press-dip (scaled about its centre) still measures true. */
function tabBox(tab: HTMLElement, list: HTMLElement) {
  const t = tab.getBoundingClientRect();
  const width = tab.offsetWidth;
  const left = t.left + (t.width - width) / 2 - list.getBoundingClientRect().left + list.scrollLeft;
  return { left, width };
}
const HIDE_AFTER = 120; // px scrolled before the bar may hide

/** Wordmark: on first load the letters come in one at a time, P I T W A L L. */
function Wordmark() {
  const root = useRef<HTMLAnchorElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      if (reduced) return;
      gsap.from("[data-letter]", { autoAlpha: 0, y: 8, duration: 0.4, ease: "power3.out", stagger: 0.07, delay: 0.1, clearProps: "transform" });
    },
    { scope: root, dependencies: [] },
  );

  return (
    <Link
      ref={root}
      to="/"
      aria-label="PITWALL home"
      className="flex justify-self-start text-[18px] font-semibold leading-none tracking-[0.02em]"
    >
      {[..."PITWALL"].map((c, i) => (
        <span key={i} aria-hidden data-letter className="inline-block">
          {c}
        </span>
      ))}
    </Link>
  );
}

/** Right side: "🇦🇪 Practice 1 in 3d 23h · Track 14:02", or "🇦🇪 Practice 1 · Live" with a red
 *  dot while it runs. The red dot means live and nothing else. One line, never wraps. */
function NextSession() {
  const next = useSchedule().data?.next_session;
  const now = useNow();
  if (!next) return <span />;
  const left = countdownLabel(next.utc, now);
  return (
    <Link
      to="/schedule"
      data-nav-in
      aria-label={`${next.event_name}, ${next.name}: ${left ? `starts in ${left}` : "live now"}`}
      className="hidden h-8 items-center gap-2 whitespace-nowrap rounded-lg border border-line px-3 text-[13px] transition-colors duration-150 hover:border-line-strong hover:bg-raised md:max-lg:flex min-[1100px]:flex"
    >
      {!left && <span aria-hidden className="size-2 rounded-full bg-accent" />}
      <Flag code={next.country_code} className="h-3 w-4" />
      <span className="text-text">{next.name}</span>
      {left ? (
        <span className="text-muted">in <span className="num text-text">{left}</span></span>
      ) : (
        <span className="text-accent-text">Live</span>
      )}
      {next.utc_offset_min !== null && (
        <span className="hidden text-muted 2xl:inline">
          · Track <span className="num">{hhmm(now, next.utc_offset_min)}</span>
        </span>
      )}
    </Link>
  );
}

/** Tabs with the hover highlight and the stretchy active underline. */
function Tabs() {
  const list = useRef<HTMLUListElement>(null);
  const underline = useRef<HTMLSpanElement>(null);
  const { pathname } = useLocation();
  const placed = useRef(false);

  // active underline: on a route change it first stretches to cover both tabs, then
  // contracts onto the new one; on first paint and on resize it just snaps
  useLayoutEffect(() => {
    const ul = list.current;
    const line = underline.current;
    if (!ul || !line) return;
    const place = (animate: boolean) => {
      const a = ul.querySelector<HTMLElement>('[aria-current="page"]');
      if (!a) {
        gsap.to(line, { autoAlpha: 0, duration: 0.2 });
        placed.current = false;
        return;
      }
      const box = tabBox(a, ul);
      const x = box.left + TAB_INSET;
      const width = box.width - TAB_INSET * 2;
      if (!animate || !placed.current || prefersReducedMotion()) {
        gsap.set(line, { x, width });
        gsap.to(line, { autoAlpha: 1, duration: 0.25 });
        placed.current = true;
        return;
      }
      const fromX = Number(gsap.getProperty(line, "x"));
      const fromRight = fromX + line.offsetWidth;
      const left = Math.min(fromX, x);
      gsap.killTweensOf(line);
      gsap.timeline()
        .to(line, { x: left, width: Math.max(fromRight, x + width) - left, duration: 0.2, ease: "power2.in" })
        .to(line, { x, width, duration: 0.5, ease: "expo.out" });
    };
    place(true);
    const ro = new ResizeObserver(() => place(false)); // font swap changes tab widths
    ro.observe(ul);
    return () => ro.disconnect();
  }, [pathname]);

  // jelly: the hovered (else active) tab swells and its neighbours spring aside
  const { focus: jelly, rest: leave } = useJelly(list, TABS.findIndex((t) => (t.to === "/" ? pathname === "/" : pathname.startsWith(t.to))));

  return (
    <nav aria-label="Main" className="hidden min-w-0 self-stretch lg:block">
      <ul ref={list} onPointerLeave={leave} className="relative flex h-full">
        {TABS.map((t, i) => (
          <li key={t.to} data-nav-in>
            <NavLink
              to={t.to}
              end={t.to === "/"}
              onPointerEnter={() => jelly(i)}
              onFocus={() => jelly(i)}
              className="relative flex h-full items-center whitespace-nowrap px-3.5 text-[0.9375rem] font-medium text-text"
            >
              <span data-jelly className="inline-block will-change-transform">{t.label}</span>
            </NavLink>
          </li>
        ))}
        <span
          ref={underline}
          aria-hidden
          className="pointer-events-none invisible absolute bottom-0 left-0 h-0.5 rounded-full bg-accent shadow-[0_0_10px_var(--color-accent)]"
        />
      </ul>
    </nav>
  );
}

/** Below lg the tabs don't fit: a menu button opens them as a sheet under the bar. */
function MobileMenu() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-nav"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((o) => !o)}
        className="relative flex size-11 items-center justify-center"
      >
        <span aria-hidden className={`absolute h-0.5 w-5 rounded-full bg-text transition-transform duration-200 ${open ? "rotate-45" : "-translate-y-1"}`} />
        <span aria-hidden className={`absolute h-0.5 w-5 rounded-full bg-text transition-transform duration-200 ${open ? "-rotate-45" : "translate-y-1"}`} />
      </button>
      {open && (
        <nav
          id="mobile-nav"
          aria-label="Main"
          className="absolute inset-x-0 top-full border-b border-line bg-bg/95 px-[clamp(1rem,2.8vw,2.5rem)] pb-4 pt-2 backdrop-blur-md"
        >
          <ul className="flex flex-col">
            {TABS.map((t) => (
              <li key={t.to}>
                <NavLink
                  to={t.to}
                  end={t.to === "/"}
                  className="flex min-h-12 items-center border-b border-line font-display text-xl font-bold uppercase text-text/75 last:border-b-0 aria-[current=page]:text-text aria-[current=page]:shadow-[inset_3px_0_0_var(--color-accent)] aria-[current=page]:pl-3"
                >
                  {t.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

export function TopBar() {
  const bar = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  // drops in once on first load
  useGSAP(
    () => {
      if (reduced) return;
      gsap.from("[data-nav-in]", { y: -14, autoAlpha: 0, duration: 0.7, ease: "expo.out", stagger: 0.035, delay: 0.05, clearProps: "transform" });
    },
    { scope: bar, dependencies: [] },
  );

  // hide while scrolling down, back on any scroll up; firmer backdrop once scrolled
  useGSAP(
    () => {
      const el = bar.current;
      if (!el) return;
      let last = window.scrollY;
      let hidden = false;
      const onScroll = () => {
        const y = window.scrollY;
        el.dataset.scrolled = String(y > 8);
        const hide = y > last && y > HIDE_AFTER;
        if (Math.abs(y - last) > 4 && hide !== hidden && !reduced) {
          hidden = hide;
          gsap.to(el, { yPercent: hide ? -100 : 0, duration: hide ? 0.35 : 0.5, ease: hide ? "power2.in" : "expo.out", overwrite: true });
        }
        last = y;
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      onScroll();
      return () => window.removeEventListener("scroll", onScroll);
    },
    { scope: bar, dependencies: [reduced] },
  );

  return (
    <div
      ref={bar}
      data-scrolled="false"
      className="border-b border-transparent bg-bg/60 transition-[background-color,border-color] duration-300 data-[scrolled=true]:border-line data-[scrolled=true]:bg-bg/85 data-[scrolled=true]:backdrop-blur-md"
    >
      <div className="relative grid h-12 grid-cols-[1fr_auto] items-center gap-x-6 px-[clamp(1rem,2.8vw,2.5rem)] lg:grid-cols-[1fr_auto_1fr]">
        <Wordmark />
        <Tabs />
        <div className="flex items-center justify-self-end gap-2">
          <NextSession />
          <ThemeToggle />
          <MobileMenu />
        </div>
      </div>
    </div>
  );
}
