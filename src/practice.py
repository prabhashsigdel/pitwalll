"""Practice laps (FP1-FP3) into the database, for the race page's practice analysis.

Usage:
    python src/practice.py --round 21          # one round, from OpenF1
    python src/practice.py --rounds 1-21       # every round in the range (skips ones with no practice yet)
    python src/practice.py --round 20 --source fastf1   # from the local FastF1 cache instead

Only clean timed laps are stored, the same laps the forecast's practice stage uses: no
out laps or in laps, no deleted laps, nothing under a red flag, SC or VSC (openf1.py).
A round's rows are replaced each run, so re-running after FP3 adds the new session.
OpenF1's free tier is closed to everyone while a live session is running; run it after.
"""

import argparse
import sys

import pandas as pd

import db
import openf1
import predict

SEASON = predict.SEASON
COLUMNS = ["session", "driver", "team", "lap_number", "compound", "stint_number", "tyre_age", "stint_lap",
           "lap_duration", "s1", "s2", "s3", "wet"]


def from_openf1(con, rnd: int) -> pd.DataFrame:
    row = con.execute("SELECT * FROM schedule WHERE season = ? AND round = ?", [SEASON, rnd]).df()
    if row.empty:
        raise predict.PredictError(f"No round {rnd} in the {SEASON} schedule.")
    r = row.iloc[0]
    starts = {r[f"session{i}"]: pd.Timestamp(r[f"session{i}_utc"]) for i in range(1, 6)
              if isinstance(r.get(f"session{i}"), str) and pd.notna(r.get(f"session{i}_utc"))}
    keys = openf1.find_sessions(SEASON, {k: v for k, v in starts.items() if k in openf1.PRACTICE})
    _, laps = openf1.practice_laps(keys)
    return laps


def from_fastf1(rnd: int) -> pd.DataFrame:
    """Same laps from the local FastF1 cache (only sessions downloaded before the F1 sign-in
    wall); same filters as predict.load_practice."""
    import fastf1
    fastf1.Cache.configure(cache_dir=str(db.PROJECT_ROOT / "cache"))
    fastf1.set_log_level("ERROR")
    frames = []
    for name in openf1.PRACTICE:
        try:
            s = fastf1.get_session(SEASON, rnd, name)
            s.load(laps=True, telemetry=False, weather=True, messages=False)
            laps = s.laps
        except Exception:  # not run, sprint weekend, or not in the cache
            continue
        if laps is None or laps.empty:
            continue
        d = laps.assign(lap_duration=laps["LapTime"].dt.total_seconds()).dropna(subset=["lap_duration", "Compound"])
        status = d["TrackStatus"].fillna("").astype(str)
        d = d[d["PitInTime"].isna() & d["PitOutTime"].isna() & ~d["Deleted"].fillna(False).astype(bool)
              & ~status.str.contains(f"[{predict.NEUTRAL_STATUS}]", regex=True)]
        sec = lambda c: d[c].dt.total_seconds()  # noqa: E731
        frames.append(pd.DataFrame({
            "session": name, "driver": d["Driver"], "team": d["Team"], "lap_number": d["LapNumber"],
            "compound": d["Compound"], "stint_number": d["Stint"], "tyre_age": d["TyreLife"],
            "stint_lap": d["LapNumber"] - d.groupby(["Driver", "Stint"])["LapNumber"].transform("min"),
            "lap_duration": d["lap_duration"], "s1": sec("Sector1Time"), "s2": sec("Sector2Time"),
            "s3": sec("Sector3Time"),
            "wet": bool(s.weather_data["Rainfall"].any()) if s.weather_data is not None else False,
        }))
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def store(rnd: int, laps: pd.DataFrame) -> None:
    con = db.connect()
    try:
        con.execute("DELETE FROM practice_laps WHERE season = ? AND round = ?", [SEASON, rnd])
        d = laps[COLUMNS].assign(season=SEASON, round=rnd)
        con.execute("INSERT INTO practice_laps BY NAME SELECT * FROM d")
    finally:
        con.close()


def main() -> int:
    sys.stdout.reconfigure(errors="replace")
    ap = argparse.ArgumentParser(description="Practice laps for the race page")
    ap.add_argument("--round", type=int)
    ap.add_argument("--rounds", metavar="FIRST-LAST")
    ap.add_argument("--source", choices=["openf1", "fastf1"], default="openf1")
    a = ap.parse_args()
    if a.rounds:
        first, _, last = a.rounds.partition("-")
        rounds = list(range(int(first), int(last or first) + 1))
    elif a.round:
        rounds = [a.round]
    else:
        ap.error("give --round or --rounds")

    done = 0
    con = db.connect()  # reads the schedule; closed before each write
    try:
        fetched = {}
        for rnd in rounds:
            try:
                laps = from_fastf1(rnd) if a.source == "fastf1" else from_openf1(con, rnd)
            except Exception as exc:  # one round failing must not lose the others
                print(f"R{rnd:02d}: FAILED, {type(exc).__name__}: {exc}")
                continue
            if laps.empty:
                print(f"R{rnd:02d}: no practice laps")
                continue
            fetched[rnd] = laps
    finally:
        con.close()
    for rnd, laps in fetched.items():
        store(rnd, laps)
        done += 1
        sessions = ", ".join(s.replace("Practice ", "FP") for s in laps["session"].unique())
        print(f"R{rnd:02d}: {len(laps)} laps ({sessions})")
    return 0 if done else 2


if __name__ == "__main__":
    sys.exit(main())
