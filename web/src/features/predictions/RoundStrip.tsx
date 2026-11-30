// Every round with a forecast, side by side. No scrollbar: arrow buttons either side page
// through it (they sit beside the strip, never over a card, and dim at the ends), the
// edges fade where more rounds are hidden, and the selected round scrolls into view.

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { PredictionRound } from "../../api/types";
import { Flag } from "../../components/Flag";

const PAGE = 0.8; // an arrow click scrolls this share of the visible width

function Arrow({ dir, show, onClick }: { dir: "left" | "right"; show: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={dir === "left" ? "Earlier rounds" : "Later rounds"}
      onClick={onClick}
      disabled={!show}
      className="pressable flex size-10 shrink-0 items-center justify-center rounded-[8px] border border-line bg-surface text-muted transition-[opacity,color,border-color] duration-150 hover:border-line-strong hover:text-text disabled:pointer-events-none disabled:opacity-30"
    >
      {dir === "left" ? <ChevronLeft aria-hidden className="size-4" /> : <ChevronRight aria-hidden className="size-4" />}
    </button>
  );
}

export function RoundStrip({ rounds, selected }: { rounds: PredictionRound[]; selected: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = () => {
    const el = box.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };

  // centre the selected round (horizontal only: scrollIntoView would also move the page)
  useEffect(() => {
    const el = box.current;
    const card = el?.querySelector<HTMLElement>(`[data-round="${selected}"]`);
    if (el && card) el.scrollTo({ left: card.offsetLeft - (el.clientWidth - card.clientWidth) / 2, behavior: "smooth" });
    measure();
  }, [selected, rounds.length]);

  useEffect(() => {
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const page = (sign: number) => box.current?.scrollBy({ left: sign * box.current.clientWidth * PAGE, behavior: "smooth" });
  const fade = `linear-gradient(to right, ${edges.left ? "transparent" : "black"} 0, black 56px, black calc(100% - 56px), ${
    edges.right ? "transparent" : "black"} 100%)`;

  return (
    <nav aria-label="Rounds" className="mb-6 flex items-center gap-2">
      <Arrow dir="left" show={edges.left} onClick={() => page(-1)} />
      <div
        ref={box}
        onScroll={measure}
        className="flex min-w-0 flex-1 snap-x scroll-px-4 gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ maskImage: fade, WebkitMaskImage: fade }}
      >
        {rounds.map((r) => {
          const on = r.round === selected;
          return (
            <Link
              key={r.round}
              data-round={r.round}
              to={`/predictions/${r.round}`}
              aria-current={on ? "page" : undefined}
              className={`pressable relative flex min-h-11 shrink-0 snap-center flex-col justify-center gap-0.5 overflow-hidden rounded-[8px] border px-3 py-1.5 transition-colors duration-150 ${
                on ? "border-line-strong bg-raised" : "border-line bg-inner hover:border-line-strong"
              }`}
            >
              {on && <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-accent" />}
              <span className="flex items-center gap-1.5 text-xs text-muted">
                <Flag code={r.country_code} className="h-3 w-4" /> R{r.round}
                {r.status !== "past" && <span className="ml-1 text-text">Next</span>}
              </span>
              <span className="flex items-baseline gap-1.5 whitespace-nowrap text-sm font-medium">
                {r.short_name}
                {r.score ? (
                  <span className={r.score.favourite_won ? "text-good" : "text-bad"} title={`Favourite ${r.score.favourite}, winner ${r.score.winner}`}>
                    {r.score.favourite_won ? "✓" : "✗"}
                  </span>
                ) : r.favourite ? (
                  <span className="num text-xs font-medium text-muted">{r.favourite}</span>
                ) : null}
              </span>
            </Link>
          );
        })}
      </div>
      <Arrow dir="right" show={edges.right} onClick={() => page(1)} />
    </nav>
  );
}
