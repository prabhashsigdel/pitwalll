r"""Forecast building blocks: circuit history, neutral odds, the known-grid simulation, scoring.

Usage:
    .venv\Scripts\python.exe -m pytest tests/test_forecast.py -q
"""

import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

import forecast  # noqa: E402
import history  # noqa: E402
import openf1  # noqa: E402
import predict  # noqa: E402
from api import predictions  # noqa: E402


def hist(rows: list[tuple]) -> pd.DataFrame:
    """(season, driver, name, grid, position, status, avg_pos) rows at one circuit."""
    return pd.DataFrame(rows, columns=["season", "driver", "name", "grid", "position", "status", "avg_pos"])


def test_affinity_is_positive_for_drivers_who_beat_their_season_average_here():
    h = hist([(2024, "AAA", "A", 5, 2, "Finished", 6.0), (2025, "AAA", "A", 4, 3, "Finished", 6.0),
              (2025, "BBB", "B", 1, 9, "Finished", 3.0)])
    aff = history.affinity(h)
    assert aff["AAA"] > 0 > aff["BBB"]
    assert abs(aff["AAA"]) < 3.5  # shrunk: two visits never count in full


def test_affinity_ignores_retirements():
    h = hist([(2025, "AAA", "A", 5, None, "Retired", 6.0)])
    assert history.affinity(h).empty


def test_notable_flags_disqualifications_and_wins_from_deep_on_the_grid():
    h = hist([(2025, "AAA", "Alpha", 7, 1, "Finished", 4.0), (2025, "BBB", "Beta", 1, None, "Disqualified", 2.0)])
    texts = [n["text"] for n in history.notable(h)]
    assert "Alpha won from P7" in texts
    assert "Beta disqualified" in texts
    assert not any("Pole sitter" in t for t in texts)  # a DSQ'd pole sitter is not a separate story


def test_neutral_windows_ignore_chequered_flag_and_stewards_notes():
    rc = [{"date": "2026-11-06T15:00:00+00:00", "message": "INCIDENT NOTED - RED FLAG INFRINGEMENT"},
          {"date": "2026-11-06T15:10:00+00:00", "message": "RED FLAG"},
          {"date": "2026-11-06T15:20:00+00:00", "message": "GREEN LIGHT - PIT EXIT OPEN"},
          {"date": "2026-11-06T16:00:00+00:00", "message": "CHEQUERED FLAG"}]
    windows = openf1._neutral_windows(rc)
    assert len(windows) == 1
    assert windows[0][0] == pd.Timestamp("2026-11-06 15:10")


def test_neutral_odds_use_only_earlier_races_and_shrink_to_the_field():
    con = duckdb.connect(":memory:")
    s = pd.DataFrame({"season": [2025, 2025, 2026, 2026], "round": [1, 2, 1, 5],
                      "circuit_name": ["Here", "There", "There", "Here"], "total_laps": [50] * 4,
                      "had_sc": [True, False, False, True], "had_vsc": [False] * 4,
                      "had_red": [False] * 4, "had_lap1_sc": [False] * 4})
    con.execute("CREATE TABLE sc_race_summary AS SELECT * FROM s")
    odds = forecast.neutral_odds(con, 5, "Here")  # round 5 itself must not count
    assert odds["visits"] == 1
    assert 1 / 3 < odds["p_sc"] < 1.0


def test_known_grid_is_used_as_is_instead_of_simulating_qualifying():
    drivers = ["AAA", "BBB", "CCC"]
    gap = pd.Series([0.0, 0.1, 0.2], index=drivers)
    dnf = pd.Series([0.0, 0.0, 0.0], index=drivers)
    q, grid, finish = predict.simulate(gap, gap, dnf, 0.0, 50, 200, np.random.default_rng(1),
                                       known_grid=np.array([3, 1, 2]))
    assert (grid == [3, 1, 2]).all()
    assert finish.shape == (200, 3)


def test_score_counts_favourite_podium_and_finish_error():
    rows = pd.DataFrame({"driver": ["AAA", "BBB", "CCC", "DDD"], "win": [0.5, 0.3, 0.15, 0.05],
                         "exp_pos": [1.5, 2.0, 3.5, 4.0]})
    actual = pd.DataFrame({"actual": ["1", "2", "DNF", "3"], "actual_pos": [1, 2, None, 3]},
                          index=["AAA", "BBB", "CCC", "DDD"])
    sc = predictions._score(rows, actual)
    assert sc.favourite == "AAA" and sc.favourite_won
    assert sc.podium_hits == 2  # predicted AAA, BBB, CCC; podium AAA, BBB, DDD
    assert sc.mae == (0.5 + 0.0 + 1.0) / 3


def test_one_stray_rain_reading_does_not_make_a_slick_session_wet():
    # Abu Dhabi 2026 FP2: 1 of 84 weather samples flagged rain, everyone on slicks
    assert not openf1.session_is_wet([False] * 83 + [True], ["SOFT", "MEDIUM", "HARD"])


def test_session_is_wet_when_rain_persists_or_wet_tyres_are_used():
    assert openf1.session_is_wet([False] * 8 + [True] * 2, ["SOFT"])
    assert openf1.session_is_wet([False] * 84, ["SOFT", "INTERMEDIATE"])
    assert openf1.session_is_wet([], ["WET"])
    assert not openf1.session_is_wet([], ["SOFT", None])
