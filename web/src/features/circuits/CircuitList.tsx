// Every circuit down the circuits page's left side, styled like the race page's race list:
// this season's calendar in round order, then the venues that have dropped off it. The open
// circuit gets a surface fill and a red left bar; every row keeps one size, with the chance of
// any neutralisation in a fixed column on the right.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { useSchedule } from "../../api/hooks";
import type { CircuitHistory } from "../../api/types";
import { Flag } from "../../components/Flag";
import { pct } from "./odds";

const ROW =
  "relative flex items-center gap-2 rounded-[6px] py-1.5 pl-3 pr-2 text-[14px] xl:h-[var(--row)] xl:max-h-9 xl:py-0";

// venues no longer on the calendar have no schedule row to take a flag from
const PAST_COUNTRY: Record<string, string> = { Jeddah: "sa", "Paul Ricard": "fr", Sakhir: "bh", Imola: "it" };

interface Item {
  c: CircuitHistory;
  round: number | null;
  country: string | null;
}

export function CircuitList({ circuits, selected }: { circuits: CircuitHistory[]; selected: number }) {
  const rounds = useSchedule().data?.rounds ?? [];
  const byRound = new Map(circuits.filter((c) => c.round !== null).map((c) => [c.round!, c]));
  const items: Item[] = [
    ...rounds.flatMap((r) => {
      const c = byRound.get(r.round);
      return c ? [{ c, round: r.round, country: r.country_code }] : [];
    }),
    ...circuits.filter((c) => c.round === null).map((c) => ({ c, round: null, country: PAST_COUNTRY[c.name] ?? null })),
  ];
  const firstPast = items.findIndex((x) => x.round === null);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const active = items.findIndex((x) => x.c.key === selected);
  // below xl the list folds away behind the open circuit's name, as on the race page
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [selected]);
  const current = items[active];

  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const scroller = box.current;
    if (!el || !scroller) return;
    scroller.scrollTo({ top: el.offsetTop - scroller.clientHeight / 2 + el.offsetHeight / 2, behavior: "smooth" });
  }, [selected, items.length]);

  return (
    <nav aria-label="Circuits" className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-3">
        {/* the page title already says Circuits: the rail only needs its picker on narrow screens */}
        <h2 className="sr-only">Circuits</h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="circuit-list"
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 min-w-0 items-center gap-2 rounded-[8px] border border-line px-4 text-sm font-medium transition-colors duration-150 hover:border-line-strong xl:hidden"
        >
          {current?.country && <Flag code={current.country} className="h-3 w-4 shrink-0" />}
          <span className="truncate">{current ? current.c.name : "Pick a circuit"}</span>
          <span aria-hidden className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}>▾</span>
        </button>
      </div>
      <div
        ref={box}
        id="circuit-list"
        className={`relative min-h-0 flex-1 ${open ? "max-h-80" : "hidden"} xl:block xl:max-h-none overflow-y-auto overflow-x-hidden overscroll-contain pr-2 [scrollbar-width:thin]`}>
        <ol
          ref={list}
          style={{ "--n": Math.max(items.length + (firstPast >= 0 ? 1 : 0), 1) } as CSSProperties}
          className="flex flex-col xl:[--row:calc((100svh-10rem)/var(--n))]"
        >
          {items.map((x, i) => {
            const on = x.c.key === selected;
            return (
              <li key={x.c.key}>
                {i === firstPast && (
                  <p className="label flex items-end pb-1 pl-3 xl:h-[var(--row)]">Off the calendar</p>
                )}
                <Link
                  to={`/circuits?c=${x.c.key}`}
                  replace
                  preventScrollReset
                  aria-current={on ? "page" : undefined}
                  className={`${ROW} transition-colors duration-150 ${
                    on ? "bg-surface font-medium text-text" : "text-muted hover:bg-surface/60 hover:text-text"
                  }`}
                >
                  {on && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent" />}
                  {x.country ? <Flag code={x.country} className="h-3.5 w-5 shrink-0" /> : <span className="w-5 shrink-0" />}
                  <span className="min-w-0 flex-1 truncate">{x.c.name}</span>
                  <span className="num w-11 shrink-0 text-right text-[12px] text-muted" title="Races with any neutralisation">
                    {pct(x.c.pct_any)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
