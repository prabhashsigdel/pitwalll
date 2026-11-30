// Shared data-table cell classes and loading placeholder.

import { Skeleton } from "./skeleton";

export const TH = "label px-3 py-3 text-left font-medium sm:px-4";
export const TD = "px-3 py-3 sm:px-4 sm:py-3.5";
/** Columns that only fit from sm up; phones get the essentials. */
export const WIDE = "hidden sm:table-cell";

export function TableSkeleton({ rows = 12 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="panel p-4">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="mb-3 h-6 last:mb-0" />)}
    </div>
  );
}
