// Abstract car glyph: a low wedge in the team colour with a dark cockpit slot, a livery
// stripe and two wheels. Deliberately generic (no team liveries, logos or real car shapes),
// so it stands in for any team. Faces left, like the old cut-outs.

type Props = {
  colour: string;
  className?: string;
  /** Accessible name; leave empty when the team name is already next to it. */
  label?: string;
};

export function CarGlyph({ colour, className = "h-8 w-auto", label }: Props) {
  return (
    <svg
      viewBox="0 0 240 56"
      className={className}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      {/* floor shadow */}
      <rect x="18" y="46" width="208" height="4" rx="2" fill="rgb(0 0 0 / 0.45)" />
      {/* body: nose on the left, engine cover rising to the rear wing on the right */}
      <path d="M4 40 L64 30 L118 26 L150 14 L196 14 L214 6 L236 6 L236 40 Z" fill={colour} />
      {/* livery stripe */}
      <path d="M40 36 L122 30 L232 30 L232 34 L122 36 Z" fill="rgb(255 255 255 / 0.28)" />
      {/* cockpit slot */}
      <path d="M126 26 L146 18 L162 18 L158 26 Z" fill="var(--color-bg)" />
      {/* wheels */}
      <circle cx="58" cy="40" r="11" fill="var(--color-inner)" stroke="var(--color-line-strong)" strokeWidth="2" />
      <circle cx="198" cy="40" r="12" fill="var(--color-inner)" stroke="var(--color-line-strong)" strokeWidth="2" />
    </svg>
  );
}
