// One round's official classification: race, plus the sprint on sprint weekends.

import { useState } from "react";
import { Link, useParams } from "react-router";
import { useRaceResult } from "../api/hooks";
import type { ClassifiedRow } from "../api/types";
import { Flag } from "../components/Flag";
import { EmptyState, ErrorState } from "../components/states";
import { CtaLink } from "../components/CtaLink";
import { PageTitle } from "../components/ui/page-title";
import { Segmented } from "../components/ui/segmented";
import { Reveal } from "../motion/Reveal";
import { ScrambleNumber } from "../motion/ScrambleNumber";
import { TeamStrip } from "../components/ui/team-strip";
import { shortDate } from "../lib/time";
import { TD, TH, TableSkeleton, WIDE } from "../components/ui/table";

function Classification({ rows }: { rows: ClassifiedRow[] }) {
  return (
    <div className="overflow-x-auto panel">
      <table className="w-full border-collapse sm:min-w-[760px]">
        <thead>
          <tr className="border-b-2 border-line">
            <th className={TH}>Pos</th>
            <th className={`${TH} ${WIDE}`}>No</th>
            <th className={TH}>Driver</th>
            <th className={`${TH} ${WIDE}`}>Team</th>
            <th className={`${TH} ${WIDE} text-right`}>Grid</th>
            <th className={`${TH} ${WIDE} text-right`}>Laps</th>
            <th className={`${TH} text-right`}>Time / retired</th>
            <th className={`${TH} text-right`}>Pts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const out = !/^\d+$/.test(r.position_text);
            return (
              <tr key={r.code} className="border-b border-line last:border-b-0">
                <td className={`${TD} font-display text-xl font-bold ${r.position === 1 ? "text-accent-text" : out ? "text-muted" : ""}`}>
                  {r.position_text}
                </td>
                <td className={`${TD} ${WIDE} text-muted`}>{r.number}</td>
                <td className={TD}>
                  <span className="flex items-center gap-2.5">
                    <TeamStrip colour={r.team.colour} className="h-5" />
                    <span className="hidden font-bold sm:inline">{r.full_name}</span>
                    <span className="num font-bold sm:text-xs sm:font-medium sm:tracking-[0.06em] sm:text-muted">{r.code}</span>
                  </span>
                </td>
                <td className={`${TD} ${WIDE} font-semibold text-muted`}>{r.team.name}</td>
                <td className={`${TD} ${WIDE} text-right`}>{r.grid ?? "Pit"}</td>
                <td className={`${TD} ${WIDE} text-right`}>{r.laps ?? "–"}</td>
                <td className={`${TD} text-right font-semibold num ${out ? "text-muted" : ""}`}><ScrambleNumber text={r.time} /></td>
                <td className={`${TD} text-right font-bold`}>{r.points ? r.points : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ResultDetailPage() {
  const round = Number(useParams().round);
  const q = useRaceResult(round);
  const [tab, setTab] = useState<"race" | "sprint">("race");

  if (q.isPending) return <TableSkeleton rows={20} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const r = q.data;
  const rows = tab === "sprint" && r.sprint ? r.sprint : r.race;

  return (
    <>
      <Link to="/results" className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-text">
        <span aria-hidden>‹</span> All results
      </Link>
      <PageTitle
        kicker={`Round ${r.round} · ${shortDate(r.date)}`}
        title={r.event_name}
        aside={
          <CtaLink to={`/race/${r.round}`}>Strategy analysis</CtaLink>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-semibold text-muted">
          <Flag code={r.country_code} /> {r.short_name}
        </p>
        {r.sprint && (
          <Segmented label="Session" options={["race", "sprint"] as const} value={tab} onChange={setTab} />
        )}
      </div>
      {rows.length ? <Reveal key={tab}><Classification rows={rows} /></Reveal> : <EmptyState title="No classification for this session" />}
    </>
  );
}
