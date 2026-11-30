// Race predictions: pick a round, then a stage (pre-practice, post-practice, post-quali). Each stage shows the whole grid, the race factors (safety car, VSC, red
// flag, rain, retirements) and the outliers to watch; raced rounds are scored against the
// result. The round lives in the URL, the stage in ?stage=.

import { useParams, useSearchParams } from "react-router";
import { usePrediction, usePredictions } from "../../api/hooks";
import type { ForecastStage, PredictionDetail, PredictionRound, StageForecast } from "../../api/types";
import { plural } from "../../lib/format";
import { Flag } from "../../components/Flag";
import { EmptyState, ErrorState } from "../../components/states";
import { Badge } from "../../components/ui/badge";
import { PageTitle } from "../../components/ui/page-title";
import { SectionHeader } from "../../components/ui/section-header";
import { TableSkeleton } from "../../components/ui/table";
import { Reveal } from "../../motion/Reveal";
import { shortDate } from "../../lib/time";
import { ForecastTable } from "./ForecastTable";
import { Outliers, RaceFactors } from "./RiskPanel";
import { RoundStrip } from "./RoundStrip";
import { SeasonRecord } from "./SeasonRecord";
import { StagePicker } from "./StagePicker";
import { STAGE_BLURB, pct } from "./format";

function Stat({ label, value, note, hot = false }: { label: string; value: string; note?: string; hot?: boolean }) {
  return (
    <div className="panel px-4 py-3">
      <p className="label">{label}</p>
      <p className={`num mt-2 text-[28px] font-medium leading-none ${hot ? "text-accent-text" : ""}`}>{value}</p>
      {note && <p className="mt-2 text-[13px] text-muted">{note}</p>}
    </div>
  );
}

function Headline({ s }: { s: StageForecast }) {
  const fav = [...s.drivers].sort((a, b) => b.win - a.win)[0];
  const pole = [...s.drivers].sort((a, b) => (b.pole ?? 0) - (a.pole ?? 0))[0];
  const known = s.drivers.some((d) => d.grid_known);
  const winner = s.drivers.find((d) => d.actual_pos === 1);
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat label="Win favourite" value={fav.code} note={`${pct(fav.win)} win · ${pct(fav.podium)} podium`} />
      {known ? (
        <Stat label="Pole" value={s.drivers.find((d) => d.grid === 1)?.code ?? "–"} note="Starting grid known" />
      ) : (
        <Stat label="Pole favourite" value={pole.code} note={`${pct(pole.pole)} pole`} />
      )}
      <Stat label="Safety car" value={pct(s.p_sc)} hot={s.p_sc >= 0.6} note={`VSC ${pct(s.p_vsc)} · red flag ${pct(s.p_red)}`} />
      <Stat label="Retirements" value={s.exp_dnfs.toFixed(1)} note="expected cars out" />
      {winner && s.score ? (
        <Stat label="Winner" value={winner.code} hot={!s.score.favourite_won}
          note={s.score.favourite_won ? "Favourite won" : `Forecast gave them ${pct(s.score.winner_chance)}`} />
      ) : (
        <Stat label="Upset" value={pct(s.p_upset)} note="winner starts outside the top three" />
      )}
    </div>
  );
}

function Provenance({ s }: { s: StageForecast }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted">
      <span>
        {s.sims.toLocaleString()} simulated races · {s.race_laps} laps
        {s.sessions.length > 0 && ` · from ${s.sessions.join(", ")}`}
      </span>
      {Object.entries(s.penalties).map(([d, v]) => <Badge key={d} kind="accent">{d} {v}</Badge>)}
    </div>
  );
}

function Score({ s }: { s: StageForecast }) {
  if (!s.score) return null;
  const sc = s.score;
  return (
    <p className={`mb-6 rounded-[8px] border px-4 py-3 text-sm ${sc.favourite_won ? "border-good/40 bg-good/5" : "border-bad/40 bg-bad/5"}`}>
      <span className="font-medium">{sc.favourite_won ? `Called it: ${sc.winner} won.` : `Missed: ${sc.winner} won, the favourite was ${sc.favourite}.`}</span>{" "}
      <span className="text-muted">
        {sc.podium_hits} of the predicted top three made the podium
        {sc.mae !== null && ` · finishing positions off by ${sc.mae.toFixed(1)} places on average`}.
      </span>
    </p>
  );
}

function RoundView({ p, stage, setStage }: { p: PredictionDetail; stage: ForecastStage; setStage: (s: ForecastStage) => void }) {
  const s = p.stages.find((x) => x.stage === stage) ?? p.stages[p.stages.length - 1];
  return (
    <>
      <div className="mb-4">
        <p className="flex items-center gap-2 text-[14px] text-muted">
          <Flag code={p.country_code} /> Round {p.round} · {p.circuit} · {shortDate(p.date)}
        </p>
        <h2 className="mt-1 text-[24px] font-medium leading-[1.2]">{p.event_name}</h2>
      </div>
      <StagePicker p={p} stage={s.stage} onPick={setStage} />
      <p className="mb-2 max-w-3xl text-sm">{STAGE_BLURB[s.stage]}</p>
      <Provenance s={s} />
      <Score s={s} />
      <Reveal key={`${p.round}-${s.stage}`}>
        <Headline s={s} />
        {/* items-start: the table wraps its own rows instead of stretching to the sidebar */}
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <ForecastTable drivers={s.drivers} penalties={s.penalties} />
          <div className="flex flex-col gap-4">
            <RaceFactors s={s} circuit={p.circuit} />
            <Outliers s={s} />
          </div>
        </div>
      </Reveal>
    </>
  );
}

/** Why the record counts the rounds it does: forecasts need season form, so the first rounds
 *  have none, and a raced round is only scored once its result is in. */
function coverage(rounds: PredictionRound[], scored: number): string {
  const first = Math.min(...rounds.map((r) => r.round));
  const waiting = rounds.filter((r) => r.status === "past" && !r.score).map((r) => r.round);
  const start = first > 1 ? ` Forecasts start at round ${first}: the first ${plural(first - 1, "round")} had no season form to work from.` : "";
  const wait = waiting.length ? ` Round${waiting.length > 1 ? "s" : ""} ${waiting.join(", ")} will be scored once the result is in.` : "";
  return `${scored} rounds scored.${start}${wait}`;
}

export function PredictionsPage() {
  const idx = usePredictions();
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const rounds = idx.data?.rounds.filter((r) => r.stages.length) ?? [];
  const current = rounds.find((r) => r.status !== "past") ?? rounds[rounds.length - 1];
  const round = Number(params.round) || current?.round || 0;
  const detail = usePrediction(round);
  const stageParam = search.get("stage") as ForecastStage | null;
  const latest = detail.data?.stages[detail.data.stages.length - 1]?.stage ?? "pre";
  const stage = stageParam && detail.data?.stages.some((x) => x.stage === stageParam) ? stageParam : latest;

  const title = <PageTitle kicker={`Predictions · ${idx.data?.season ?? ""}`} title="Race predictions" />;
  if (idx.isPending) return <>{title}<TableSkeleton rows={20} /></>;
  if (idx.isError) return <>{title}<ErrorState error={idx.error} onRetry={() => idx.refetch()} /></>;
  if (!rounds.length) {
    return <>{title}<EmptyState title="No forecasts yet">Run python src/forecast.py --round N --stage pre</EmptyState></>;
  }
  return (
    <>
      {title}
      <RoundStrip rounds={rounds} selected={round} />
      {detail.isPending ? (
        <TableSkeleton rows={20} />
      ) : detail.isError ? (
        <ErrorState error={detail.error} onRetry={() => detail.refetch()} />
      ) : (
        <RoundView p={detail.data} stage={stage}
          setStage={(st) => setSearch(st === latest ? {} : { stage: st }, { replace: true })} />
      )}
      {idx.data.record.length > 0 && (
        <section className="mt-14">
          <SectionHeader label="Season record" title="How the forecasts did" />
          <p className="mb-4 max-w-3xl text-sm text-muted">
            {coverage(idx.data.rounds, idx.data.record[0]?.races ?? 0)} Every scored round is checked against the result. Backtests were re-made after the race with only what was
            known before that stage (earlier races' form, retirement rates and safety car odds); forecasts marked
            "made in advance" were made before the session.
          </p>
          <SeasonRecord record={idx.data.record} />
        </section>
      )}
    </>
  );
}
