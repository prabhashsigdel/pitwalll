"""Season calendar + official classifications (Grand Prix and sprint) for the web app's
Schedule, Results and Standings pages.

Usage:
    python src/championship.py --season 2026

Tables (rebuilt each run):
  schedule        one row per round: names, country, format, every session's UTC start
                  and the track's UTC offset (for "track time").
  classification  one row per driver per race / sprint: official position, grid, status,
                  laps, time / gap, points (FastF1 session results = the official result,
                  including penalties).

Sessions in the future are skipped. Light loads only (no laps / telemetry).
"""

import argparse
import logging
import sys

import fastf1
import pandas as pd

import db
import ingest

log = logging.getLogger("championship")

# Country (as FastF1 names it) -> ISO 3166 alpha-2, for flags in the UI.
COUNTRY_CODES = {
    "Australia": "au", "China": "cn", "Japan": "jp", "Bahrain": "bh", "Saudi Arabia": "sa",
    "United States": "us", "USA": "us", "Canada": "ca", "Monaco": "mc", "Spain": "es", "Austria": "at",
    "United Kingdom": "gb", "Great Britain": "gb", "Belgium": "be", "Hungary": "hu",
    "Netherlands": "nl", "Italy": "it", "Azerbaijan": "az", "Singapore": "sg", "Mexico": "mx",
    "Brazil": "br", "Qatar": "qa", "Abu Dhabi": "ae", "United Arab Emirates": "ae",
    "Malaysia": "my", "Portugal": "pt", "France": "fr", "Germany": "de", "Turkey": "tr",
    "Argentina": "ar", "South Africa": "za", "Korea": "kr", "Vietnam": "vn", "Russia": "ru",
}

# Events held away from their usual country: the flag follows where the race actually is
# (2026's Bahrain Grand Prix ran at Sepang, Malaysia).
VENUE_CODES = {"Kuala Lumpur": "my"}


def build_schedule(season: int) -> pd.DataFrame:
    s = fastf1.get_event_schedule(season, include_testing=False)
    rows = []
    for e in s.itertuples():
        sessions = []
        for i in range(1, 6):
            name, utc, local = getattr(e, f"Session{i}"), getattr(e, f"Session{i}DateUtc"), getattr(e, f"Session{i}Date")
            if isinstance(name, str) and name and pd.notna(utc):
                sessions.append((name, pd.Timestamp(utc)))
        # UTC offset of the track, from any session's local time (tz-aware)
        offset = None
        loc = getattr(e, "Session1Date")
        if pd.notna(loc) and getattr(loc, "tzinfo", None) is not None:
            offset = int(loc.utcoffset().total_seconds() // 60)
        row = {
            "season": season, "round": int(e.RoundNumber), "event_name": e.EventName,
            "official_name": e.OfficialEventName, "country": e.Country, "location": e.Location,
            "country_code": VENUE_CODES.get(e.Location, COUNTRY_CODES.get(e.Country)), "event_format": e.EventFormat,
            "event_date": pd.Timestamp(e.EventDate).date(), "utc_offset_min": offset,
        }
        for i in range(5):
            name, utc = sessions[i] if i < len(sessions) else (None, None)
            row[f"session{i + 1}"] = name
            row[f"session{i + 1}_utc"] = utc.tz_localize(None) if utc is not None and utc.tzinfo else utc
        rows.append(row)
    return pd.DataFrame(rows)


def load_classification(season: int, rnd: int, kind: str) -> pd.DataFrame:
    """Official result of the race ('R') or sprint ('S') of a round."""
    session = fastf1.get_session(season, rnd, kind)
    session.load(laps=False, telemetry=False, weather=False, messages=False)
    r = session.results.copy()
    if r.empty:
        return pd.DataFrame()
    t = r["Time"].dt.total_seconds()
    winner = t[r["Position"] == 1]
    win_t = float(winner.iloc[0]) if len(winner) and pd.notna(winner.iloc[0]) else None
    return pd.DataFrame({
        "season": season, "round": rnd, "session": "race" if kind == "R" else "sprint",
        "driver": r["Abbreviation"], "number": r["DriverNumber"].astype(str),
        "full_name": r["FullName"], "first_name": r["FirstName"], "last_name": r["LastName"],
        "team": r["TeamName"], "team_color": ("#" + r["TeamColor"].fillna("8A8A8A").astype(str)).str.upper(),
        "position": r["Position"].astype("Int64"), "classified_position": r["ClassifiedPosition"].astype(str),
        "grid": r["GridPosition"].astype("Int64"), "status": r["Status"], "laps": r["Laps"].astype("Int64"),
        # winner: total race time; others: gap to the winner (NaN when lapped / retired)
        "time_s": [win_t if p == 1 else None for p in r["Position"]],
        "gap_s": [None if p == 1 or pd.isna(x) else float(x) for p, x in zip(r["Position"], t)],
        "points": r["Points"].fillna(0).astype(float),
    })


def store(con, schedule: pd.DataFrame, frames: list[pd.DataFrame]) -> None:
    """Replace the schedule, and the classifications when any were loaded."""
    # register the frames under their own names: "FROM schedule" would read the existing
    # table (catalog tables win over DataFrame lookups), so nothing new would be written
    con.register("schedule_df", schedule)
    con.execute("CREATE OR REPLACE TABLE schedule AS SELECT * FROM schedule_df")
    if frames:
        con.register("classification_df", pd.concat(frames, ignore_index=True))
        con.execute("CREATE OR REPLACE TABLE classification AS SELECT * FROM classification_df")


def main() -> None:
    ap = argparse.ArgumentParser(description="Store the season calendar and official classifications.")
    ap.add_argument("--season", type=int, required=True)
    a = ap.parse_args()
    sys.stdout.reconfigure(errors="replace")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(message)s", datefmt="%H:%M:%S")
    fastf1.Cache.configure(cache_dir=str(ingest.CACHE_DIR))
    fastf1.set_log_level("WARNING")
    logging.getLogger("fastf1").propagate = False

    schedule = build_schedule(a.season)
    now = pd.Timestamp.utcnow().tz_localize(None)
    frames, failed = [], []
    for e in schedule.itertuples():
        kinds = [("S", "Sprint"), ("R", "Race")]
        for kind, name in kinds:
            starts = [getattr(e, f"session{i}_utc") for i in range(1, 6) if getattr(e, f"session{i}") == name]
            if not starts or pd.isna(starts[0]) or starts[0] + pd.Timedelta(hours=3) > now:
                continue  # no such session, or not finished yet
            try:
                df = load_classification(a.season, e.round, kind)
                if not df.empty:
                    frames.append(df)
                    log.info("R%02d %-6s %d drivers", e.round, name.lower(), len(df))
            except Exception as exc:  # one bad session shouldn't stop the rest
                failed.append(f"R{e.round:02d} {name}: {exc}")

    con = db.connect()
    try:
        store(con, schedule, frames)
    finally:
        con.close()
    print(f"schedule: {len(schedule)} rounds; classifications: {len(frames)} sessions")
    for f in failed:
        print("  FAILED", f)


if __name__ == "__main__":
    main()
