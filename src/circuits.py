"""Circuit outlines for the web app's globe and track maps.

Usage:
    python src/circuits.py --season 2026            # add rounds not in the file yet
    python src/circuits.py --season 2026 --refresh  # rebuild every round
    python src/circuits.py --season 2026 --terrain  # only refresh the OpenStreetMap terrain

For every round, from the latest qualifying run at that venue (this season, or an earlier
one for venues still to come; `source` says which):
  - outline, rotation and corners from MultiViewer's circuit data (via FastF1), or, for a
    venue MultiViewer doesn't have yet, the fastest lap's position trace from OpenF1;
  - the two sector boundaries: where the session's fastest lap was when sector 1 and
    sector 2 ended (OpenF1 lap times + position trace), snapped to the outline;
  - the real surroundings (roads, water, parkland, buildings) from OpenStreetMap, lined up
    with the outline (terrain.py).
Neither source needs an F1 account (F1's own live-timing archive now does, so FastF1's
telemetry route is closed). Writes data/circuits_<season>.json; the API serves it.
Resumable: rounds already in the file are kept and skipped unless --refresh.
"""

import argparse
import json
import logging
import math
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

import duckdb
import fastf1
import numpy as np
import requests
from fastf1.mvapi.api import get_circuit

import db
import terrain
from ingest import CACHE_DIR

log = logging.getLogger("circuits")

OPENF1 = "https://api.openf1.org/v1"
OUT_DIR = Path(__file__).resolve().parent.parent / "data"
VIEW_W = 1000      # outline is scaled to this width (height follows the aspect ratio)
PAD = 40           # viewbox padding, so corner labels near the edge stay inside
N_POINTS = 420     # outline is resampled to this many points, evenly by distance
LOOKBACK = 3       # seasons to search back for a venue that hasn't run yet this year
UNITS_PER_KM = 10_000  # F1 position units are decimetres
OPENF1_PAUSE_S = 2.2   # OpenF1's free tier allows about 30 requests a minute
OPENF1_RETRIES = 4     # a 429 waits a minute, then tries again
MATCH_DAYS = 4         # an OpenF1 meeting belongs to our round if it starts this close to race day


def _openf1(path: str) -> list[dict]:
    for attempt in range(OPENF1_RETRIES):
        time.sleep(OPENF1_PAUSE_S)
        r = requests.get(f"{OPENF1}/{path}", timeout=60)
        if r.status_code == 429 and attempt < OPENF1_RETRIES - 1:
            log.info("OpenF1 rate limit, waiting a minute")
            time.sleep(60)
            continue
        if r.status_code == 404:
            return []
        r.raise_for_status()
        return r.json()
    return []


def _when(iso: str) -> datetime:
    return datetime.fromisoformat(iso)


def _fastest_lap(session_key: int) -> dict | None:
    laps = [lap for lap in _openf1(f"laps?session_key={session_key}")
            if lap.get("lap_duration") and lap.get("duration_sector_1") and lap.get("duration_sector_2")
            and lap.get("date_start")]
    return min(laps, key=lambda lap: lap["lap_duration"]) if laps else None


def _trace(session_key: int, lap: dict) -> tuple[np.ndarray, list[datetime]]:
    start = _when(lap["date_start"])
    end = start + timedelta(seconds=lap["lap_duration"])
    rows = _openf1(f"location?session_key={session_key}&driver_number={lap['driver_number']}"
                   f"&date>={start.isoformat()}&date<={end.isoformat()}")
    rows = [r for r in rows if r["x"] or r["y"]]  # (0, 0) = no fix
    return np.array([[r["x"], r["y"]] for r in rows], dtype=float), [_when(r["date"]) for r in rows]


def _latest_session(season: int, circuit_key: int) -> tuple[dict, int] | None:
    """The most recent qualifying at this circuit with a usable fastest lap."""
    for year in range(season, season - LOOKBACK - 1, -1):
        for s in _openf1(f"sessions?circuit_key={circuit_key}&year={year}&session_name=Qualifying"):
            lap = _fastest_lap(s["session_key"])
            if lap:
                return {"session": s, "lap": lap}, year
    return None


def _mv_circuit(season: int, circuit_key: int) -> dict | None:
    for year in range(season, season - LOOKBACK - 1, -1):
        try:
            d = get_circuit(year=year, circuit_key=circuit_key)
        except Exception as exc:  # noqa: BLE001 - not published for that year: try the one before
            log.debug("multiviewer %s/%s: %s", circuit_key, year, exc)
            d = None
        if d and d.get("x"):
            return d
    return None


def _rotate(xy: np.ndarray, degrees: float) -> np.ndarray:
    a = math.radians(degrees)
    return xy @ np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]])


def _resample(xy: np.ndarray) -> tuple[np.ndarray, float]:
    """N_POINTS evenly spaced along the closed outline, and its length in position units."""
    loop = np.vstack([xy, xy[:1]])
    seg = np.hypot(*np.diff(loop, axis=0).T)
    dist = np.concatenate([[0], np.cumsum(seg)])
    grid = np.linspace(0, dist[-1], N_POINTS, endpoint=False)
    return np.column_stack([np.interp(grid, dist, loop[:, 0]), np.interp(grid, dist, loop[:, 1])]), float(dist[-1])


def _sector_points(trace: np.ndarray, times: list[datetime], lap: dict) -> list[np.ndarray | None]:
    """Where the car was as sector 1 and sector 2 ended."""
    start = _when(lap["date_start"])
    ends = [start + timedelta(seconds=lap["duration_sector_1"]),
            start + timedelta(seconds=lap["duration_sector_1"] + lap["duration_sector_2"])]
    secs = np.array([(t - start).total_seconds() for t in times])
    out = []
    for end in ends:
        s = (end - start).total_seconds()
        if len(secs) < 2 or not secs[0] <= s <= secs[-1]:
            out.append(None)
            continue
        out.append(np.array([np.interp(s, secs, trace[:, 0]), np.interp(s, secs, trace[:, 1])]))
    return out


def _start_at(xy: np.ndarray, start: np.ndarray) -> np.ndarray:
    """Roll the outline so it begins at the start/finish line (where the timed lap began)."""
    return np.roll(xy, -int(np.argmin(np.hypot(*(xy - start).T))), axis=0)


def outline(season: int, circuit_key: int) -> dict | None:
    found = _latest_session(season, circuit_key)
    if found is None:
        return None
    (ses, year) = found
    session, lap = ses["session"], ses["lap"]
    trace, times = _trace(session["session_key"], lap)
    mv = _mv_circuit(season, circuit_key)

    if mv:
        raw = np.column_stack([mv["x"], mv["y"]]).astype(float)
        rotation = float(mv.get("rotation") or 0)
        corners_raw = [(f"{c['number']}{c.get('letter') or ''}", c["trackPosition"]["x"], c["trackPosition"]["y"])
                       for c in mv.get("corners", [])]
    elif len(trace) > 50:
        raw, rotation, corners_raw = trace, 0.0, []
    else:
        return None

    if len(trace):
        raw = _start_at(raw, trace[0])
    xy, length = _resample(raw)
    # the outline must run in the direction of travel; MultiViewer's can be reversed
    if len(trace) > 10:
        ahead = trace[min(10, len(trace) - 1)]
        if np.argmin(np.hypot(*(xy - ahead).T)) > N_POINTS / 2:
            xy = np.vstack([xy[:1], xy[:0:-1]])

    boundaries = []
    for p in _sector_points(trace, times, lap) if len(trace) else [None, None]:
        boundaries.append(None if p is None else int(np.argmin(np.hypot(*(xy - p).T))))

    rot = _rotate(xy, rotation)
    corners_xy = _rotate(np.array([[x, y] for _, x, y in corners_raw], dtype=float).reshape(-1, 2), rotation)
    lo, hi = rot.min(axis=0), rot.max(axis=0)
    scale = (VIEW_W - 2 * PAD) / (hi[0] - lo[0])

    def to_view(p: np.ndarray) -> np.ndarray:  # SVG space: y grows downwards
        return np.column_stack([(p[:, 0] - lo[0]) * scale + PAD, (hi[1] - p[:, 1]) * scale + PAD]).round(1)

    corners = to_view(corners_xy) if len(corners_xy) else []
    return {
        "source": {"season": year, "session": "Qualifying"},
        "length_km": round(length / UNITS_PER_KM, 3),
        "view": {"w": VIEW_W, "h": round(float((hi[1] - lo[1]) * scale + 2 * PAD), 1)},
        "points": to_view(rot).tolist(),
        "sectors": boundaries,
        "corners": [{"n": n, "x": float(c[0]), "y": float(c[1])} for (n, _, _), c in zip(corners_raw, corners)],
    }


def build(season: int, rounds: list[dict], done: dict[int, dict]) -> dict[int, dict]:
    out = dict(done)
    for r in rounds:
        rnd = r["round"]
        if rnd in out:
            continue
        if r["circuit_key"] is None:
            log.warning("round %s %s: no OpenF1 meeting that weekend", rnd, r["location"])
            continue
        try:
            data = outline(season, r["circuit_key"])
        except requests.RequestException as exc:
            log.warning("round %s %s: request failed (%s); run again later", rnd, r["location"], exc)
            continue
        if data is None:
            log.warning("round %s %s: no outline (no qualifying data at this circuit)", rnd, r["location"])
            continue
        out[rnd] = with_terrain({"round": rnd, "location": r["location"], **data})
        log.info("round %s %s: outline from %s qualifying, sectors at %s",
                 rnd, r["location"], data["source"]["season"], data["sectors"])
    return out


def with_terrain(c: dict) -> dict:
    """The circuit with its OpenStreetMap surroundings added (unchanged if they can't be fitted)."""
    try:
        t = terrain.terrain(c["location"], np.array(c["points"]), c["length_km"])
    except requests.RequestException as exc:
        log.warning("%s: terrain request failed (%s)", c["location"], exc)
        return c
    return {**c, "terrain": t} if t else c


def season_rounds(season: int) -> list[dict]:
    """Our calendar (schedule table) with each round's OpenF1 circuit key, matched by date:
    OpenF1 still lists events that were dropped or moved, so names and order can't be trusted."""
    with duckdb.connect(str(db.DB_PATH), read_only=True) as con:
        rows = con.execute("SELECT round, location, event_date FROM schedule WHERE season = ? ORDER BY round",
                           [season]).fetchall()
    meetings = _openf1(f"meetings?year={season}")
    out = []
    for rnd, location, race_day in rows:
        key = next((m["circuit_key"] for m in meetings
                    if abs((_when(m["date_start"]).date() - race_day).days) <= MATCH_DAYS), None)
        out.append({"round": int(rnd), "location": location, "circuit_key": key})
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Build circuit outlines for the web app.")
    parser.add_argument("--season", type=int, required=True, help="e.g. 2026")
    parser.add_argument("--refresh", action="store_true", help="rebuild rounds already in the file")
    parser.add_argument("--terrain", action="store_true",
                        help="only (re)fetch the OpenStreetMap surroundings for rounds already in the file")
    args = parser.parse_args()

    sys.stdout.reconfigure(errors="replace")
    sys.stderr.reconfigure(errors="replace")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(message)s",
                        datefmt="%H:%M:%S")
    CACHE_DIR.mkdir(exist_ok=True)
    fastf1.Cache.configure(cache_dir=str(CACHE_DIR))  # MultiViewer requests go through FastF1's cache
    fastf1.set_log_level("WARNING")
    logging.getLogger("fastf1").propagate = False

    out = OUT_DIR / f"circuits_{args.season}.json"
    done = {}
    if out.exists() and not args.refresh:
        done = {c["round"]: c for c in json.loads(out.read_text(encoding="utf-8"))["circuits"]}
    if args.terrain:
        circuits = {r: with_terrain(c) for r, c in done.items()}
    else:
        circuits = build(args.season, season_rounds(args.season), done)
    if not circuits:
        print("No outlines built, nothing written.")
        return
    OUT_DIR.mkdir(exist_ok=True)
    data = {"season": args.season, "circuits": [circuits[r] for r in sorted(circuits)]}
    out.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"{len(circuits)} circuits ({len(circuits) - len(done)} new) -> {out}")


if __name__ == "__main__":
    main()
