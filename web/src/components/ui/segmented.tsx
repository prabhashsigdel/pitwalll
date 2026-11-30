import { useId } from "react";
import { useFlipMarker } from "../../motion/useFlipMarker";

/** Segmented tab toggle: the selected option is one surface step up with a hairline, and that
 *  highlight Flips across on change. No colour, no glow. Options are lowercase keys, shown in
 *  sentence case. */
export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  const flipId = `seg-${useId()}`;
  const capture = useFlipMarker(flipId, value);
  return (
    <div role="tablist" aria-label={label} className="relative inline-flex rounded-[10px] border border-line bg-inner p-1">
      {options.map((k) => (
        <button
          key={k}
          role="tab"
          type="button"
          aria-selected={value === k}
          onClick={() => {
            if (k === value) return;
            capture();
            onChange(k);
          }}
          className={`pressable relative h-9 rounded-[6px] px-4 text-[14px] font-medium transition-colors duration-150 first-letter:uppercase ${
            value === k ? "text-text" : "text-muted hover:text-text"
          }`}
        >
          {value === k && (
            <span
              aria-hidden
              data-flip-id={flipId}
              className="absolute inset-0 rounded-[6px] border border-line-strong bg-raised shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]"
            />
          )}
          <span className="relative inline-block first-letter:uppercase">{k}</span>
        </button>
      ))}
    </div>
  );
}
