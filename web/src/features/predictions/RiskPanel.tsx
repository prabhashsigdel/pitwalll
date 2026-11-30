// What could upset the forecast: neutralisation odds, retirements, weather, the drivers to
// watch, and what has broken the pattern at this circuit before.

import type { StageForecast, Wildcard } from "../../api/types";
import { pct } from "./format";

const KIND_LABEL: Record<Wildcard["kind"], string> = {
  favourite: "Favourite at risk",
  longshot: "Long shots",
  recovery: "Recovery drives",
  specialist: "Goes well here",
  struggles: "Struggles here",
  reliability: "Reliability risk",
};
const KIND_ORDER: Wildcard["kind"][] = ["favourite", "longshot", "recovery", "specialist", "struggles", "reliability"];

function Factor({ label, value, note, hot = false }: { label: string; value: string; note: string; hot?: boolean }) {
  return (
    <div className="border-b border-line py-3 last:border-b-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="label">{label}</span>
        <span className={`num text-[20px] font-medium ${hot ? "text-accent-text" : ""}`}>{value}</span>
      </div>
      <p className="mt-0.5 text-xs text-muted">{note}</p>
    </div>
  );
}

/** The odds behind the headline cards: safety car, retirements and upset sit in the cards
 *  above, so only the extra detail is here. */
export function RaceFactors({ s, circuit }: { s: StageForecast; circuit: string }) {
  const visits = s.history_visits ? `${s.history_visits} recent visit${s.history_visits > 1 ? "s" : ""} to ${circuit}` : `no recent races at ${circuit}`;
  return (
    <div className="panel px-5 pb-2 pt-5">
      <p className="label">Race factors</p>
      <p className="mt-1 text-[13px] text-muted">
        Neutralisation odds from {visits}, pulled towards the all-circuit rate{s.rain_race ? "; wet races raise them" : ""}.
      </p>
      <Factor label="Virtual safety car" value={pct(s.p_vsc)} hot={s.p_vsc >= 0.6} note="At least one VSC period." />
      <Factor label="Red flag" value={pct(s.p_red)} hot={s.p_red >= 0.3} note="Race stopped at least once." />
      <Factor label="Lap-1 safety car" value={pct(s.p_lap1_sc)} note="Safety car out on the opening lap." />
      <Factor label="Rain" value={pct(s.rain_race)} hot={s.rain_race >= 0.3}
        note={s.rain_race ? "Chance the race is wet: pace counts for far less, more retirements." : "Forecast dry."} />
    </div>
  );
}

/** Reliability risks, one line per team: teammates share the team's retirement rate. */
function TeamRisks({ s, codes }: { s: StageForecast; codes: string[] }) {
  const byTeam = new Map<string, { colour: string; dnf: number; codes: string[] }>();
  for (const code of codes) {
    const d = s.drivers.find((x) => x.code === code);
    if (!d) continue;
    const t = byTeam.get(d.team.name) ?? { colour: d.team.colour, dnf: d.dnf, codes: [] };
    byTeam.set(d.team.name, { ...t, codes: [...t.codes, code] });
  }
  return (
    <ul className="mt-1.5 flex flex-col gap-1.5">
      {[...byTeam.entries()].map(([team, t]) => (
        <li key={team} className="flex items-center gap-2.5 text-sm" title="Each team's rate is shrunk towards the field average, so a few early failures don't dominate">
          <span aria-hidden className="h-3.5 w-1 rounded-sm" style={{ background: t.colour }} />
          <span>{team} · <span className="num">{t.codes.join(", ")}</span></span>
          <span className="num ml-auto text-muted">{pct(t.dnf)} retired</span>
        </li>
      ))}
    </ul>
  );
}

export function Outliers({ s }: { s: StageForecast }) {
  const groups = KIND_ORDER.map((k) => [k, s.wildcards.filter((w) => w.kind === k)] as const).filter(([, ws]) => ws.length);
  const colour = Object.fromEntries(s.drivers.map((d) => [d.code, d.team.colour]));
  return (
    <div className="flex flex-col gap-4">
      <div className="panel p-5">
        <p className="label">Drivers to watch</p>
        {groups.map(([k, ws]) => (
          <div key={k} className="mt-4">
            <p className="text-sm font-medium">{KIND_LABEL[k]}</p>
            {k === "reliability" ? <TeamRisks s={s} codes={ws.map((w) => w.code)} /> : (
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {ws.map((w) => (
                <li key={w.code + w.kind} className="flex gap-2.5 text-sm">
                  <span className="num flex w-12 shrink-0 items-center gap-1.5 font-medium">
                    <span aria-hidden className="h-3.5 w-1 rounded-sm" style={{ background: colour[w.code] }} />
                    {w.code}
                  </span>
                  <span className="text-muted">{w.text}</span>
                </li>
              ))}
            </ul>
            )}
          </div>
        ))}
      </div>
      <div className="panel p-5">
        <p className="label">History here</p>
        {s.circuit_notes.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No recent races at this circuit to learn from.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1.5">
            {s.circuit_notes.map((n) => (
              <li key={n.season + n.text} className={`flex gap-3 text-sm ${n.calm ? "text-muted" : ""}`}>
                <span className="num w-10 shrink-0 font-medium">{n.season}</span>
                <span>{n.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
