import type { ReactNode } from "react";

/** Visually hidden, still read by screen readers. */
export function SrOnly({ children }: { children: ReactNode }) {
  return <span className="sr-only">{children}</span>;
}
