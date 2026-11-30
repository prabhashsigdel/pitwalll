// The weekend as three steps: pre-practice, post-practice, post-quali. A made stage shows
// whether it was made in advance and who it backed; a stage still to come shows the
// session it waits for.

import type { ForecastStage, PredictionDetail } from "../../api/types";
import { STAGE_LABEL, localStamp, pct } from "./format";

const ORDER: ForecastStage[] = ["pre", "practice", "quali"];
const SESSION_SHORT: Record<string, string> = { "Practice 1": "FP1", "Practice 3": "FP3", Qualifying: "qualifying" };

export function StagePicker({ p, stage, onPick }: { p: PredictionDetail; stage: ForecastStage; onPick: (s: ForecastStage) => void }) {
  return (
    <div role="tablist" aria-label="Forecast stage" className="relative mb-6 grid gap-3 sm:grid-cols-3">
      {/* the weekend's timeline behind the cards */}
      <span aria-hidden className="absolute inset-x-6 top-1/2 hidden h-px bg-line-strong sm:block" />
      {ORDER.map((key, i) => {
        const made = p.stages.find((x) => x.stage === key);
        const pending = p.pending.find((x) => x.stage === key);
        const head = (
          <span className="flex items-center gap-2">
            <span className={`num flex size-5 items-center justify-center rounded-full text-[11px] font-medium ${
              made ? "bg-text text-bg" : "border border-line-strong text-muted"}`}>{i + 1}</span>
            <span className="text-sm font-medium">{STAGE_LABEL[key]}</span>
          </span>
        );
        if (!made) {
          return (
            <div key={key} role="tab" aria-selected={false} aria-disabled
              className="relative flex min-h-[5.5rem] flex-col justify-between gap-2 rounded-[10px] border border-dashed border-line-strong bg-bg px-4 py-3 text-muted">
              {head}
              <span className="text-xs">
                {pending ? (
                  <>Unlocks after {SESSION_SHORT[pending.after] ?? pending.after}<br />
                    <span className="num text-text">{localStamp(pending.utc)}</span></>
                ) : "Not made for this round"}
              </span>
            </div>
          );
        }
        const fav = [...made.drivers].sort((a, b) => b.win - a.win)[0];
        const on = key === stage;
        return (
          <button key={key} type="button" role="tab" aria-selected={on} onClick={() => onPick(key)}
            className={`pressable relative flex min-h-[5.5rem] flex-col justify-between gap-2 overflow-hidden rounded-[10px] border px-4 py-3 text-left transition-colors duration-150 ${
              on ? "border-line-strong bg-raised" : "border-line bg-surface hover:border-line-strong"}`}>
            {on && <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-accent" />}
            <span className="flex items-start justify-between gap-2">
              {head}
              <span className="text-right">
                <span className="num block font-medium">{fav.code}</span>
                <span className="num block text-xs text-muted">{pct(fav.win)} win</span>
              </span>
            </span>
            <span className={`text-xs ${made.backtest ? "text-warn" : "text-good"}`}>{made.backtest ? "Backtest" : "Made in advance"}</span>
          </button>
        );
      })}
    </div>
  );
}
