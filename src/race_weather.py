"""Race-day weather per race since 2022, for the circuits page's rain odds and temperatures.

Usage:
    python src/race_weather.py --seasons 2022 2023 2024 2025 2026

One row per race in sc_race_summary (so circuit names match the safety car history):
whether it rained at any point in the race session, the share of weather samples with
rain, and the average air and track temperature. Earlier seasons come from FastF1 (only
the weather stream is loaded; needs the F1 sign-in: python -m fastf1 auth f1tv
--authenticate); the current season is read from our own weather table.
Resumable: races already in race_weather are skipped.
"""

import argparse
import logging
import sys

import fastf1
import pandas as pd

import db
import ingest

SCHEMA = """
CREATE TABLE IF NOT EXISTS race_weather (
    season        INTEGER NOT NULL,
    round         INTEGER NOT NULL,
    circuit_key   INTEGER,
    circuit_name  VARCHAR,
    rain          BOOLEAN,   -- rain fell at some point in the race session
    rain_share    DOUBLE,    -- share of weather samples with rain
    air_temp      DOUBLE,    -- session average, C
    track_temp    DOUBLE,
    PRIMARY KEY (season, round)
);
"""


def summarise(w: pd.DataFrame) -> dict:
    rain = w["Rainfall"].fillna(False).astype(bool)
    return {"rain": bool(rain.any()), "rain_share": float(rain.mean()),
            "air_temp": float(w["AirTemp"].mean()), "track_temp": float(w["TrackTemp"].mean())}


def from_fastf1(season: int, rnd: int) -> dict | None:
    s = fastf1.get_session(season, rnd, "R")
    s.load(laps=False, telemetry=False, weather=True, messages=False)
    w = s.weather_data
    return summarise(w) if w is not None and len(w) else None


def from_db(con, season: int, rnd: int) -> dict | None:
    w = con.execute("SELECT * FROM weather WHERE season = ? AND round = ?", [season, rnd]).df()
    if w.empty:
        return None
    return summarise(w.rename(columns={"rainfall": "Rainfall", "air_temp": "AirTemp", "track_temp": "TrackTemp"}))


def main() -> int:
    ap = argparse.ArgumentParser(description="Race-day weather history")
    ap.add_argument("--seasons", type=int, nargs="+", required=True)
    a = ap.parse_args()
    sys.stdout.reconfigure(errors="replace")
    logging.basicConfig(level=logging.WARNING)
    fastf1.Cache.configure(cache_dir=str(ingest.CACHE_DIR))
    fastf1.set_log_level("ERROR")

    con = db.connect()
    con.execute(SCHEMA)
    races = con.execute("SELECT season, round, circuit_key, circuit_name FROM sc_race_summary "
                        "WHERE season IN (SELECT unnest(?)) ORDER BY season, round", [a.seasons]).df()
    have = set(map(tuple, con.execute("SELECT season, round FROM race_weather").fetchall()))
    latest = int(races["season"].max()) if len(races) else None
    done = failed = 0
    for r in races.itertuples():
        if (r.season, r.round) in have:
            continue
        try:
            row = from_db(con, r.season, r.round) if r.season == latest else None
            row = row or from_fastf1(int(r.season), int(r.round))
        except Exception as exc:  # one race failing must not stop the rest
            print(f"{r.season} R{r.round:02d} {r.circuit_name}: FAILED, {type(exc).__name__}: {exc}")
            failed += 1
            continue
        if row is None:
            print(f"{r.season} R{r.round:02d} {r.circuit_name}: no weather data")
            failed += 1
            continue
        d = pd.DataFrame([{"season": r.season, "round": r.round, "circuit_key": r.circuit_key,
                           "circuit_name": r.circuit_name, **row}])
        con.execute("INSERT INTO race_weather BY NAME SELECT * FROM d")
        done += 1
        print(f"{r.season} R{r.round:02d} {r.circuit_name}: {'rain' if row['rain'] else 'dry'}, "
              f"track {row['track_temp']:.0f}C")
    con.close()
    print(f"\n{done} races added, {failed} failed")
    return 0 if done or not failed else 2


if __name__ == "__main__":
    sys.exit(main())
