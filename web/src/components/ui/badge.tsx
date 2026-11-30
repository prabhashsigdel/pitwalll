import type { ReactNode } from "react";

type BadgeKind = "ok" | "warn" | "bad" | "neutral" | "accent" | "alert";

// Flat telemetry tag: a faint block, a 2px rule in the status colour, sentence case. No pill,
// no border, no dot. `alert` is the one loud variant (solid red) for a live red flag.
const BADGE: Record<BadgeKind, { tag: string; rule: string }> = {
  ok: { tag: "bg-text/[0.04] text-text", rule: "bg-good" },
  warn: { tag: "bg-text/[0.04] text-text", rule: "bg-warn" },
  bad: { tag: "bg-bad/10 text-bad", rule: "bg-bad" },
  neutral: { tag: "bg-text/[0.04] text-muted", rule: "bg-muted" },
  accent: { tag: "bg-accent/10 text-accent-text", rule: "bg-accent" },
  alert: { tag: "bg-accent text-white", rule: "bg-white" },
};

/** Small mono status tag. */
export function Badge({ kind = "neutral", children, title, className = "" }: {
  kind?: BadgeKind;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  const s = BADGE[kind];
  return (
    <span
      title={title}
      className={`num inline-flex h-6 items-center gap-2 pl-2 pr-2.5 text-[12px] font-medium ${s.tag} ${className}`}
    >
      <span aria-hidden className={`h-2.5 w-0.5 ${s.rule}`} />
      {children}
    </span>
  );
}
