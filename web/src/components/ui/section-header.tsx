import type { ReactNode } from "react";

/** Section heading in the Results page's voice: a muted label over a sentence-case title.
 *  `accent` is kept for callers and simply ends the title. */
export function SectionHeader({ label, title, accent, id, aside }: {
  label: string;
  title: string;
  accent?: string;
  id?: string;
  aside?: ReactNode;
}) {
  const text = [title, accent].filter(Boolean).join(" ").trim();
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-[13px] text-muted">{label}</p>
        <h2 id={id} className="mt-1 text-[20px] font-medium leading-[1.2] first-letter:uppercase">{text}</h2>
      </div>
      {aside}
    </div>
  );
}
