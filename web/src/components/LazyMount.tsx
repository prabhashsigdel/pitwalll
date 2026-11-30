// Renders its children only once they come within a screen of the viewport, holding their
// place with a min-height until then. Heavy sections far down a page (charts, towers) then
// cost nothing on arrival, so switching pages stays a single short frame.

import { useEffect, useRef, useState, type ReactNode } from "react";

const AHEAD = "100% 0px"; // start mounting a full screen before it scrolls into view

export function LazyMount({ children, minHeight }: { children: ReactNode; minHeight: string }) {
  const el = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = el.current;
    if (!node || near) return;
    const io = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: AHEAD });
    io.observe(node);
    return () => io.disconnect();
  }, [near]);
  return (
    <div ref={el} style={near ? undefined : { minHeight }}>
      {near && children}
    </div>
  );
}
