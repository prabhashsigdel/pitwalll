// /circuits: how often each track gets neutralised. Laid out like the race page: every
// circuit down the left (folded into a picker on narrower screens), the chosen one on the
// right with the season-wide rates for comparison. The next race's circuit opens by
// default; the pick lives in the URL (?c=circuit key).

import { useSearchParams } from "react-router";
import { useCircuitOdds } from "../../api/hooks";
import { EmptyState, ErrorState } from "../../components/states";
import { PageTitle } from "../../components/ui/page-title";
import { CircuitDetail } from "./CircuitDetail";
import { CircuitList } from "./CircuitList";
import { pct } from "./odds";

export function CircuitsPage() {
  const q = useCircuitOdds();
  const [params] = useSearchParams();
  const circuits = q.data?.circuits ?? [];
  const picked =
    circuits.find((c) => String(c.key) === params.get("c")) ?? circuits.find((c) => c.next) ?? circuits[0];
  const o = q.data?.overall;
  const seasons = q.data?.seasons ?? [];

  const title = <PageTitle kicker="Circuits" title="Safety car odds" />;
  if (q.isPending) return <section>{title}<div className="panel h-96 animate-pulse" /></section>;
  if (q.isError) return <section>{title}<ErrorState error={q.error} onRetry={() => q.refetch()} /></section>;
  if (!o || !picked) return <section>{title}<EmptyState title="No safety car history loaded yet" /></section>;

  return (
    <div className="grid gap-8 xl:grid-cols-[18rem_minmax(0,1fr)] xl:gap-10">
      <div className="xl:sticky xl:top-16 xl:h-[calc(100svh-6rem)]">
        <CircuitList circuits={circuits} selected={picked.key} />
      </div>
      <section className="mx-auto flex w-full min-w-0 max-w-[100rem] flex-col gap-8">
        {/* the title, its one-line explanation and the all-circuit rates read as one block */}
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div className="min-w-0 [&>header]:mb-2">
            {title}
            <p className="max-w-2xl text-muted">
              How often each track brings out a safety car, virtual safety car or red flag, from {o.races} races
              between {seasons[0]} and {seasons[seasons.length - 1]}. Across all of them
            </p>
          </div>
          <dl className="grid grid-cols-4 gap-4 sm:gap-8">
            {([["Any", o.pct_any], ["Safety car", o.pct_sc], ["VSC", o.pct_vsc], ["Red flag", o.pct_red]] as const).map(([k, v]) => (
              <div key={k}>
                <dt className="label">{k}</dt>
                <dd className="num text-stat font-medium">{pct(v)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <CircuitDetail key={picked.key} c={picked} />
      </section>
    </div>
  );
}
