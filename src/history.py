"""Circuit history for the pre-weekend forecast, from Jolpica (the Ergast successor).

Free, no sign-in. Whole seasons are fetched once and kept in cache/jolpica/<season>.json
(only finished seasons are cached; the current one is always our own database).

What the forecast takes from it, per circuit, over the last HISTORY_SEASONS visits:
  * affinity  - how much better (or worse) each driver finishes here than their average
                that season, in places, shrunk towards 0 (few visits = little signal);
  * ref_lap   - the race's fastest lap, to turn pace fractions into seconds per lap;
  * notable   - the results that broke the pattern (outliers): a win from outside the top
                three on the grid, disqualifications, a pole sitter who didn't finish, ...
"""

import json
import logging
import time

import pandas as pd
import requests

import db

log = logging.getLogger("history")

JOLPICA = "https://api.jolpi.ca/ergast/f1"
CACHE = db.PROJECT_ROOT / "cache" / "jolpica"
PAGE = 100
PAUSE_S = 0.4              # Jolpica allows ~4 requests a second
HISTORY_SEASONS = 4        # visits looked back over
AFFINITY_SHRINK = 2        # pseudo-visits at "no effect": 1 visit counts a third
AFFINITY_CAP = 4.0         # places
MANY_DNF = 4               # retirements in a race that make it notable

# our circuit name (FastF1 / sc tables) -> Jolpica circuitId
CIRCUIT_IDS = {
    "Melbourne": "albert_park", "Shanghai": "shanghai", "Suzuka": "suzuka", "Miami": "miami",
    "Montreal": "villeneuve", "Monte Carlo": "monaco", "Catalunya": "catalunya",
    "Spielberg": "red_bull_ring", "Silverstone": "silverstone", "Spa-Francorchamps": "spa",
    "Hungaroring": "hungaroring", "Zandvoort": "zandvoort", "Monza": "monza", "Baku": "baku",
    "Singapore": "marina_bay", "Austin": "americas", "Mexico City": "rodriguez",
    "Interlagos": "interlagos", "Las Vegas": "vegas", "Lusail": "losail",
    "Yas Marina Circuit": "yas_marina", "Sakhir": "bahrain", "Jeddah": "jeddah",
    "Imola": "imola", "Kuala Lumpur": "sepang", "Madring": "madring",
}


def _get(path: str) -> dict:
    for attempt in range(3):
        time.sleep(PAUSE_S)
        r = requests.get(f"{JOLPICA}/{path}", timeout=60)
        if r.status_code == 429 and attempt < 2:
            time.sleep(10)
            continue
        r.raise_for_status()
        return r.json()["MRData"]
    raise RuntimeError(f"Jolpica kept refusing {path}")


def _laptime(text: str | None) -> float | None:
    if not text:
        return None
    m, _, s = text.rpartition(":")
    return (int(m) if m else 0) * 60 + float(s)


def season_results(season: int) -> pd.DataFrame:
    """One row per driver per race: season, round, circuit_id, race, driver, team, grid,
    position (None if not classified), status, fastest_lap_s."""
    path = CACHE / f"{season}.json"
    if path.exists():
        races = json.loads(path.read_text(encoding="utf-8"))
    else:
        races, offset, total = {}, 0, 1
        while offset < total:
            page = _get(f"{season}/results.json?limit={PAGE}&offset={offset}")
            total = int(page["total"])
            offset += PAGE
            for race in page["RaceTable"]["Races"]:  # a race can be split over two pages
                races.setdefault(race["round"], {**race, "Results": []})["Results"] += race["Results"]
        races = list(races.values())
        CACHE.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(races), encoding="utf-8")
    rows = []
    for race in races:
        for x in race["Results"]:
            d = x["Driver"]
            rows.append({
                "season": season, "round": int(race["round"]), "circuit_id": race["Circuit"]["circuitId"],
                "race": race["raceName"], "driver": d.get("code") or d["familyName"][:3].upper(),
                "name": d["familyName"], "team": x["Constructor"]["name"],
                "grid": int(x["grid"]) or None,  # 0 = pit lane
                "position": int(x["position"]) if x["positionText"].isdigit() else None,
                "status": x["status"],
                "fastest_lap_s": _laptime(x.get("FastestLap", {}).get("Time", {}).get("time")),
            })
    return pd.DataFrame(rows)


def circuit_history(circuit: str, before_season: int) -> pd.DataFrame:
    """Every result at this circuit in the HISTORY_SEASONS seasons before before_season,
    plus each driver's average finish that season (avg_pos). Empty if unknown / new."""
    cid = CIRCUIT_IDS.get(circuit)
    if cid is None:
        return pd.DataFrame()
    frames = []
    for season in range(before_season - HISTORY_SEASONS, before_season):
        try:
            s = season_results(season)
        except (requests.RequestException, RuntimeError) as exc:
            log.warning("no Jolpica results for %s: %s", season, exc)
            continue
        avg = s.groupby("driver")["position"].mean().rename("avg_pos")
        frames.append(s[s["circuit_id"] == cid].join(avg, on="driver"))
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def affinity(hist: pd.DataFrame) -> pd.Series:
    """driver -> places better than their season average at this circuit (positive = good
    here), shrunk towards 0 and capped. Retirements don't count either way."""
    if hist.empty:
        return pd.Series(dtype=float)
    h = hist.dropna(subset=["position", "avg_pos"])
    g = (h["avg_pos"] - h["position"]).groupby(h["driver"]).agg(["sum", "count"])
    return (g["sum"] / (g["count"] + AFFINITY_SHRINK)).clip(-AFFINITY_CAP, AFFINITY_CAP)


def ref_lap(hist: pd.DataFrame) -> float | None:
    """The fastest race lap at the most recent visit (seconds)."""
    if hist.empty:
        return None
    last = hist[hist["season"] == hist["season"].max()]["fastest_lap_s"].dropna()
    return float(last.min()) if len(last) else None


def notable(hist: pd.DataFrame) -> list[dict]:
    """The results that broke the pattern at this circuit, newest first: {season, text}."""
    out = []
    for season, race in sorted(hist.groupby("season"), key=lambda x: -x[0]) if not hist.empty else []:
        win = race[race["position"] == 1]
        if len(win) and (win["grid"].iloc[0] or 99) > 3:
            g = win["grid"].iloc[0]
            out.append({"season": int(season), "text": f"{win['name'].iloc[0]} won from {f'P{int(g)}' if g else 'the pit lane'}"})
        dsq = race[race["status"].str.contains("Disqualified", case=False)]
        if len(dsq):
            out.append({"season": int(season), "text": f"{', '.join(dsq['name'])} disqualified"})
        pole = race[race["grid"] == 1]
        if len(pole) and pd.isna(pole["position"].iloc[0]) and not len(dsq[dsq["grid"] == 1]):
            out.append({"season": int(season), "text": f"Pole sitter {pole['name'].iloc[0]} didn't finish"})
        dnfs = int(race["position"].isna().sum()) - len(dsq)
        if dnfs >= MANY_DNF:
            out.append({"season": int(season), "text": f"{dnfs} cars didn't finish"})
        if len(win) and len(pole) and win["driver"].iloc[0] == pole["driver"].iloc[0]:
            out.append({"season": int(season), "text": f"{win['name'].iloc[0]} won from pole", "calm": True})
    return out
