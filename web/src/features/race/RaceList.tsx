// Every round of the season down the race page's left side. The open race gets a surface
// fill and a red left bar; hovering only loads a race in the background, a click opens it.
// Rounds not analysed yet are listed, dimmed.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { prefetchRace, useRaces, useSchedule } from "../../api/hooks";
import { Flag } from "../../components/Flag";

// one row per round; on wide screens the rows share the column's height
const ROW =
  "relative flex items-center rounded-[6px] py-1.5 pl-3 pr-2 text-[14px] xl:h-[var(--row)] xl:max-h-9 xl:py-0";

export function RaceList({ round }: { round: number }) {
  const rounds = useSchedule().data?.rounds ?? [];
  const ready = new Set((useRaces().data ?? []).map((r) => r.round));
  const client = useQueryClient();
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const active = rounds.findIndex((r) => r.round === round);
  // below xl the list folds away behind the open race's name, so it doesn't push the page down
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [round]);
  const current = rounds[active];

  // keep the open race in view inside the list (never scrolls the page itself)
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const scroller = box.current;
    if (!el || !scroller) return;
    scroller.scrollTo({ top: el.offsetTop - scroller.clientHeight / 2 + el.offsetHeight / 2, behavior: "smooth" });
  }, [round, rounds.length]);

  return (
    <nav aria-label="Races" className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[18px] font-medium">Races</h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="race-list"
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 min-w-0 items-center gap-2 rounded-[8px] border border-line px-4 text-sm font-medium transition-colors duration-150 hover:border-line-strong xl:hidden"
        >
          {current && <Flag code={current.country_code} className="h-3 w-4 shrink-0" />}
          <span className="truncate">{current ? current.short_name : "Pick a race"}</span>
          <span aria-hidden className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}>▾</span>
        </button>
      </div>
      <div
        ref={box}
        id="race-list"
        className={`relative mt-2 min-h-0 flex-1 ${open ? "max-h-80" : "hidden"} xl:block xl:max-h-none overflow-y-auto overflow-x-hidden overscroll-contain pr-2 [scrollbar-width:thin]`}>
        {/* on wide screens every round fits the column's height: rows share it evenly */}
        <ol
          ref={list}
          style={{ "--n": Math.max(rounds.length, 1) } as CSSProperties}
          className="flex flex-col xl:[--row:calc((100svh-10rem)/var(--n))]"
        >
          {rounds.map((r) => {
            const open = r.round === round;
            const name = r.event_name.replace(/ Grand Prix$/, " GP");
            const label = (
              <span className="flex min-w-0 items-center gap-2.5">
                <Flag code={r.country_code} className="h-3.5 w-5 shrink-0" />
                <span className="truncate">{name}</span>
              </span>
            );
            if (!ready.has(r.round)) {
              return (
                <li key={r.round} className={`${ROW} text-muted opacity-60`} title="Not analysed yet">
                  {label}
                </li>
              );
            }
            return (
              <li key={r.round}>
                <Link
                  to={`/race/${r.round}`}
                  aria-current={open ? "page" : undefined}
                  onPointerEnter={() => void prefetchRace(client, r.round)}
                  className={`${ROW} transition-colors duration-150 ${
                    open ? "bg-surface font-medium text-text" : "text-muted hover:bg-surface/60 hover:text-text"
                  }`}
                >
                  {open && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent" />}
                  {label}
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
