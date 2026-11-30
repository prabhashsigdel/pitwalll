// Season results: a header with how far the season has run, the season's wins split by team
// (the page's one coloured moment), then one row per race; each row opens the full result.
// Chrome stays neutral: sentence-case labels, two weights, mono for figures, hairline panel.

import { ChevronRight } from "lucide-react";
import { useNavigate } from "react-router";
import { useMeta, useResults, useSchedule } from "../api/hooks";
import type { ResultSummary, Team } from "../api/types";
import { Flag } from "../components/Flag";
import { EmptyState, ErrorState } from "../components/states";
import { TableSkeleton, WIDE } from "../components/ui/table";
import { TeamStrip } from "../components/ui/team-strip";
import { compoundInfo } from "../lib/format";
import { shortDate } from "../lib/time";

const TH = "px-3 pb-3 pt-4 text-left text-[13px] font-normal text-muted sm:px-4";
const TD = "px-3 py-3 sm:px-4";
const PANEL = "rounded-xl border border-line bg-surface";
/** The strategy column needs the room of a wide screen. */
const STRATEGY = "hidden lg:table-cell";

/** The winner's tyres as compound chips, "M 12 → H 46", each in its compound colour. */
function Tyres({ stints }: { stints: { compound: string; laps: number }[] }) {
  if (stints.length === 0) return <span className="text-muted">–</span>;
  return (
    <span className="flex items-center gap-1" aria-label={stints.map((s) => `${compoundInfo(s.compound).label} ${s.laps} laps`).join(", then ")}>
      {stints.map((s, i) => {
        const info = compoundInfo(s.compound);
        return (
          <span key={i} aria-hidden className="flex items-center gap-1">
            {i > 0 && <span className="text-[11px] text-muted">→</span>}
            <span className="num inline-flex h-5 items-center rounded-[4px] px-1.5 text-[11px] font-medium" style={{ backgroundColor: info.colour, color: info.text }}>
              {info.letter} {s.laps}
            </span>
          </span>
        );
      })}
    </span>
  );
}

type TeamWins = { team: Team; wins: number };

/** Teams by races won, most first (ties keep calendar order of their first win). */
function winsByTeam(rows: ResultSummary[]): TeamWins[] {
  const tally = rows.reduce<Map<string, TeamWins>>((acc, r) => {
    if (!r.winner) return acc;
    const prev = acc.get(r.winner.team.name);
    return new Map(acc).set(r.winner.team.name, { team: r.winner.team, wins: (prev?.wins ?? 0) + 1 });
  }, new Map());
  return [...tally.values()].sort((a, b) => b.wins - a.wins);
}

function Header({ run, total }: { run?: number; total?: number }) {
  const season = useMeta().data?.season;
  return (
    <header className="mb-8">
      <h1 className="text-[32px] font-medium leading-[1.15] tracking-[-0.01em]">{season ? `${season} results` : "Results"}</h1>
      {run !== undefined && (
        <p className="mt-2 text-[15px] text-muted">
          <span className="num text-text">{run}</span>
          {total ? <> of <span className="num text-text">{total}</span> rounds run</> : " rounds run"}
        </p>
      )}
    </header>
  );
}

/** One stacked bar of every race won so far, each segment a team, then the ranked list. */
function WinsByTeam({ rows }: { rows: ResultSummary[] }) {
  const teams = winsByTeam(rows);
  const total = teams.reduce((n, t) => n + t.wins, 0);
  if (total === 0) return null;
  return (
    <section aria-labelledby="wins-title" className={`${PANEL} mb-6 p-5 sm:p-6`}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="wins-title" className="text-[15px] font-medium">Wins by team</h2>
        <p className="text-[13px] text-muted"><span className="num">{total}</span> races</p>
      </div>
      <div role="img" aria-label={teams.map((t) => `${t.team.name} ${t.wins}`).join(", ")} className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-[4px]">
        {teams.map((t) => (
          <span key={t.team.name} style={{ flexGrow: t.wins, background: t.team.colour }} />
        ))}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
        {teams.map((t) => (
          <li key={t.team.name} className="flex items-center gap-2 text-[14px]">
            <TeamStrip colour={t.team.colour} className="h-3.5" />
            <span className="text-muted">{t.team.name}</span>
            <span className="num text-text">{t.wins}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ResultsTable({ rows }: { rows: ResultSummary[] }) {
  const navigate = useNavigate();
  const open = (round: number) => navigate(`/results/${round}`);
  return (
    <div className={`${PANEL} overflow-x-auto`}>
      <table className="w-full border-collapse text-[14px] sm:min-w-[720px]">
        <thead>
          <tr className="border-b border-line">
            <th className={`${TH} ${WIDE} w-16`}>Round</th>
            <th className={TH}>Grand Prix</th>
            <th className={`${TH} ${WIDE}`}>Date</th>
            <th className={TH}>Winner</th>
            <th className={`${TH} ${WIDE}`}>Team</th>
            <th className={`${TH} ${STRATEGY}`}>Winner's tyres</th>
            <th className={`${TH} ${WIDE} text-right`}>Laps</th>
            <th className={`${TH} ${WIDE} text-right`}>Time</th>
            <th className={`${TH} ${WIDE} text-right`}>Margin</th>
            <th className={`${TH} w-8`}><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.round}
              onClick={() => open(r.round)}
              className="group cursor-pointer border-b border-line transition-colors duration-150 last:border-b-0 hover:bg-raised"
            >
              <td className={`${TD} ${WIDE} num text-muted`}>{r.round}</td>
              <td className={TD}>
                {/* the real link: keyboard and screen reader users get a proper anchor */}
                <a
                  href={`/results/${r.round}`}
                  onClick={(e) => {
                    e.preventDefault();
                    open(r.round);
                  }}
                  className="flex items-center gap-2.5 font-medium"
                >
                  <Flag code={r.country_code} />
                  {r.short_name}
                  {r.held_at && <span className="font-normal text-muted">at {r.held_at}</span>}
                </a>
              </td>
              <td className={`${TD} ${WIDE} num text-muted`}>{shortDate(r.date)}</td>
              <td className={TD}>
                {r.winner && (
                  <span className="flex items-center gap-2.5 font-medium">
                    <TeamStrip colour={r.winner.team.colour} className="h-4" />
                    {r.winner.full_name}
                  </span>
                )}
              </td>
              <td className={`${TD} ${WIDE} text-muted`}>{r.winner?.team.name}</td>
              <td className={`${TD} ${STRATEGY}`}><Tyres stints={r.winner_stints ?? []} /></td>
              <td className={`${TD} ${WIDE} num text-right text-muted`}>{r.laps ?? "–"}</td>
              <td className={`${TD} ${WIDE} num text-right`}>{r.time ?? "–"}</td>
              <td className={`${TD} ${WIDE} num text-right text-muted`}>{r.margin_s != null ? `+${r.margin_s.toFixed(3)}s` : "–"}</td>
              <td className={`${TD} text-right text-muted transition-colors duration-150 group-hover:text-text`}>
                <ChevronRight aria-hidden className="ml-auto size-4" strokeWidth={1.5} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ResultsPage() {
  const q = useResults();
  const total = useSchedule().data?.rounds.length;
  if (q.isPending) return <><Header total={total} /><TableSkeleton /></>;
  if (q.isError) return <><Header total={total} /><ErrorState error={q.error} onRetry={() => q.refetch()} /></>;
  if (q.data.length === 0) return <><Header run={0} total={total} /><EmptyState title="No races run yet" /></>;
  return (
    <>
      <Header run={q.data.length} total={total} />
      <WinsByTeam rows={q.data} />
      <ResultsTable rows={q.data} />
    </>
  );
}
