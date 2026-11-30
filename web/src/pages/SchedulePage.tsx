// Season calendar: how far through the season we are, the previous / current / upcoming
// race cards (each over its own circuit's outline), then every round with its track.

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { useCircuits, useSchedule } from "../api/hooks";
import type { ScheduleRound } from "../api/types";
import { Flag } from "../components/Flag";
import { ErrorState } from "../components/states";
import { PageTitle } from "../components/ui/page-title";
import { Skeleton } from "../components/ui/skeleton";
import { TeamStrip } from "../components/ui/team-strip";
import { TrackOutline } from "../components/TrackOutline";
import { Reveal } from "../motion/Reveal";
import { dateRange, LOCAL_TZ, localSession } from "../lib/time";

const SHORT: Record<string, string> = {
  "Practice 1": "FP1", "Practice 2": "FP2", "Practice 3": "FP3", Qualifying: "Quali",
  "Sprint Qualifying": "Sprint quali", "Sprint Shootout": "Shootout", Sprint: "Sprint", Race: "Race",
};

/** Where a round links to: its result once run, otherwise nothing yet. */
function linkFor(r: ScheduleRound): string | null {
  return r.status === "past" ? `/results/${r.round}` : null;
}

/** Big race card: round, flag and name, dates over the circuit's outline, which draws itself
 *  in and straightens and brightens on hover. The next race gets the one red accent. */
function EventCard({ r, big = false }: { r: ScheduleRound; big?: boolean }) {
  const href = linkFor(r);
  const body = (
    <div
      className="group relative flex h-full min-h-56 flex-col justify-between overflow-hidden rounded-xl border border-line bg-surface p-5 transition-colors duration-150 hover:border-line-strong hover:bg-raised"
    >
      {/* the next race: a flush 2px bar across the top (the card clips it, so no corner hooks) */}
      {r.status === "current" && <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-accent" />}
      {/* backdrop: the circuit, large on the right, faint on every card so it never fights the text */}
      <TrackOutline
        round={r.round}
        strokeWidth={1 / 28}
        className="track-draw pointer-events-none absolute -right-6 top-1/2 h-[118%] w-[62%] -translate-y-1/2 rotate-[-8deg] text-text opacity-[0.13] transition-[opacity,rotate] duration-500 ease-[var(--ease-out)] group-hover:rotate-0 group-hover:opacity-25"
      />

      <div className="relative">
        <p className="label flex items-center">
          Round <span className="num ml-1">{r.round}</span>
          {r.sprint && <SprintTag />}
        </p>
        <h3 className="mt-2 flex items-center gap-2.5 text-[24px] font-medium leading-[1.2] tracking-[-0.01em]">
          <Flag code={r.country_code} className="h-5 w-7" />
          {r.short_name}
        </h3>
        <p className="num mt-2 text-[14px]">{dateRange(r.start_date, r.end_date)}</p>
        <p className="mt-0.5 text-[14px] text-muted">{r.event_name}{r.held_at && ` · held at ${r.held_at}`}</p>
      </div>

      <div className="relative mt-4">
        {r.winner ? (
          <p className="text-sm">
            <span className="label block">Winner</span>
            <span className="mt-0.5 flex items-center gap-2 font-medium">
              <TeamStrip colour={r.winner.team.colour} className="h-4" />
              {r.winner.full_name}
            </span>
          </p>
        ) : r.status === "past" ? (
          <p className="text-sm text-muted">Results pending</p>
        ) : big ? (
          <>
          <p className="label mb-1">Your time, {LOCAL_TZ}</p>
          <ul className="grid grid-cols-2 gap-x-6 text-sm">
            {r.sessions.map((s) => (
              <li key={s.name} className="flex justify-between gap-2 border-b border-line py-1">
                <span className="text-muted">{SHORT[s.name] ?? s.name}</span>
                <span className="num">{localSession(s.utc)}</span>
              </li>
            ))}
          </ul>
          </>
        ) : (
          <p className="text-sm text-muted">{r.location}</p>
        )}
      </div>
    </div>
  );
  return href ? (
    <Link to={href} className="pressable block h-full rounded-xl" aria-label={`${r.event_name} results`}>
      {body}
    </Link>
  ) : (
    body
  );
}

const LABEL: Record<ScheduleRound["status"], string> = { past: "Previous", current: "Next race", upcoming: "Upcoming" };

/** Sprint weekends: a small bordered tag, quiet but findable at a glance. */
function SprintTag() {
  return <span className="ml-2 inline-flex h-5 items-center rounded-[4px] border border-line-strong px-1.5 text-[11px] text-text">Sprint</span>;
}

/** Swipeable strip of every round, opened with the previous round at the left edge. */
function Highlights({ rounds }: { rounds: ScheduleRound[] }) {
  const strip = useRef<HTMLOListElement>(null);
  const ci = rounds.findIndex((r) => r.status === "current");
  const start = ci > 0 ? ci - 1 : ci < 0 ? Math.max(rounds.length - 4, 0) : 0;

  useEffect(() => {
    const el = strip.current;
    const card = el?.children[start] as HTMLElement | undefined;
    if (el && card) el.scrollLeft = card.offsetLeft - el.offsetLeft - parseFloat(getComputedStyle(el).paddingLeft);
  }, [start]);

  const step = (dir: 1 | -1) => {
    const el = strip.current;
    const card = el?.firstElementChild as HTMLElement | null;
    if (el && card) el.scrollBy({ left: dir * (card.offsetWidth + 24), behavior: "smooth" });
  };

  return (
    <div className="relative">
      <div className="mb-2 flex justify-end gap-2">
        {([-1, 1] as const).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => step(d)}
            aria-label={d < 0 ? "Earlier rounds" : "Later rounds"}
            className="pressable grid size-9 place-items-center rounded-[8px] border border-line bg-surface text-muted transition-colors duration-150 hover:bg-raised hover:text-text"
          >
            {d < 0 ? <ChevronLeft aria-hidden className="size-4" strokeWidth={1.5} /> : <ChevronRight aria-hidden className="size-4" strokeWidth={1.5} />}
          </button>
        ))}
      </div>
      <ol
        ref={strip}
        aria-label="Rounds"
        className="stagger -mx-3 flex snap-x snap-mandatory scroll-px-3 gap-4 overflow-x-auto px-3 py-2 [scrollbar-width:none]"
      >
        {rounds.map((r) => (
          <li
            key={r.round}
            className="flex shrink-0 basis-[85%] snap-start flex-col sm:basis-[calc((100%-1rem)/2)] lg:basis-[calc((100%-3rem)/4)]"
          >
            <h2 className={`mb-2 text-[13px] ${r.status === "current" ? "text-accent-text" : "text-muted"}`}>
              {LABEL[r.status]}
            </h2>
            <div className="flex-1"><EventCard r={r} big={r.status === "current"} /></div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** How far through the season: one segment per round, run ones filled, the next one red. */
function SeasonProgress({ rounds }: { rounds: ScheduleRound[] }) {
  const done = rounds.filter((r) => r.status === "past").length;
  return (
    <div className="w-full max-w-md">
      <p className="flex items-baseline justify-between gap-4">
        <span className="label">Season</span>
        <span className="num text-[20px] font-medium">
          {done}
          <span className="text-muted"> / {rounds.length}</span>
        </span>
      </p>
      <ol aria-label={`${done} of ${rounds.length} rounds run`} className="mt-2 flex gap-1">
        {rounds.map((r) => (
          <li
            key={r.round}
            title={`R${r.round} ${r.short_name}`}
            className={`h-1.5 flex-1 rounded-[2px] ${
              r.status === "past" ? "bg-muted" : r.status === "current" ? "bg-accent" : "bg-raised"
            }`}
          />
        ))}
      </ol>
    </div>
  );
}

function SeasonRow({ r, lengthKm }: { r: ScheduleRound; lengthKm?: number }) {
  const href = linkFor(r);
  const inner = (
    <>
      <span className="num w-6 shrink-0 text-right text-[13px] text-muted sm:w-8">{r.round}</span>
      <TrackOutline round={r.round} strokeWidth={1 / 14} className="hidden h-9 w-14 shrink-0 text-text/60 sm:block" />
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <Flag code={r.country_code} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{r.event_name}</span>
          <span className="flex items-center truncate text-[13px] text-muted">{r.held_at ? `Held at ${r.held_at}` : r.location}{r.sprint && <SprintTag />}</span>
        </span>
      </span>
      <span className="num hidden w-20 shrink-0 text-right text-[13px] text-muted lg:block">{lengthKm ? `${lengthKm.toFixed(3)} km` : "–"}</span>
      <span className="num hidden w-32 shrink-0 text-[13px] text-muted sm:block">{dateRange(r.start_date, r.end_date)}</span>
      {/* fixed width, left-aligned: every team stripe sits on one vertical line */}
      <span className="flex w-28 shrink-0 items-center gap-2.5 text-sm sm:w-44">
        {r.winner ? (
          <>
            <TeamStrip colour={r.winner.team.colour} className="h-4" />
            <span className="truncate">{r.winner.full_name}</span>
          </>
        ) : r.status === "current" ? (
          <span className="font-medium text-accent-text">Next race</span>
        ) : r.status === "past" ? (
          <span className="text-muted">Results pending</span>
        ) : (
          <span className="text-muted">Upcoming</span>
        )}
      </span>
      <ChevronRight aria-hidden strokeWidth={1.5} className={`size-4 shrink-0 text-muted transition-colors duration-150 group-hover:text-text ${href ? "" : "invisible"}`} />
    </>
  );
  // the next race keeps a straight 2px red edge; no tinted wash, no dimming of later rounds
  const cls = `group flex min-h-16 items-center gap-3 border-b border-line px-3 last:border-b-0 sm:gap-4 sm:px-4 ${
    r.status === "current" ? "shadow-[inset_2px_0_0_var(--color-accent)]" : ""
  }`;
  return (
    <li>
      {href ? (
        <Link to={href} className={`${cls} transition-colors duration-150 hover:bg-raised`}>{inner}</Link>
      ) : (
        <div className={cls}>{inner}</div>
      )}
    </li>
  );
}

export function SchedulePage() {
  const q = useSchedule();
  const circuits = useCircuits();
  if (q.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading schedule">
        <Skeleton className="h-12 w-96 max-w-full" />
        <div className="mt-8 grid gap-6 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-60" />)}
        </div>
      </div>
    );
  }
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { season, rounds } = q.data;
  const lengths = new Map((circuits.data?.circuits ?? []).map((c) => [c.round, c.length_km]));
  return (
    <Reveal className="flex flex-col gap-12">
      <div>
        <PageTitle kicker="Calendar" title={`${season} race`} accent="calendar" aside={<SeasonProgress rounds={rounds} />} />
        <Highlights rounds={rounds} />
      </div>
      <section aria-labelledby="season-title">
        <h2 id="season-title" className="mb-4 text-[20px] font-medium">All {rounds.length} rounds</h2>
        <ol className="stagger overflow-hidden panel">
          {rounds.map((r) => (
            <SeasonRow key={r.round} r={r} lengthKm={lengths.get(r.round)} />
          ))}
        </ol>
      </section>
    </Reveal>
  );
}
