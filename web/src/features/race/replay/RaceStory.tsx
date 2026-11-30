// "Race story": what has happened by the current lap, newest first. Strategies so far
// sit on top (who is on which tyre run), then the feed of moments (see story.ts): stops,
// undercuts and overcuts, costly laps, tyre wear. It fills whatever height the board has
// left under the timing tower; its list scrolls.

import { memo, useMemo, useRef, useState } from "react";
import { useBattles, useDeg } from "../../../api/hooks";
import type { Replay, Team, Tone } from "../../../api/types";
import { gsap, useGSAP } from "../../../motion/gsap";
import { useReducedMotion } from "../../../motion/useReducedMotion";
import { compoundInfo } from "../../../lib/format";
import { buildStory, strategyGroups, type StoryKind } from "./story";

type Filter = "all" | "strategy" | "pace" | "tyres";

const FILTERS: { key: Filter; label: string; kinds: StoryKind[] }[] = [
  { key: "all", label: "All", kinds: ["pit", "battle", "pace", "tyre", "finish"] },
  { key: "strategy", label: "Strategy", kinds: ["pit", "battle", "finish"] },
  { key: "pace", label: "Costly laps", kinds: ["pace"] },
  { key: "tyres", label: "Tyres", kinds: ["tyre"] },
];

const TONE_CLS: Record<Tone, string> = {
  good: "border-good/40 text-good",
  bad: "border-bad/40 text-bad",
  neutral: "border-line text-muted",
};

function Code({ code, team, onSelect }: { code: string; team: Team | undefined; onSelect: (c: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(code)}
      className="num rounded-sm border px-1 py-px text-[0.6875rem] font-medium hover:bg-raised"
      style={team ? { borderColor: team.colour, color: team.colour } : undefined}
    >
      {code}
    </button>
  );
}

function Strategies({ data, lap, teams, onSelect }: { data: Replay; lap: number; teams: Map<string, Team>; onSelect: (c: string) => void }) {
  const groups = useMemo(() => strategyGroups(data, lap), [data, lap]);
  return (
    <div className="flex flex-col gap-1.5 border-b border-line px-4 py-3">
      <p className="label">Strategies so far</p>
      {groups.map((g) => (
        <div key={g.seq.join(">")} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="num inline-flex min-w-[5.5rem] items-center gap-1 text-xs font-semibold">
            {g.seq.map((c, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                {i > 0 && <span className="text-muted">→</span>}
                <span style={{ color: compoundInfo(c).colour }}>{compoundInfo(c).letter}</span>
              </span>
            ))}
          </span>
          <span className="flex flex-wrap gap-1">
            {g.codes.map((c) => <Code key={c} code={c} team={teams.get(c)} onSelect={onSelect} />)}
          </span>
        </div>
      ))}
    </div>
  );
}

export const RaceStory = memo(function RaceStory({ data, lap, teams, selected, onSelect }: {
  data: Replay;
  lap: number;
  teams: Map<string, Team>;
  selected: string | null;
  onSelect: (code: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [mine, setMine] = useState(false);
  const battles = useBattles(data.round, { hideSc: true, hideOutliers: true }).data?.battles;
  const deg = useDeg(data.round).data;
  const story = useMemo(() => buildStory(data, battles, deg), [data, battles, deg]);
  const scope = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      if (reduced) return;
      gsap.from("[data-new]", { autoAlpha: 0, x: -10, duration: 0.35, stagger: 0.04, clearProps: "all" });
    },
    { scope, dependencies: [lap] },
  );

  const kinds = FILTERS.find((f) => f.key === filter)!.kinds;
  const shown = story
    .filter((s) => s.lap <= lap && kinds.includes(s.kind) && (!mine || (selected !== null && s.codes.includes(selected))))
    .reverse();

  return (
    <div ref={scope} className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <p className="label">
          Race story <span className="num ml-1 text-text">{shown.length}</span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Show" className="inline-flex rounded-md border border-line bg-inner p-0.5">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={`pressable rounded-sm px-2 py-1 text-xs font-medium transition-colors ${filter === f.key ? "bg-raised text-text" : "text-muted hover:text-text"}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="accent-[var(--color-accent)]" />
            Only {selected ?? "selected"}
          </label>
        </div>
      </div>
      <Strategies data={data} lap={lap} teams={teams} onSelect={onSelect} />
      <div className="relative min-h-[16rem] flex-1">
        <ol className="max-h-[28rem] overflow-y-auto lg:absolute lg:inset-0 lg:max-h-none" aria-live="polite" aria-relevant="additions">
          {shown.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted">Nothing yet. Stops, undercuts and costly laps show up here as the race runs.</li>}
          {shown.map((s) => (
            <li key={s.id} data-new={s.lap === lap ? "" : undefined} className="border-b border-line px-4 py-2.5 last:border-b-0">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className={`num rounded-sm border px-1.5 py-px text-[0.6875rem] font-semibold ${TONE_CLS[s.tone]}`}>{s.tag}</span>
                <span className="num text-[0.6875rem] text-muted">Lap {s.lap}</span>
                <span className="flex gap-1">
                  {s.codes.map((c) => <Code key={c} code={c} team={teams.get(c)} onSelect={onSelect} />)}
                </span>
              </div>
              <p className="text-sm font-semibold">{s.title}</p>
              <p className="num text-xs text-muted">{s.detail}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
});
