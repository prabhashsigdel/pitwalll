// Race control messages up to the current lap, newest first. Blue flags are hidden by
// default (there are dozens a race). New messages slide in as the lap advances.

import { memo, useRef, useState } from "react";
import type { ReplayEvent, Team } from "../../../api/types";
import { gsap, useGSAP } from "../../../motion/gsap";
import { useReducedMotion } from "../../../motion/useReducedMotion";

const FLAG_CLS: Record<string, string> = {
  GREEN: "border-good/40 text-good",
  CLEAR: "border-good/40 text-good",
  YELLOW: "border-warn/50 text-warn",
  "DOUBLE YELLOW": "border-warn/50 bg-warn/10 text-warn",
  RED: "border-accent bg-accent/15 text-accent-text",
  CHEQUERED: "border-line-strong text-text",
  BLUE: "border-wet/50 text-wet",
  "BLACK AND WHITE": "border-line-strong text-text",
};

const CODE_RE = /\(([A-Z]{3})\)/g;

// FIA messages arrive in capitals; shown in sentence case, these stay as they are
const KEEP_CAPS = new Set(["DRS", "VSC", "SC", "FIA", "PU", "NFA", "DNF", "TBC"]);

/** "TRACK LIMITS AT TURN 4" -> "Track limits at turn 4" (acronyms kept). `first` capitalises
 *  the opening letter, for the start of a message. */
function sentence(text: string, first = true): string {
  const lower = text
    .split(/(\s+)/)
    .map((w) => (KEEP_CAPS.has(w.replace(/[^A-Z]/g, "")) ? w : w.toLowerCase()))
    .join("");
  return first ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
}

function label(e: ReplayEvent): { text: string; cls: string } {
  if (e.category === "Flag" && e.flag) return { text: sentence(e.flag), cls: FLAG_CLS[e.flag] ?? "border-line text-muted" };
  if (e.category === "SafetyCar") return { text: e.message.includes("VIRTUAL") ? "VSC" : "SC", cls: "border-warn/50 bg-warn/10 text-warn" };
  if (e.category === "Drs") return { text: "DRS", cls: "border-line text-muted" };
  return { text: "Race control", cls: "border-line text-muted" };
}

function clock(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(11, 19);
}

/** The message with "(HAM)" turned into a team-coloured tag. */
function Message({ text, teams }: { text: string; teams: Map<string, Team> }) {
  const parts = text.split(CODE_RE);
  return (
    <p className="text-[13px] leading-snug">
      {parts.map((part, i) => {
        if (i % 2 === 0) return sentence(part, i === 0);
        const team = teams.get(part);
        return (
          <span key={i} className="num mx-0.5 rounded-sm border px-1 py-px text-[0.6875rem] font-medium" style={team ? { borderColor: team.colour, color: team.colour } : undefined}>
            {part}
          </span>
        );
      })}
    </p>
  );
}

export const RaceControlFeed = memo(function RaceControlFeed({ events, lap, teams }: { events: ReplayEvent[]; lap: number; teams: Map<string, Team> }) {
  const [blue, setBlue] = useState(false);
  const scope = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      if (reduced) return;
      gsap.from("[data-new]", { autoAlpha: 0, x: -10, duration: 0.35, stagger: 0.04, clearProps: "all" });
    },
    { scope, dependencies: [lap] },
  );

  const shown = events
    .filter((e) => (e.lap ?? 0) <= lap && (blue || e.flag !== "BLUE"))
    .reverse();

  return (
    <div ref={scope} className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <p className="label">
          Race control <span className="num ml-1 text-text">{shown.length}</span>
        </p>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={blue} onChange={(e) => setBlue(e.target.checked)} className="accent-[var(--color-accent)]" />
          Blue flags
        </label>
      </div>
      <ol className="max-h-[32rem] min-h-0 flex-1 overflow-y-auto @3xl:max-h-none" aria-live="polite" aria-relevant="additions">
        {shown.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted">No messages yet.</li>}
        {shown.map((e, i) => {
          const l = label(e);
          return (
            <li key={`${e.time}-${e.message}-${i}`} data-new={e.lap === lap ? "" : undefined} className="border-b border-line px-4 py-2.5 last:border-b-0">
              <div className="mb-1 flex items-center gap-2">
                <span className={`num rounded-sm border px-1.5 py-px text-[0.6875rem] font-semibold ${l.cls}`}>{l.text}</span>
                <span className="num text-[0.6875rem] text-muted">
                  {e.lap === null ? "Pre-race" : `Lap ${e.lap}`}
                  {e.time && <> · {clock(e.time)}</>}
                </span>
              </div>
              <Message text={e.message} teams={teams} />
            </li>
          );
        })}
      </ol>
    </div>
  );
});
