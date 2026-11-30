/** Resolve a colour for canvas / WebGL: "var(--color-soft)" becomes the token's value. */
export function cssColour(value: string): string {
  const m = /^var\((--[\w-]+)\)$/.exec(value.trim());
  if (!m) return value;
  return getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || value;
}
