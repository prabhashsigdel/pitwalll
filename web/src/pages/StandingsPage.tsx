// Drivers' and constructors' championship (race + sprint points). The tab lives in the URL.
// Both tabs are the same table: position, who, wins, podiums, gap to the leader, and points as a
// bar against the leader. The constructors' bar is split into each driver's share.

import { useSearchParams } from "react-router";
import { useStandings } from "../api/hooks";
import type { DriverStanding, TeamStanding } from "../api/types";
import { ErrorState } from "../components/states";
import { PageTitle } from "../components/ui/page-title";
import { Segmented } from "../components/ui/segmented";
import { TeamStrip } from "../components/ui/team-strip";
import { TD, TH, TableSkeleton, WIDE } from "../components/ui/table";
import { Reveal } from "../motion/Reveal";

type Tab = "drivers" | "constructors";

const BAR = "hidden h-2 w-40 overflow-hidden rounded-[2px] bg-inner sm:flex";

function Points({ points }: { points: number }) {
  return <span className="num w-12 text-right text-[15px] font-medium">{points}</span>;
}

/** Points behind the leader: "–" for the leader, "−98" for the rest. */
function Gap({ points, leader }: { points: number; leader: number }) {
  return <td className={`${TD} ${WIDE} num text-right text-muted`}>{points === leader ? "–" : `−${leader - points}`}</td>;
}

function Pos({ p }: { p: number }) {
  return <td className={`${TD} num w-10 text-muted sm:w-14`}>{p}</td>;
}

function Head({ who }: { who: string }) {
  return (
    <thead>
      <tr className="border-b border-line">
        <th className={TH}>Pos</th>
        <th className={TH}>{who}</th>
        <th className={`${TH} ${WIDE}`}>{who === "Driver" ? "Team" : "Drivers"}</th>
        <th className={`${TH} ${WIDE} text-right`}>Wins</th>
        <th className={`${TH} ${WIDE} text-right`}>Podiums</th>
        <th className={`${TH} ${WIDE} text-right`}>Gap</th>
        <th className={`${TH} text-right`}>Pts</th>
      </tr>
    </thead>
  );
}

function Drivers({ rows }: { rows: DriverStanding[] }) {
  const leader = rows[0]?.points ?? 0;
  return (
    <table className="w-full border-collapse text-[14px] sm:min-w-[720px]">
      <Head who="Driver" />
      <tbody>
        {rows.map((r) => (
          <tr key={r.code} className="border-b border-line transition-colors duration-150 last:border-b-0 hover:bg-raised">
            <Pos p={r.position} />
            <td className={TD}>
              <span className="flex items-center gap-2.5">
                <TeamStrip colour={r.team.colour} className="h-5 shrink-0" />
                <span className="min-w-0">
                  <span className="flex items-baseline gap-2.5">
                    <span className="font-medium">{r.full_name}</span>
                    <span className="num hidden text-[12px] text-muted sm:inline">{r.code}</span>
                  </span>
                  <span className="block text-[13px] text-muted sm:hidden">{r.team.name}</span>
                </span>
              </span>
            </td>
            <td className={`${TD} ${WIDE} text-muted`}>{r.team.name}</td>
            <td className={`${TD} ${WIDE} num text-right`}>{r.wins || "–"}</td>
            <td className={`${TD} ${WIDE} num text-right`}>{r.podiums || "–"}</td>
            <Gap points={r.points} leader={leader} />
            <td className={TD}>
              <span className="flex items-center justify-end gap-3">
                <span aria-hidden className={BAR}>
                  <span className="block h-full" style={{ width: `${(r.points / (leader || 1)) * 100}%`, background: r.team.colour }} />
                </span>
                <Points points={r.points} />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type TeamRow = TeamStanding & { drivers: DriverStanding[]; podiums: number };

/** Each constructor with its current drivers (most points first) and their podiums summed.
 *  The API's placeholder "None" team is dropped and the positions renumbered, so there's no gap. */
function withDrivers(teams: TeamStanding[], drivers: DriverStanding[]): TeamRow[] {
  return teams
    .filter((t) => t.team.name !== "None")
    .map((t, i) => {
      const mine = drivers.filter((d) => d.team.name === t.team.name).sort((a, b) => b.points - a.points);
      return { ...t, position: i + 1, drivers: mine, podiums: mine.reduce((n, d) => n + d.podiums, 0) };
    });
}

/** The team's bar against the leader, split into each driver's points (the first full colour,
 *  the next a step lighter). Points scored by drivers no longer in the team stay in the bar as
 *  an unlabelled remainder, so the bar always matches the team total. */
function TeamBar({ r, leader }: { r: TeamRow; leader: number }) {
  const scale = Math.max(r.points, r.drivers.reduce((n, d) => n + d.points, 0)) || 1;
  const width = (r.points / (leader || 1)) * 100;
  return (
    <span aria-hidden className={BAR}>
      <span className="flex h-full gap-px" style={{ width: `${width}%` }}>
        {r.drivers.map((d, i) => (
          <span
            key={d.code}
            title={`${d.code} ${d.points} pts`}
            style={{ flexGrow: d.points / scale, flexBasis: 0, background: r.team.colour, opacity: i === 0 ? 1 : 0.55 }}
          />
        ))}
        <span style={{ flexGrow: Math.max(r.points - r.drivers.reduce((n, d) => n + d.points, 0), 0) / scale, flexBasis: 0, background: r.team.colour, opacity: 0.3 }} />
      </span>
    </span>
  );
}

function Constructors({ teams, drivers }: { teams: TeamStanding[]; drivers: DriverStanding[] }) {
  const rows = withDrivers(teams, drivers);
  const leader = rows[0]?.points ?? 0;
  return (
    <table className="w-full border-collapse text-[14px] sm:min-w-[720px]">
      <Head who="Team" />
      <tbody>
        {rows.map((r) => (
          <tr key={r.team.name} className="border-b border-line transition-colors duration-150 last:border-b-0 hover:bg-raised">
            <Pos p={r.position} />
            <td className={TD}>
              <span className="flex items-center gap-2.5">
                <TeamStrip colour={r.team.colour} className="h-5 shrink-0" />
                <span className="font-medium">{r.team.name}</span>
              </span>
            </td>
            <td className={`${TD} ${WIDE}`}>
              <span className="num text-[13px] text-muted">
                {r.drivers.map((d) => `${d.code} ${d.points}`).join(" · ") || "–"}
              </span>
            </td>
            <td className={`${TD} ${WIDE} num text-right`}>{r.wins || "–"}</td>
            <td className={`${TD} ${WIDE} num text-right`}>{r.podiums || "–"}</td>
            <Gap points={r.points} leader={leader} />
            <td className={TD}>
              <span className="flex items-center justify-end gap-3">
                <TeamBar r={r} leader={leader} />
                <Points points={r.points} />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function StandingsPage() {
  const q = useStandings();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "constructors" ? "constructors" : "drivers";

  const tabs = (
    <Segmented
      label="Championship"
      options={["drivers", "constructors"] as const}
      value={tab}
      onChange={(k) => setParams(k === "drivers" ? {} : { tab: k }, { replace: true })}
    />
  );
  const season = q.data?.season ?? "";
  const title = <PageTitle title={`${season} ${tab === "drivers" ? "drivers'" : "constructors'"} standings`} aside={tabs} />;

  if (q.isPending) return <>{title}<TableSkeleton rows={20} /></>;
  if (q.isError) return <>{title}<ErrorState error={q.error} onRetry={() => q.refetch()} /></>;
  return (
    <>
      {title}
      {q.data.after_event && (
        <p className="-mt-4 mb-6 text-[14px] text-muted">
          After round <span className="num text-text">{q.data.after_round}</span>, {q.data.after_event}, race and sprint points
        </p>
      )}
      <Reveal key={tab}>
        <div className="panel overflow-x-auto">
          {tab === "drivers" ? <Drivers rows={q.data.drivers} /> : <Constructors teams={q.data.constructors} drivers={q.data.drivers} />}
        </div>
      </Reveal>
    </>
  );
}
