// Form controls: real <select>s and switch buttons with visible labels, 44px tall.

import { useId } from "react";
import SquishSwitch from "./SquishSwitch";

export interface Option {
  value: string;
  label: string;
}

export function Select({ label, value, options, onChange, className = "" }: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="group relative">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-11 w-full cursor-pointer appearance-none rounded-md border border-line bg-inner py-2 pl-3 pr-9 font-semibold text-text transition-colors duration-150 hover:border-muted"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {/* chevron */}
        <svg aria-hidden viewBox="0 0 12 12" className="pointer-events-none absolute right-3 top-1/2 size-3 -translate-y-1/2 text-muted transition-[translate,color] duration-300 ease-[var(--ease-out)] group-hover:translate-y-[-30%] group-hover:text-text">
          <path d="M2 4.5 6 8l4-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
}

/** On/off switch: React Bits SquishSwitch in the site's colours (off: a raised track; on: the
 *  text colour, so white in the dark and ink in daylight). The thumb stretches as it
 *  travels and can be dragged; the label beside it toggles it too. */
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <SquishSwitch
      checked={checked}
      onChange={onChange}
      label={label}
      trackColor="var(--color-raised)"
      trackOnColor="var(--color-text)"
      thumbOnColor="var(--color-bg)"
      width={52}
      height={28}
      radius={14}
      className="min-h-11 text-sm font-semibold"
    />
  );
}
