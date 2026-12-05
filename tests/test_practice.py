r"""Practice laps and weather into the database (src/practice.py, openf1.practice_weather).

Usage:
    .venv\Scripts\python.exe -m pytest tests/test_practice.py -q
"""

import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

import db  # noqa: E402
import openf1  # noqa: E402
import practice  # noqa: E402


def test_fastf1_weather_keeps_every_sample_with_its_session():
    w = pd.DataFrame({"Time": pd.to_timedelta([0, 60, 4557.38], unit="s"), "AirTemp": [25.0, 25.1, 25.6],
                      "TrackTemp": [30.0, 29.8, 29.2], "Humidity": [60.0, 61.0, 61.8], "Pressure": [1015.0] * 3,
                      "Rainfall": [False, False, True], "WindDirection": [200, 210, 212], "WindSpeed": [1.5, 1.6, 1.8]})
    out = practice.fastf1_weather(w, "Practice 2")
    assert list(out.columns) == practice.WEATHER_COLUMNS
    assert out["session"].eq("Practice 2").all()
    assert out["rainfall"].tolist() == [False, False, True]
    assert out["session_time_s"].tolist() == [0.0, 60.0, 4557.4]


def test_openf1_practice_weather_is_timed_from_the_first_sample(monkeypatch):
    rows = [{"date": "2026-12-04T13:00:30+00:00", "air_temperature": 25.0, "track_temperature": 30.0,
             "humidity": 60, "pressure": 1015, "rainfall": 0, "wind_direction": 200, "wind_speed": 1.5},
            {"date": "2026-12-04T13:01:30+00:00", "air_temperature": 25.2, "track_temperature": 29.9,
             "humidity": 61, "pressure": 1015, "rainfall": 1, "wind_direction": 210, "wind_speed": 1.7}]
    monkeypatch.setattr(openf1, "get", lambda path: rows if path == "weather?session_key=7" else [])
    out = openf1.practice_weather({"Practice 2": 7, "Qualifying": 8})
    assert out["session"].tolist() == ["Practice 2", "Practice 2"]
    assert out["session_time_s"].tolist() == [0.0, 60.0]
    assert out["rainfall"].tolist() == [False, True]


def test_store_replaces_a_rounds_laps_and_weather(tmp_path, monkeypatch):
    connect = db.connect
    monkeypatch.setattr(practice.db, "connect", lambda: connect(tmp_path / "t.duckdb"))
    laps = pd.DataFrame([{c: None for c in practice.COLUMNS} | {"session": "Practice 1", "driver": "ANT",
                                                                  "lap_duration": 85.0, "wet": False}])
    weather = pd.DataFrame([{c: None for c in practice.WEATHER_COLUMNS} | {"session": "Practice 1",
                                                                           "session_time_s": 0.0, "rainfall": True}])
    practice.store(23, laps, weather)
    practice.store(23, laps, weather)  # re-running must not duplicate
    con = connect(tmp_path / "t.duckdb")
    assert con.execute("SELECT count(*) FROM practice_laps WHERE round = 23").fetchone()[0] == 1
    assert con.execute("SELECT count(*) FROM practice_weather WHERE round = 23 AND rainfall").fetchone()[0] == 1
