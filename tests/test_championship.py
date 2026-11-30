"""championship.store: re-running the script must write the new rows, not re-read the old table.

Usage:
    .venv\Scripts\python.exe -m pytest tests/test_championship.py -q
"""

import sys
from pathlib import Path

import duckdb
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

import championship  # noqa: E402


def classification(rnd: int, drivers: list[str]) -> pd.DataFrame:
    return pd.DataFrame({"season": 2026, "round": rnd, "kind": "R", "driver": drivers,
                         "position": range(1, len(drivers) + 1)})


def test_store_replaces_existing_tables_with_new_rows():
    con = duckdb.connect(":memory:")
    old_schedule = pd.DataFrame({"season": [2026], "round": [1], "event_name": ["Australian Grand Prix"]})
    championship.store(con, old_schedule, [classification(1, ["RUS", "ANT"])])

    new_schedule = pd.DataFrame({"season": [2026, 2026], "round": [1, 2], "event_name": ["Australian Grand Prix", "Chinese Grand Prix"]})
    championship.store(con, new_schedule, [classification(1, ["RUS", "ANT"]), classification(2, ["ANT", "RUS", "HAM"])])

    assert con.execute("SELECT count(*) FROM schedule").fetchone()[0] == 2
    rows = con.execute("SELECT round, count(*) FROM classification GROUP BY round ORDER BY round").fetchall()
    assert rows == [(1, 2), (2, 3)]


def test_store_without_classifications_keeps_the_old_ones():
    con = duckdb.connect(":memory:")
    schedule = pd.DataFrame({"season": [2026], "round": [1], "event_name": ["Australian Grand Prix"]})
    championship.store(con, schedule, [classification(1, ["RUS"])])
    championship.store(con, schedule, [])
    assert con.execute("SELECT count(*) FROM classification").fetchone()[0] == 1
