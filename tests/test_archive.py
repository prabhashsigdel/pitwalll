r"""Raw archive (src/archive.py): FastF1 frames into data/raw.duckdb.

Usage:
    .venv\Scripts\python.exe -m pytest tests/test_archive.py -q
"""

import sys
from pathlib import Path

import duckdb
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

import archive  # noqa: E402


def test_tidy_turns_timedeltas_into_seconds_columns():
    df = pd.DataFrame({"LapTime": pd.to_timedelta([90.5, None], unit="s"), "Driver": ["ANT", None],
                       "Speed": [300, 301]})
    out = archive.tidy(df)
    assert list(out.columns) == ["LapTime_s", "Driver", "Speed"]
    assert out["LapTime_s"].iloc[0] == 90.5 and pd.isna(out["LapTime_s"].iloc[1])
    assert out["Driver"].iloc[0] == "ANT" and pd.isna(out["Driver"].iloc[1])


def test_per_driver_stacks_telemetry_with_the_driver_number():
    t = pd.DataFrame({"X": [1.0, 2.0], "Y": [3.0, 4.0], "SessionTime": pd.to_timedelta([0, 1], unit="s")})
    out = archive.per_driver({"12": t, "1": t.iloc[:1], "6": t.iloc[:0]})
    assert len(out) == 3
    assert out.groupby("DriverNumber").size().to_dict() == {"1": 1, "12": 2}
    assert "SessionTime_s" in out.columns


def test_store_replaces_a_session_and_logs_it(tmp_path):
    con = duckdb.connect(str(tmp_path / "raw.duckdb"))
    tables = {t: pd.DataFrame() for t in archive.TABLES}
    tables["raw_weather"] = pd.DataFrame({"Rainfall": [False, True], "AirTemp": [25.0, 25.6]})
    archive.store(con, 23, "Practice 2", tables)
    archive.store(con, 23, "Practice 2", tables)  # re-archiving must not duplicate
    assert con.execute("SELECT count(*), sum(Rainfall::INT) FROM raw_weather").fetchone() == (2, 1)
    assert con.execute("SELECT count(*) FROM raw_sessions").fetchone()[0] == 1
    assert con.execute("SELECT count(*) FROM information_schema.tables WHERE table_name = 'raw_laps'"
                       ).fetchone()[0] == 0  # nothing to store, no empty table


def test_a_column_empty_in_the_first_session_still_takes_values_later(tmp_path):
    con = duckdb.connect(str(tmp_path / "raw.duckdb"))
    tables = {t: pd.DataFrame() for t in archive.TABLES}
    tables["raw_results"] = archive.tidy(pd.DataFrame({"Abbreviation": ["ANT"], "RacingNumber": [None]}))
    archive.store(con, 1, "Practice 1", tables)
    tables["raw_results"] = archive.tidy(pd.DataFrame({"Abbreviation": ["ANT"], "RacingNumber": ["12"],
                                                       "NewColumn": [1.5]}))
    archive.store(con, 1, "Practice 2", tables)  # also brings a column the table doesn't have yet
    rows = con.execute("SELECT session, RacingNumber, NewColumn FROM raw_results ORDER BY session").fetchall()
    assert rows == [("Practice 1", None, None), ("Practice 2", "12", 1.5)]
