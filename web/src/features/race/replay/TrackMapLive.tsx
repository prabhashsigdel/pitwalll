// The replay's track map, drawn flat like a broadcast tracker: the venue's streets in
// the dark, the circuit as a white ribbon with corner numbers, and a dot per car in team
// colour with its three-letter tag, moving with the board's clock (see carPositions.ts).
//
// The ground and track are one static SVG, memoised, so only the cars move on each frame.
// The cars and labels are HTML laid over it by percentage, so they keep the same pixel
// size whether the map is a panel or fills the screen.

import { memo, useMemo } from "react";
import { useTerrain } from "../../../api/hooks";
import type { Circuit, Team, Terrain } from "../../../api/types";
import { unitsPerMetre } from "../../../components/TrackMap3D";
import type { CarAt } from "./carPositions";

const PAD = 90; // map units round the outline
const ROAD_EXAGGERATION = 1.4;

export const mapBox = (c: Circuit) => ({ w: c.view.w + PAD * 2, h: c.view.h + PAD * 2 });

function DarkTerrain({ terrain, upm }: { terrain: Terrain; upm: number }) {
  const a = terrain.areas;
  return (
    <g className="animate-[fade-in_600ms_ease-out]">
      {a.paved && <path d={a.paved} fill="#14181d" />}
      {a.green && <path d={a.green} fill="#122019" />}
      {a.wood && <path d={a.wood} fill="#11241a" />}
      {a.sand && <path d={a.sand} fill="#1f1d17" />}
      {a.water && <path d={a.water} fill="#0f2434" />}
      {terrain.rivers && <path d={terrain.rivers} fill="none" stroke="#0f2434" strokeWidth={Math.max(4, 22 * upm)} strokeLinecap="round" />}
      <g fill="none" stroke="#252b33" strokeLinecap="round" strokeLinejoin="round">
        {terrain.roads.map((r) => (
          <path key={r.w_m} d={r.d} strokeWidth={Math.max(1.5, r.w_m * upm * ROAD_EXAGGERATION)} />
        ))}
      </g>
      {a.buildings && <path d={a.buildings} fill="#1a1f26" stroke="#20262e" strokeWidth="0.8" />}
    </g>
  );
}

const Ground = memo(function Ground({ circuit, terrain }: { circuit: Circuit; terrain: Terrain | undefined }) {
  const { w, h } = mapBox(circuit);
  const d = circuit.points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("") + "Z";
  const [[x0, y0], [x1, y1]] = [circuit.points[0], circuit.points[2] ?? circuit.points[1]];
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [nx, ny] = [-(y1 - y0) / len, (x1 - x0) / len];
  return (
    <svg viewBox={`${-PAD} ${-PAD} ${w} ${h}`} className="absolute inset-0 h-full w-full" aria-hidden>
      <rect x={-PAD} y={-PAD} width={w} height={h} fill="#0b0d10" />
      {terrain && <DarkTerrain terrain={terrain} upm={unitsPerMetre(circuit)} />}
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d={d} stroke="rgba(255,255,255,0.08)" strokeWidth="34" />
        <path d={d} stroke="#eef1f4" strokeWidth="20" />
        <path d={d} stroke="#15181d" strokeWidth="13" />
      </g>
      <line
        x1={x0 + nx * 13} y1={y0 + ny * 13} x2={x0 - nx * 13} y2={y0 - ny * 13}
        stroke="#fff" strokeWidth="6" strokeDasharray="3 3"
      />
    </svg>
  );
});

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

export function TrackMapLive({ circuit, cars, teams, selected, onSelect, big = false }: {
  circuit: Circuit;
  cars: CarAt[];
  teams: Map<string, Team>;
  selected: string | null;
  onSelect: (code: string) => void;
  big?: boolean;
}) {
  const terrain = useTerrain(circuit.round).data;
  const { w, h } = mapBox(circuit);
  const at = (x: number, y: number) => ({ left: pct(x + PAD, w), top: pct(y + PAD, h) });
  // the selected car is drawn last so it sits on top of a pack
  const drawn = useMemo(
    () => cars.filter((c) => c.state !== "retired").sort((a, b) => Number(a.code === selected) - Number(b.code === selected)),
    [cars, selected],
  );

  return (
    <div className="relative h-full w-full overflow-hidden rounded-md bg-[#0b0d10] text-white">
      <Ground circuit={circuit} terrain={terrain} />
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {circuit.corners.map((c) => (
          <span
            key={c.n}
            className={`num absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center border border-white/60 bg-[#0b0d10]/80 font-semibold leading-none text-white/80 ${
              big ? "size-6 text-[11px]" : "size-4 text-[9px]"
            }`}
            style={at(c.x, c.y)}
          >
            {c.n}
          </span>
        ))}
      </div>
      {drawn.map((c) => {
        const colour = teams.get(c.code)?.colour ?? "#aab1ba";
        const sel = c.code === selected;
        const pit = c.state === "pit";
        return (
          <button
            key={c.code}
            type="button"
            onClick={() => onSelect(c.code)}
            aria-label={`${c.code}${pit ? ", in the pits" : ""}`}
            aria-pressed={sel}
            className="absolute -translate-x-1/2 -translate-y-1/2 p-1.5"
            style={{ ...at(c.x, c.y), opacity: pit ? 0.55 : 1 }}
          >
            <span
              className={`block rounded-full border-2 border-[#0b0d10] ${big ? "size-4" : "size-3"} ${sel ? "ring-2 ring-white" : ""}`}
              style={{ background: colour }}
            />
            <span
              className={`absolute bottom-full right-1/2 whitespace-nowrap border-b-2 px-1 font-display font-medium leading-tight ${
                big ? "text-base" : "text-[11px]"
              } ${sel ? "bg-white text-[#0b0d10]" : "bg-[#0b0d10]/70 text-white"}`}
              style={{ borderBottomColor: colour }}
            >
              {c.code}
              {pit && <span className="ml-1 text-[0.75em] text-accent-text">PIT</span>}
            </span>
          </button>
        );
      })}
      {terrain && (
        <span className="pointer-events-none absolute bottom-1 right-2 text-[10px] text-white/50">© OpenStreetMap contributors</span>
      )}
    </div>
  );
}
