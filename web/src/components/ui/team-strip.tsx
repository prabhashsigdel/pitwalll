/** Thin vertical team colour strip (the API already makes team colours readable on dark). */
export function TeamStrip({ colour, className = "h-5" }: { colour: string; className?: string }) {
  return <span aria-hidden className={`inline-block w-1 shrink-0 rounded-sm ${className}`} style={{ background: colour }} />;
}
