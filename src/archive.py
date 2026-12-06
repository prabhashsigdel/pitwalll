"""Everything FastF1 gives for every 2026 session into data/raw.duckdb, for later analysis.

Usage:
    python src/archive.py                    # every session that has run and isn't archived yet
    python src/archive.py --rounds 20-23     # only these rounds
    python src/archive.py --round 23 --force # re-archive a round (replaces its rows)

Unlike data/f1.duckdb (small, committed, deployed), this file is local only and large: it holds
every lap unfiltered, car telemetry (speed, RPM, gear, throttle, brake, DRS) and car positions
(X/Y/Z) at full rate, weather, race control messages, track and session status, and results.
Needs the F1 sign-in for recent sessions: python -m fastf1 auth f1tv --authenticate.

Tables (all keyed by season, round, session):
    raw_sessions        one row per archived session (doubles as the "already done" list)
    raw_results, raw_laps, raw_weather, raw_race_control, raw_track_status,
    raw_session_status, raw_car_data, raw_position
"""

import argparse
import sys
from datetime import datetime, timezone

import duckdb
import pandas as pd

import db

SEASON = 2026
RAW_PATH = db.PROJECT_ROOT / "data" / "raw.duckdb"
TABLES = ["raw_results", "raw_laps", "raw_weather", "raw_race_control", "raw_track_status",
          "raw_session_status", "raw_car_data", "raw_position"]


def tidy(df: pd.DataFrame | None) -> pd.DataFrame:
    """A FastF1 frame as plain columns DuckDB stores well: timedeltas become seconds
    (column name + '_s'), lowercase snake-ish names, mixed objects as text."""
    if df is None or len(df) == 0:
        return pd.DataFrame()
    out = {}
    for col in df.columns:
        s = df[col]
        name = str(col)
        if pd.api.types.is_timedelta64_dtype(s):
            out[f"{name}_s"] = s.dt.total_seconds()
        elif s.dtype == object:  # pandas' string dtype stays VARCHAR even when every value is missing
            out[name] = s.map(lambda v: None if v is None or (isinstance(v, float) and pd.isna(v)) else str(v)
                              ).astype("string")
        else:
            out[name] = s
    return pd.DataFrame(out).reset_index(drop=True)


def per_driver(data: dict | None) -> pd.DataFrame:
    """FastF1's {driver number: telemetry} dict as one frame with a DriverNumber column."""
    if not data:
        return pd.DataFrame()
    return pd.concat([tidy(t).assign(DriverNumber=str(n)) for n, t in data.items() if len(t)],
                     ignore_index=True)


def collect(session) -> dict[str, pd.DataFrame]:
    """Every table's rows for one loaded FastF1 session (empty frames for what it lacks)."""
    def safe(get):
        try:
            return get()
        except Exception:  # FastF1 raises when a part wasn't loadable (e.g. no position feed)
            return None
    return {
        "raw_results": tidy(safe(lambda: session.results)),
        "raw_laps": tidy(safe(lambda: session.laps)),
        "raw_weather": tidy(safe(lambda: session.weather_data)),
        "raw_race_control": tidy(safe(lambda: session.race_control_messages)),
        "raw_track_status": tidy(safe(lambda: session.track_status)),
        "raw_session_status": tidy(safe(lambda: session.session_status)),
        "raw_car_data": per_driver(safe(lambda: session.car_data)),
        "raw_position": per_driver(safe(lambda: session.pos_data)),
    }


def add_new_columns(con: duckdb.DuckDBPyConnection, table: str, rows: pd.DataFrame) -> None:
    """Add the columns rows has that table doesn't (FastF1 adds fields between sessions)."""
    have = {r[0] for r in con.execute("SELECT column_name FROM information_schema.columns WHERE table_name = ?",
                                      [table]).fetchall()}
    for col, dtype, *_ in con.execute("DESCRIBE SELECT * FROM rows").fetchall():
        if col not in have:
            con.execute(f'ALTER TABLE {table} ADD COLUMN "{col}" {"VARCHAR" if dtype == "NULL" else dtype}')


def store(con: duckdb.DuckDBPyConnection, rnd: int, name: str, tables: dict[str, pd.DataFrame]) -> None:
    """Replace one session's rows in every table, all in one transaction."""
    con.execute("""CREATE TABLE IF NOT EXISTS raw_sessions (season INTEGER, round INTEGER, session VARCHAR,
                   archived_at TIMESTAMP, rows_by_table VARCHAR)""")
    con.execute("BEGIN")
    try:
        for table, df in tables.items():
            exists = con.execute("SELECT count(*) FROM information_schema.tables WHERE table_name = ?",
                                 [table]).fetchone()[0]
            if exists:
                con.execute(f"DELETE FROM {table} WHERE season = ? AND round = ? AND session = ?",
                            [SEASON, rnd, name])
            if df.empty:
                continue
            rows = df.assign(season=SEASON, round=rnd, session=name)
            if exists:
                add_new_columns(con, table, rows)
                con.execute(f"INSERT INTO {table} BY NAME SELECT * FROM rows")
            else:
                con.execute(f"CREATE TABLE {table} AS SELECT * FROM rows")
        con.execute("DELETE FROM raw_sessions WHERE season = ? AND round = ? AND session = ?", [SEASON, rnd, name])
        counts = ", ".join(f"{t.removeprefix('raw_')}={len(d)}" for t, d in tables.items())
        con.execute("INSERT INTO raw_sessions VALUES (?, ?, ?, ?, ?)",
                    [SEASON, rnd, name, datetime.now(timezone.utc).replace(tzinfo=None), counts])
        con.execute("COMMIT")
    except Exception:
        con.execute("ROLLBACK")
        raise


def sessions_to_do(con, rounds: list[int], force: bool) -> list[tuple[int, str]]:
    """(round, session name) for sessions that have started and aren't archived (all, with force)."""
    sched = duckdb.connect(str(db.DB_PATH), read_only=True)
    try:
        rows = sched.execute(f"SELECT * FROM schedule WHERE season = ? AND round IN ({','.join('?' * len(rounds))})",
                             [SEASON, *rounds]).df()
    finally:
        sched.close()
    has_log = con.execute("SELECT count(*) FROM information_schema.tables WHERE table_name = 'raw_sessions'"
                          ).fetchone()[0]
    done = set() if force or not has_log else set(
        con.execute("SELECT round, session FROM raw_sessions WHERE season = ?", [SEASON]).fetchall())
    now = pd.Timestamp.now(tz="UTC").tz_localize(None)
    todo = []
    for _, r in rows.sort_values("round").iterrows():
        for i in range(1, 6):
            name, start = r.get(f"session{i}"), r.get(f"session{i}_utc")
            if isinstance(name, str) and pd.notna(start) and pd.Timestamp(start) < now \
                    and (int(r["round"]), name) not in done:
                todo.append((int(r["round"]), name))
    return todo


def main() -> int:
    sys.stdout.reconfigure(errors="replace")
    ap = argparse.ArgumentParser(description="Archive every FastF1 session of the season")
    ap.add_argument("--round", type=int)
    ap.add_argument("--rounds", metavar="FIRST-LAST")
    ap.add_argument("--force", action="store_true", help="re-archive sessions already stored")
    a = ap.parse_args()
    if a.rounds:
        first, _, last = a.rounds.partition("-")
        rounds = list(range(int(first), int(last or first) + 1))
    else:
        rounds = [a.round] if a.round else list(range(1, 25))

    import fastf1
    fastf1.Cache.configure(cache_dir=str(db.PROJECT_ROOT / "cache"))
    fastf1.set_log_level("ERROR")
    con = duckdb.connect(str(RAW_PATH))
    failed = 0
    try:
        todo = sessions_to_do(con, rounds, a.force)
        print(f"{len(todo)} session(s) to archive")
        for rnd, name in todo:
            try:
                s = fastf1.get_session(SEASON, rnd, name)
                s.load(laps=True, telemetry=True, weather=True, messages=True)
                tables = collect(s)
            except Exception as exc:  # not published yet, or sign-in expired: keep going
                failed += 1
                print(f"R{rnd:02d} {name}: FAILED, {type(exc).__name__}: {exc}", flush=True)
                continue
            if tables["raw_laps"].empty and tables["raw_results"].empty:
                failed += 1
                print(f"R{rnd:02d} {name}: no data yet", flush=True)
                continue
            try:
                store(con, rnd, name, tables)
            except duckdb.Error as exc:  # one session's odd data must not stop the season
                failed += 1
                print(f"R{rnd:02d} {name}: STORE FAILED, {type(exc).__name__}: {exc}", flush=True)
                continue
            print(f"R{rnd:02d} {name}: laps {len(tables['raw_laps'])}, car {len(tables['raw_car_data'])}, "
                  f"pos {len(tables['raw_position'])}", flush=True)
    finally:
        con.close()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
