// How the forecasts have done this season, per stage, against the real results.

import type { StageRecord } from "../../api/types";
import { TD, TH, WIDE } from "../../components/ui/table";
import { STAGE_LABEL, pct } from "./format";

export function SeasonRecord({ record }: { record: StageRecord[] }) {
  return (
    <div className="overflow-x-auto panel">
      <table className="w-full border-collapse sm:min-w-[640px]">
        <thead>
          <tr className="border-b border-line">
            <th className={TH}>Stage</th>
            <th className={`${TH} text-right`}>Favourite won</th>
            <th className={`${TH} text-right`}>Winner's chance</th>
            <th className={`${TH} ${WIDE} text-right`}>Podium hits</th>
            <th className={`${TH} ${WIDE} text-right`}>Finish error</th>
          </tr>
        </thead>
        <tbody>
          {record.map((r) => (
            <tr key={r.stage} className="border-b border-line last:border-b-0">
              <td className={`${TD} font-medium`}>{STAGE_LABEL[r.stage]}</td>
              <td className={`${TD} text-right`}>
                <span className="num text-[18px] font-medium">{r.favourite_won}</span>
                <span className="text-muted"> / {r.races}</span>
              </td>
              <td className={`${TD} num text-right`} title="Average win chance the forecast gave the driver who won">{pct(r.winner_chance)}</td>
              <td className={`${TD} ${WIDE} num text-right`} title="Actual podium finishers among the forecast's top three, average">
                {r.podium_hits.toFixed(1)} / 3
              </td>
              <td className={`${TD} ${WIDE} num text-right`} title="Average places between expected and actual finish">
                {r.mae === null ? "–" : `${r.mae.toFixed(1)} places`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
