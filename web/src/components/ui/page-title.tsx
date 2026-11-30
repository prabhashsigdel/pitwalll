import type { ReactNode } from "react";

/** Page title in the Results page's voice: an optional muted line naming the section, then a
 *  sentence-case title. `accent` is kept for callers and simply ends the title (no red split). */
export function PageTitle({ kicker, title, accent, aside }: { kicker?: string; title: string; accent?: string; aside?: ReactNode }) {
  const text = [title, accent].filter(Boolean).join(" ").trim();
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {kicker && <p className="text-[14px] text-muted">{kicker}</p>}
        <h1 className="mt-1 text-[32px] font-medium leading-[1.15] tracking-[-0.01em] first-letter:uppercase">{text}</h1>
      </div>
      {aside}
    </header>
  );
}
