/** Grey placeholder block shaped like the content it stands in for. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse-soft rounded-sm bg-line/70 ${className}`} />;
}
