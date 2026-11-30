// "Who jumped who": pit stop battles as selectable rows, with the waterfall for the selected one.

import { useState } from "react";
import { useBattles } from "../../api/hooks";
import type { Battle } from "../../api/types";
import { Toggle } from "../../components/controls";
import { EmptyState, ErrorState } from "../../components/states";
import { SectionHeader } from "../../components/ui/section-header";
import { Skeleton } from "../../components/ui/skeleton";
import { TeamStrip } from "../../components/ui/team-strip";
import { signed } from "../../lib/format";
import { Reveal } from "../../motion/Reveal";
import { ScrambleNumber } from "../../motion/ScrambleNumber";
import { useFlipMarker } from "../../motion/useFlipMarker";
import { toneClass, Waterfall } from "./Waterfall";

const keyOf = (b: Battle) => `${b.attacker}-${b.defender}-${b.attacker_pit_lap}`;
const NOT_JUDGED = "Not judged";

/** "Pit L26 / L28", or for a defender who didn't stop again: when they last stopped, if ever. */
function pitText(b: Battle): string {
  const theirs =
    b.defender_pit_lap !== null
      ? `L${b.defender_pit_lap}`
      : b.defender_prev_pit_lap !== null
        ? `${b.defender} already stopped L${b.defender_prev_pit_lap}`
        : `${b.defender} didn't stop`;
  return `Pit L${b.attacker_pit_lap} / ${theirs}`;
}

function Pill({ children, kind }: { children: string; kind: "accent" | "warn" }) {
  const cls = kind === "accent" ? "border-accent text-accent-text" : "border-warn/50 text-warn";
  return (
    <span className={`rounded border px-1.5 py-px num text-[0.75rem] font-medium ${cls}`}>
      {children}
    </span>
  );
}

function BattleRow({ b, selected, onSelect }: { b: Battle; selected: boolean; onSelect: () => void }) {
  const pits = pitText(b);
  return (
    <li data-reveal>
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className={`pressable relative grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border px-3 py-2.5 text-left ${
          selected ? "border-accent bg-accent/[0.07]" : "border-line bg-surface hover:border-muted"
        }`}
      >
        {selected && <span aria-hidden data-flip-id="battle-sel" className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent" />}
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
            <span className="flex items-center gap-1.5">
              <TeamStrip colour={b.attacker_team.colour} className="h-4" />
              {b.attacker}
            </span>
            <span className="text-sm font-semibold text-muted">vs</span>
            <span className="flex items-center gap-1.5">
              <TeamStrip colour={b.defender_team.colour} className="h-4" />
              {b.defender}
            </span>
            {b.sc_window && <Pill kind="accent">SC window</Pill>}
            {b.outlier && <Pill kind="warn">Outlier</Pill>}
          </span>
          <span className="mt-0.5 block text-sm text-muted">
            {pits} · {b.type}
          </span>
          <span className={`mt-0.5 block text-sm font-semibold ${toneClass(b.tone)}`}>{b.result}</span>
        </span>
        <span className="text-right">
          <ScrambleNumber className="num block text-lg font-medium" text={b.gained === null ? "–" : `${signed(b.gained, 1)}s`} />
          <span className="block text-xs text-muted">gained</span>
        </span>
      </button>
    </li>
  );
}

const shown = (battles: Battle[], hideUnjudged: boolean) =>
  hideUnjudged ? battles.filter((b) => b.result !== NOT_JUDGED) : battles;

export function BattlesPanel({ round }: { round: number }) {
  const [hideSc, setHideSc] = useState(true);
  const [hideOutliers, setHideOutliers] = useState(true);
  const [hideUnjudged, setHideUnjudged] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const q = useBattles(round, { hideSc, hideOutliers });
  const captureSel = useFlipMarker("battle-sel", selected);

  const controls = (
    <div className="flex flex-wrap gap-x-5">
      <Toggle label="Hide safety car windows" checked={hideSc} onChange={setHideSc} />
      <Toggle label="Hide outliers" checked={hideOutliers} onChange={setHideOutliers} />
      <Toggle label="Hide not judged" checked={hideUnjudged} onChange={setHideUnjudged} />
    </div>
  );

  let body;
  if (q.isPending) {
    body = (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading battles">
        {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[4.75rem]" />)}
      </div>
    );
  } else if (q.isError) {
    body = <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  } else if (q.data.total === 0) {
    body = <EmptyState title="No pit battles in this race">No two cars were close enough when one of them stopped.</EmptyState>;
  } else if (shown(q.data.battles, hideUnjudged).length === 0) {
    body = (
      <EmptyState title="No clean battles in this race">
        All {q.data.total} are hidden by the filters above (or are teammates / lap 1–4 stops).
      </EmptyState>
    );
  } else {
    const list = shown(q.data.battles, hideUnjudged);
    const current = list.find((b) => keyOf(b) === selected) ?? null;
    body = (
      <Reveal>
        <p className="mb-2 text-sm text-muted">
          {list.length} of {q.data.total} battles · tap one for its breakdown
        </p>
        {/* desktop: the list scrolls so the breakdown below stays near the row you clicked */}
        <ul
          className={`flex flex-col gap-2 transition-opacity duration-150 lg:max-h-[27rem] lg:overflow-y-auto lg:pr-1 ${
            q.isPlaceholderData ? "opacity-60" : ""
          }`}
        >
          {list.map((b) => (
            <BattleRow
              key={keyOf(b)}
              b={b}
              selected={keyOf(b) === selected}
              onSelect={() => {
                captureSel();
                setSelected((s) => (s === keyOf(b) ? null : keyOf(b)));
              }}
            />
          ))}
        </ul>
        <div className="mt-4" aria-live="polite">
          {current ? <Waterfall key={keyOf(current)} battle={current} /> : null}
        </div>
      </Reveal>
    );
  }

  return (
    <section aria-labelledby="battles-title" className="min-w-0">
      <SectionHeader label="Pit stops" title="Who jumped who" id="battles-title" />
      <div className="-mt-2 mb-3">{controls}</div>
      {body}
    </section>
  );
}
