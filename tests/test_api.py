"""API tests: every endpoint for rounds 11 and 19, numbers checked against the database.

Usage:
    .venv\\Scripts\\python.exe -m pytest tests/test_api.py -q

Reads data/f1.duckdb read-only (needs the pipeline to have been run).
"""

import sys
from pathlib import Path

import duckdb
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "src"))

import queries  # noqa: E402
import traffic as traffic_mod  # noqa: E402
from api import cache, security  # noqa: E402
from api.main import app  # noqa: E402

ROUNDS = [11, 19]
SEASON = queries.SEASON
LETTER = {"SOFT": "S", "MEDIUM": "M", "HARD": "H", "INTERMEDIATE": "I", "WET": "W"}


@pytest.fixture(scope="module")
def client() -> TestClient:
    security.LIMITER.enabled = False  # the suite runs far more simulations than a visitor would
    return TestClient(app)


def sql(query: str, *params):
    """Rows straight from the database (independent of the API code)."""
    with queries.read_only() as con:
        return con.execute(query, list(params)).fetchall()


# ---------------------------------------------------------------------------
# meta / races
# ---------------------------------------------------------------------------
def test_meta_matches_races_table(client):
    body = client.get("/api/meta").json()
    rounds = [r for (r,) in sql("SELECT round FROM races WHERE season = ? ORDER BY round", SEASON)]
    assert body["season"] == SEASON
    assert body["races_loaded"] == len(rounds)
    assert body["last_race"]["round"] == rounds[-1]


def test_races_list_matches_race_effects(client):
    body = client.get("/api/races").json()
    eff = {r: (rel, src) for r, rel, src in sql(
        "SELECT round, is_reliable, fuel_source FROM race_effects WHERE season = ?", SEASON)}
    assert [r["round"] for r in body] == sorted(eff)
    for r in body:
        assert (r["is_reliable"], r["fuel_source"]) == eff[r["round"]]
        assert len(r["date"]) == 10  # YYYY-MM-DD
    by_round = {r["round"]: r for r in body}
    assert by_round[19]["red_flag_laps"] == [45]
    assert by_round[11]["red_flag_laps"] == []


def test_unknown_round_is_404(client):
    r = client.get("/api/races/99")
    assert r.status_code == 404
    assert "isn't loaded" in r.json()["detail"]


# ---------------------------------------------------------------------------
# race header
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("rnd", ROUNDS)
def test_header_matches_database(client, rnd):
    h = client.get(f"/api/races/{rnd}").json()
    fuel, src, own, r2, n_laps, reliable = sql(
        "SELECT fuel_track_effect_per_lap, fuel_source, fuel_estimated, r_squared, n_laps, is_reliable "
        "FROM race_effects WHERE season = ? AND round = ?", SEASON, rnd)[0]
    winner, seq = sql("SELECT driver, compound_sequence FROM strategies "
                      "WHERE season = ? AND round = ? AND finish_position = 1", SEASON, rnd)[0]
    (n_drivers,) = sql("SELECT count(*) FROM driver_baselines WHERE season = ? AND round = ?", SEASON, rnd)[0]
    t_min, t_max = sql("SELECT min(track_temp), max(track_temp) FROM weather "
                       "WHERE season = ? AND round = ?", SEASON, rnd)[0]

    assert h["fuel"]["value"] == pytest.approx(fuel)
    assert h["fuel"]["source"] == src
    if src == "fixed":
        assert h["fuel"]["own_estimate"] == pytest.approx(own)
    assert h["r_squared"] == pytest.approx(r2)
    assert h["clean_laps"] == n_laps
    assert h["is_reliable"] == reliable
    assert h["winner"]["code"] == winner
    assert h["winner"]["compound_sequence"] == seq
    assert h["drivers_in_model"] == n_drivers
    for temp in h["track_temp"].values():
        assert t_min <= temp <= t_max


# ---------------------------------------------------------------------------
# strategies
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("rnd", ROUNDS)
def test_strategies_match_database(client, rnd):
    body = client.get(f"/api/races/{rnd}/strategies").json()
    db_rows = {d: (pos, stops, seq, lengths, fin) for d, pos, stops, seq, lengths, fin in sql(
        "SELECT driver, finish_position, n_stops, compound_sequence, stint_lengths, finished "
        "FROM strategies WHERE season = ? AND round = ?", SEASON, rnd)}
    drivers = body["drivers"]
    assert {d["code"] for d in drivers} == set(db_rows)

    # Official order: finishers by position, then every DNF.
    finished = [d for d in drivers if d["status"] == "finished"]
    assert [d["position"] for d in finished] == sorted(db_rows[d["code"]][0] for d in finished)
    assert all(d["status"] == "DNF" for d in drivers[len(finished):])

    for d in drivers:
        pos, stops, seq, lengths, fin = db_rows[d["code"]]
        assert d["stops"] == stops
        assert (d["status"] == "finished") == fin
        assert "-".join(LETTER.get(s["compound"], "?") for s in d["stints"]) == seq
        assert "-".join(str(s["end_lap"] - s["start_lap"] + 1) for s in d["stints"]) == lengths


def test_round19_red_flag_tyre_change_is_marked(client):
    ver = next(d for d in client.get("/api/races/19/strategies").json()["drivers"] if d["code"] == "VER")
    assert ver["stops"] == 1
    assert [s["red_flag_change"] for s in ver["stints"]] == [False, False, True]
    assert ver["stints"][1]["end_lap"] == 45


# ---------------------------------------------------------------------------
# deg
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("rnd", ROUNDS)
def test_deg_matches_tyre_deg_table(client, rnd):
    body = client.get(f"/api/races/{rnd}/deg").json()
    rows = {c: (d, lo, hi, n) for c, d, lo, hi, n in sql(
        "SELECT compound, deg_per_lap, ci_low, ci_high, n_laps FROM tyre_deg "
        "WHERE season = ? AND round = ?", SEASON, rnd)}
    for c in body["compounds"]:
        if c["compound"] not in rows:
            assert c["deg_per_lap"] is None
            continue
        d, lo, hi, n = rows[c["compound"]]
        if d is None:
            assert c["deg_per_lap"] is None
            continue
        assert c["deg_per_lap"] == pytest.approx(d)
        assert (c["ci_low"], c["ci_high"]) == (pytest.approx(lo), pytest.approx(hi))
        assert c["n_laps"] == n
        # the fitted line's slope is the stored deg
        line = c["line"]
        slope = (line["y_end"] - line["y_start"]) / (line["x_end"] - line["x_start"])
        assert slope == pytest.approx(d)
    # one point per clean lap the field model used
    (n_clean,) = sql("SELECT n_laps FROM race_effects WHERE season = ? AND round = ?", SEASON, rnd)[0]
    assert len(body["points"]) == n_clean


# ---------------------------------------------------------------------------
# battles
# ---------------------------------------------------------------------------
ALL = "hide_sc=false&hide_teammates=false&hide_early=false&hide_outliers=false"


@pytest.mark.parametrize("rnd", ROUNDS)
def test_battles_counts_and_filters(client, rnd):
    (n_all,) = sql("SELECT count(*) FROM battles WHERE season = ? AND round = ?", SEASON, rnd)[0]
    (n_filtered,) = sql("SELECT count(*) FROM battles WHERE season = ? AND round = ? AND NOT sc_vsc_in_window "
                        "AND NOT teammates AND NOT early_stop", SEASON, rnd)[0]
    everything = client.get(f"/api/races/{rnd}/battles?{ALL}").json()
    keep_outliers = client.get(f"/api/races/{rnd}/battles?hide_outliers=false").json()
    default = client.get(f"/api/races/{rnd}/battles").json()
    assert everything["total"] == n_all and len(everything["battles"]) == n_all
    assert len(keep_outliers["battles"]) == n_filtered
    assert len(default["battles"]) == sum(not b["outlier"] for b in keep_outliers["battles"])
    assert not any(b["sc_window"] or b["teammates"] or b["early_stop"] or b["outlier"] for b in default["battles"])


@pytest.mark.parametrize("rnd", ROUNDS)
def test_outlier_flags(client, rnd):
    battles = client.get(f"/api/races/{rnd}/battles?{ALL}").json()["battles"]
    retired = {d for (d,) in sql("SELECT driver FROM race_results WHERE season = ? AND round = ? "
                                 "AND status NOT IN ('Finished', 'Lapped')", SEASON, rnd)}
    for b in battles:
        assert b["outlier"] == (b["outlier_reason"] is not None)
        if b["gained"] is not None and abs(b["gained"]) > 30:
            assert b["outlier"] and "over 30s" in b["outlier_reason"]
        for drv in (b["attacker"], b["defender"]):
            if f"{drv} retired" in (b["outlier_reason"] or ""):
                assert drv in retired


@pytest.mark.parametrize("rnd", ROUNDS)
def test_battles_judged_first_and_previous_stop(client, rnd):
    battles = client.get(f"/api/races/{rnd}/battles?{ALL}").json()["battles"]
    unjudged = [b["result"] == "Not judged" for b in battles]
    assert unjudged == sorted(unjudged), "a Not judged battle sits above a judged one"
    for b in battles:
        prev = b["defender_prev_pit_lap"]
        assert prev is None or prev < b["attacker_pit_lap"]


def test_round19_has_retirement_outliers(client):
    battles = client.get(f"/api/races/19/battles?{ALL}").json()["battles"]
    assert any("retired" in (b["outlier_reason"] or "") for b in battles)


@pytest.mark.parametrize("rnd", ROUNDS)
def test_battle_numbers_match_database(client, rnd):
    body = client.get(f"/api/races/{rnd}/battles?{ALL}").json()
    db_rows = sql("SELECT a_driver, b_driver, a_in_lap, gap_change, pit_loss_diff, expected_tyre_gain, "
                  "car_pace_gain, unexplained FROM battles WHERE season = ? AND round = ?", SEASON, rnd)
    by_key = {(a, b, lap): rest for a, b, lap, *rest in db_rows}
    for b in body["battles"]:
        gained, pit, tyre, pace, unexp = by_key[(b["attacker"], b["defender"], b["attacker_pit_lap"])]
        assert b["gained"] == pytest.approx(gained, nan_ok=True) or (b["gained"] is None and gained is None)
        assert b["tone"] in {"good", "bad", "neutral"}
        if all(v is not None for v in (pit, tyre, pace, unexp)):
            bd = b["breakdown"]
            assert (bd["pit_loss"], bd["tyre_gain"], bd["car_pace"], bd["unexplained"]) == (
                pytest.approx(pit), pytest.approx(tyre), pytest.approx(pace), pytest.approx(unexp))
            assert bd["total"] == pytest.approx(pit + tyre + pace + unexp)


# ---------------------------------------------------------------------------
# traffic
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("rnd", ROUNDS)
def test_traffic_matches_traffic_module(client, rnd):
    (driver,) = sql("SELECT driver FROM strategies WHERE season = ? AND round = ? AND finish_position = 3",
                    SEASON, rnd)[0]
    body = client.get(f"/api/races/{rnd}/traffic?driver={driver}").json()
    direct = traffic_mod.traffic_cost(rnd, driver)
    assert body["total_lost"] == pytest.approx(direct["total_lost"])
    assert body["uncertainty"] == pytest.approx(direct["uncertainty"])
    assert [u["lap"] for u in body["per_lap"]] == direct["laps_used"]
    clear = direct["total_lost"] > 0 and direct["total_lost"] > direct["uncertainty"]
    assert body["actual_pos"] == direct["actual_pos"]
    assert body["new_pos"] == (direct["new_pos"] if clear else direct["actual_pos"])


@pytest.mark.parametrize("rnd", ROUNDS)
def test_traffic_noise_never_moves_the_finish(client, rnd):
    """A loss inside the model's uncertainty (or a gain) doesn't re-rank anyone."""
    for (driver,) in sql("SELECT driver FROM strategies WHERE season = ? AND round = ? AND finished", SEASON, rnd):
        body = client.get(f"/api/races/{rnd}/traffic?driver={driver}").json()
        if "total_lost" not in body:
            continue  # a readable refusal (no comparable laps)
        if not (body["total_lost"] > 0 and body["total_lost"] > body["uncertainty"]):
            assert body["new_pos"] == body["actual_pos"], driver


def test_traffic_unknown_driver_is_readable_422(client):
    r = client.get("/api/races/11/traffic?driver=ZZZ")
    assert r.status_code == 422
    assert "ZZZ" in r.json()["detail"]


# ---------------------------------------------------------------------------
# what-if
# ---------------------------------------------------------------------------
def test_whatif_round11_ham_is_minus_10_5(client):
    r = client.post("/api/sim/whatif", json={"round": 11, "driver": "HAM", "stints": [
        {"compound": "MEDIUM", "laps": 25}, {"compound": "HARD", "laps": 25}, {"compound": "SOFT", "laps": 20}]})
    assert r.status_code == 200
    body = r.json()
    assert round(body["delta"], 1) == -10.5
    order = body["finishing_order"]
    assert [o["position"] for o in order] == list(range(1, len(order) + 1))
    assert next(o for o in order if o["whatif"])["position"] == body["pred_pos"]


def test_whatif_round16_is_a_readable_refusal(client):
    r = client.post("/api/sim/whatif", json={"round": 16, "driver": "HAM", "stints": [
        {"compound": "M", "laps": 20}, {"compound": "H", "laps": 35}]})
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert isinstance(detail, str) and "unreliable" in detail


def test_whatif_rule_break_is_readable_422(client):
    r = client.post("/api/sim/whatif", json={"round": 11, "driver": "HAM", "stints": [
        {"compound": "M", "laps": 10}, {"compound": "H", "laps": 10}]})
    assert r.status_code == 422
    assert "laps" in r.json()["detail"]


def test_whatif_rejoins_rival_and_real_places(client):
    body = client.post("/api/sim/whatif", json={"round": 11, "driver": "HAM", "stints": [
        {"compound": "MEDIUM", "laps": 25}, {"compound": "HARD", "laps": 25}, {"compound": "SOFT", "laps": 20}]}).json()
    assert [j["stop_lap"] for j in body["rejoins"]] == [25, 50]
    for j in body["rejoins"]:
        assert 1 <= j["position"] <= len(body["finishing_order"])
        assert (j["ahead"] is None) == (j["gap_ahead_s"] is None)
        assert j["gap_ahead_s"] is None or j["gap_ahead_s"] >= 0
    official = dict(sql("SELECT driver, position FROM race_results WHERE season = ? AND round = 11", SEASON))
    for o in body["finishing_order"]:
        assert o["actual_position"] == official[o["driver"]]
    assert body["rival"] in official and body["rival"] != "HAM"
    gaps = body["rival_gap"]
    assert gaps and gaps[-1]["whatif"] - gaps[-1]["real"] == pytest.approx(body["per_lap"][-1]["cumulative"])


@pytest.mark.parametrize("rnd", ROUNDS)
def test_whatif_order_leaves_out_non_starters(client, rnd):
    driver = next(d for d in client.get(f"/api/sim/options/{rnd}").json()["drivers"] if d["simulable"])
    body = client.post("/api/sim/whatif", json={"round": rnd, "driver": driver["code"], "stints": driver["real_plan"]}).json()
    started = {d for (d,) in sql("SELECT driver FROM race_results WHERE season = ? AND round = ? AND laps > 0", SEASON, rnd)}
    assert {o["driver"] for o in body["finishing_order"]} == started


@pytest.mark.parametrize("rnd", ROUNDS)
def test_sim_options_use_official_places_and_neutral_laps(client, rnd):
    body = client.get(f"/api/sim/options/{rnd}").json()
    official = dict(sql("SELECT driver, position FROM race_results WHERE season = ? AND round = ?", SEASON, rnd))
    places = [d["position"] for d in body["drivers"]]
    assert places == sorted(places)
    assert all(d["position"] == official[d["code"]] for d in body["drivers"])
    assert all(n["kind"] in {"sc", "vsc"} and 1 <= n["lap"] <= body["total_laps"] for n in body["neutral_laps"])


@pytest.mark.parametrize("rnd", ROUNDS)
def test_best_plan_is_what_the_whatif_says(client, rnd):
    """The search's delta is exactly what running its plan through /whatif gives (red flag
    races included), and the plan follows the rules."""
    driver = next(d for d in client.get(f"/api/sim/options/{rnd}").json()["drivers"] if d["simulable"])
    best = client.get(f"/api/sim/best/{rnd}/{driver['code']}").json()
    assert sum(s["laps"] for s in best["plan"]) == driver["laps"]
    assert len({s["compound"] for s in best["plan"]}) >= 2
    run = client.post("/api/sim/whatif", json={"round": rnd, "driver": driver["code"], "stints": best["plan"]}).json()
    assert run["delta"] == pytest.approx(best["delta"], abs=1e-6)


def test_best_plan_refusals_are_readable(client):
    assert client.get("/api/sim/best/16/HAM").status_code == 422  # unreliable race
    r = client.get("/api/sim/best/11/H4M")
    assert r.status_code == 422 and "driver" in r.json()["detail"]
    r = client.get("/api/sim/best/11/ZZZ")  # well formed, but not in the race: refused before any search
    assert r.status_code == 422 and "ZZZ has no laps" in r.json()["detail"]


def test_bad_body_is_readable_422(client):
    r = client.post("/api/sim/whatif", json={"round": 11, "driver": "HAM", "stints": [{"compound": "M"}]})
    assert r.status_code == 422
    assert isinstance(r.json()["detail"], str)


# ---------------------------------------------------------------------------
# season: schedule, results, standings
# ---------------------------------------------------------------------------
def test_schedule_matches_schedule_table(client):
    r = client.get("/api/schedule")
    assert r.status_code == 200
    body = r.json()
    rounds = [n for (n,) in sql("SELECT round FROM schedule WHERE season = ? ORDER BY round", SEASON)]
    assert body["season"] == SEASON
    assert [x["round"] for x in body["rounds"]] == rounds
    assert all(x["status"] in {"past", "current", "upcoming"} for x in body["rounds"])
    for x in body["rounds"]:
        assert x["sessions"] == sorted(x["sessions"], key=lambda s: s["utc"])


def test_results_winners_match_classification(client):
    r = client.get("/api/results")
    assert r.status_code == 200
    winners = dict(sql("SELECT round, driver FROM classification "
                       "WHERE season = ? AND session = 'race' AND position = 1", SEASON))
    body = r.json()
    assert [x["round"] for x in body] == sorted(winners)
    for x in body:
        assert x["winner"]["code"] == winners[x["round"]]


def test_race_result_classification_and_sprint(client):
    sprint_rounds = {n for (n,) in sql("SELECT DISTINCT round FROM classification "
                                       "WHERE season = ? AND session = 'sprint'", SEASON)}
    for rnd in ROUNDS:
        r = client.get(f"/api/results/{rnd}")
        assert r.status_code == 200
        body = r.json()
        (n,) = sql("SELECT count(*) FROM classification WHERE season = ? AND round = ? AND session = 'race'",
                   SEASON, rnd)[0]
        assert len(body["race"]) == n
        assert body["race"][0]["position"] == 1
        assert (body["sprint"] is not None) == (rnd in sprint_rounds)


def test_race_result_unknown_round_is_404(client):
    r = client.get("/api/results/99")
    assert r.status_code == 404
    assert "99" in r.json()["detail"]


def test_standings_points_match_classification(client):
    r = client.get("/api/standings")
    assert r.status_code == 200
    body = r.json()
    points = dict(sql("SELECT driver, sum(points) FROM classification WHERE season = ? GROUP BY driver", SEASON))
    drivers = body["drivers"]
    assert {d["code"] for d in drivers} == set(points)
    assert [d["position"] for d in drivers] == list(range(1, len(drivers) + 1))
    assert [d["points"] for d in drivers] == sorted((d["points"] for d in drivers), reverse=True)
    for d in drivers:
        assert d["points"] == pytest.approx(points[d["code"]])
    assert sum(t["points"] for t in body["constructors"]) == pytest.approx(sum(points.values()))


def test_season_stats_match_tables(client):
    r = client.get("/api/season/stats")
    assert r.status_code == 200
    body = r.json()
    [(races, laps, gained)] = sql(
        "SELECT count(DISTINCT round), sum(laps), sum(CASE WHEN grid > 0 AND position IS NOT NULL AND grid > position"
        " THEN grid - position ELSE 0 END) FROM classification WHERE season = ? AND session = 'race'", SEASON)
    [(stops,)] = sql("SELECT sum(n_stops) FROM strategies WHERE season = ?", SEASON)
    assert body == {"season": SEASON, "races": races, "laps": laps, "pit_stops": stops, "places_gained": gained}


@pytest.mark.parametrize("path", ["/api/schedule", "/api/results", "/api/results/11", "/api/standings", "/api/season/stats"])
def test_season_without_championship_tables_is_a_readable_503(client, monkeypatch, path):
    real = cache.tables()
    stripped = {k: v for k, v in real.items() if k not in ("schedule", "classification")}
    monkeypatch.setattr(cache, "tables", lambda: stripped)
    r = client.get(path)
    assert r.status_code == 503
    assert "championship.py" in r.json()["detail"]


# ---------------------------------------------------------------------------
# colours, CORS, busy database
# ---------------------------------------------------------------------------
def test_every_team_colour_is_readable_on_the_surface(client):
    for d in client.get("/api/races/19/strategies").json()["drivers"]:
        assert queries.contrast(d["team"]["colour"], queries.SURFACE) >= 3.0


def test_cors_allows_the_vite_dev_server(client):
    r = client.get("/api/meta", headers={"Origin": "http://localhost:5173"})
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_busy_database_is_a_readable_503(client, monkeypatch):
    def busy():
        raise duckdb.IOException("Could not set lock on file")
    monkeypatch.setattr(queries, "load_all", busy)
    monkeypatch.setitem(cache._state, "sig", None)  # force a reload
    r = client.get("/api/meta")
    assert r.status_code == 503
    assert "busy" in r.json()["detail"]


# ---------------------------------------------------------------------------
# replay
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("rnd", ROUNDS)
def test_replay_matches_laps_table(client, rnd):
    body = client.get(f"/api/races/{rnd}/replay").json()
    (total,) = sql("SELECT max(lap_number) FROM laps WHERE season = ? AND round = ?", SEASON, rnd)[0]
    assert body["total_laps"] == total
    assert [m["lap"] for m in body["laps"]] == list(range(1, total + 1))
    # one entry per driver, finishers first in official order
    order = [d for (d,) in sql("SELECT driver FROM strategies WHERE season = ? AND round = ? AND finished "
                               "ORDER BY finish_position", SEASON, rnd)]
    assert [d["code"] for d in body["drivers"][:len(order)]] == order
    win = body["drivers"][0]
    rows = sql("SELECT lap_number, lap_time, sector2_time, position, compound FROM laps "
               "WHERE season = ? AND round = ? AND driver = ? ORDER BY lap_number", SEASON, rnd, win["code"])
    assert len(win["laps"]) == len(rows)
    for lap, (n, t, s2, pos, comp) in zip(win["laps"], rows):
        assert lap["lap"] == n and lap["compound"] == comp and lap["position"] == pos
        if t is not None:
            assert lap["lap_time"] == pytest.approx(t)
            assert lap["elapsed"] is not None
        if s2 is not None:
            assert lap["s2"] == pytest.approx(s2)
    # the leader's elapsed time grows lap by lap
    leader = [m["leader_elapsed"] for m in body["laps"]]
    assert leader == sorted(leader)
    assert all(m["status"] in {"green", "yellow", "vsc", "sc", "red"} for m in body["laps"])
    assert body["events"] and all(e["message"] for e in body["events"])


def test_replay_round19_red_flag_lap_is_red(client):
    body = client.get("/api/races/19/replay").json()
    assert body["red_flag_laps"] == [45]
    assert body["laps"][44]["status"] == "red"


# ---------------------------------------------------------------------------
# sim options + per-lap deltas
# ---------------------------------------------------------------------------
def test_sim_options_round11(client):
    body = client.get("/api/sim/options/11").json()
    assert body["reliable"] is True and body["total_laps"] > 0
    assert set(body["compounds"]) <= {"SOFT", "MEDIUM", "HARD"} and len(body["compounds"]) >= 2
    order = [d for (d,) in sql("SELECT driver FROM strategies WHERE season = ? AND round = 11 AND finished "
                               "ORDER BY finish_position", SEASON)]
    assert [d["code"] for d in body["drivers"]] == order
    ham = next(d for d in body["drivers"] if d["code"] == "HAM")
    assert sum(s["laps"] for s in ham["real_plan"]) == ham["laps"]
    assert all(s["compound"] in {"SOFT", "MEDIUM", "HARD", "INTERMEDIATE", "WET"} for s in ham["real_plan"])


def test_sim_options_round19_has_red_flag_and_round16_is_unreliable(client):
    assert client.get("/api/sim/options/19").json()["red_flag_lap"] == 45
    r16 = client.get("/api/sim/options/16").json()
    assert r16["reliable"] is False and r16["unreliable_reason"]


def test_whatif_per_lap_sums_to_sim_delta(client):
    body = client.post("/api/sim/whatif", json={"round": 11, "driver": "HAM", "stints": [
        {"compound": "MEDIUM", "laps": 25}, {"compound": "HARD", "laps": 25}, {"compound": "SOFT", "laps": 20}]}).json()
    per = body["per_lap"]
    assert [p["lap"] for p in per] == list(range(1, 71))
    assert per[-1]["cumulative"] == pytest.approx(sum(p["delta"] for p in per))
    # no red flag in round 11: the simulated delta is the finishing delta
    assert per[-1]["cumulative"] == pytest.approx(body["delta"], abs=1e-6)


def test_race_stays_live_as_long_as_its_round_is_current():
    """The pill and the round status must flip together, so the race's live window is the
    same as the time after which its round counts as done."""
    from api.season import RACE_DONE_AFTER, SESSION_LIVE_FOR, _live_for

    assert _live_for("Race") == RACE_DONE_AFTER
    assert _live_for("Practice 1") == SESSION_LIVE_FOR
    assert _live_for("Qualifying") == SESSION_LIVE_FOR


def test_winner_stints_read_the_strategy_row():
    import pandas as pd
    from api.season import winner_stints

    df = pd.DataFrame([{"round": 1, "driver": "RUS", "compound_sequence": "M-H", "stint_lengths": "12-46"}])
    assert [(x.compound, x.laps) for x in winner_stints(df, 1, "RUS")] == [("MEDIUM", 12), ("HARD", 46)]
    assert winner_stints(df, 1, "VER") == []
    assert winner_stints(df, 2, None) == []


def test_compound_laps_add_up_to_the_official_total():
    import pandas as pd
    from api.season import compound_laps

    laps = pd.DataFrame({"compound": ["SOFT", "SOFT", "HARD", None]})
    parts = compound_laps(laps, 5)
    assert [(p.compound, p.laps) for p in parts] == [("SOFT", 2), ("HARD", 1), ("UNKNOWN", 2)]
    assert sum(p.laps for p in parts) == 5


def test_biggest_climb_ignores_pit_lane_starts():
    import pandas as pd
    from api.season import biggest_climb

    race = pd.DataFrame([
        {"round": 1, "driver": "AAA", "full_name": "A", "team": "X", "team_color": "#ffffff", "grid": 0, "position": 5},
        {"round": 1, "driver": "BBB", "full_name": "B", "team": "X", "team_color": "#ffffff", "grid": 15, "position": 4},
        {"round": 1, "driver": "CCC", "full_name": "C", "team": "X", "team_color": "#ffffff", "grid": 20, "position": None},
    ])
    top = biggest_climb(race, {1: "Test GP"})
    assert (top.driver, top.grid, top.finish) == ("BBB", 15, 4)


def test_findings_endpoint_matches_the_strip_total(client):
    r = client.get("/api/season/findings")
    assert r.status_code == 200
    body = r.json()
    assert sum(c["laps"] for c in body["compounds"]) == client.get("/api/season/stats").json()["laps"]


def test_circuit_length_is_the_official_one():
    from api.season import circuits

    data = circuits()
    if data is None:
        pytest.skip("no circuit outlines built")
    yas = next((c for c in data.circuits if c.location == "Yas Marina"), None)
    assert yas is None or yas.length_km == 5.281


def test_round_run_abroad_names_its_circuit():
    from api.season import HELD_AT

    assert HELD_AT["Kuala Lumpur"] == "Sepang"


def test_prediction_watch_lines_match_the_table(client):
    """'Drivers to watch' quotes the same grid figure the table shows and carries no
    'Long shot:'-style prefix (the heading already says it)."""
    rounds = [r["round"] for r in client.get("/api/predictions").json()["rounds"] if r["stages"]]
    for rnd in rounds[-3:]:
        for s in client.get(f"/api/predictions/{rnd}").json()["stages"]:
            drivers = {d["code"]: d for d in s["drivers"]}
            for w in s["wildcards"]:
                assert not w["text"].startswith(("Long shot:", "Goes well here:", "Struggles here:")), w
                assert "shrunk to the field" not in w["text"]
                d = drivers[w["code"]]
                if w["kind"] == "longshot":
                    shown = f"starting P{d['grid']:.0f}" if d["grid_known"] else f"average grid of {d['grid']:.1f}"
                    assert shown in w["text"], (w, d["grid"])


# ---------------------------------------------------------------------------
# request guards and security headers (api/security.py)
# ---------------------------------------------------------------------------
PLAN = {"round": 11, "driver": "HAM", "stints": [
    {"compound": "MEDIUM", "laps": 25}, {"compound": "HARD", "laps": 25}, {"compound": "SOFT", "laps": 20}]}


@pytest.mark.parametrize("body", [
    {**PLAN, "driver": "H" * 300},                                   # oversized code
    {**PLAN, "stints": [{"compound": "S", "laps": 1}] * 50},         # far too many stints
    {**PLAN, "stints": [{"compound": "S", "laps": 10_000}]},         # absurd stint
    {**PLAN, "round": -1},
])
def test_whatif_rejects_malformed_plans_up_front(client, body):
    r = client.post("/api/sim/whatif", json=body)
    assert r.status_code == 422
    assert len(r.json()["detail"]) < 300  # never echoes a huge input back


def test_whatif_wrong_distance_is_refused_without_simulating(client, monkeypatch):
    def boom(*_a, **_k):
        raise AssertionError("simulated a plan that can't run")
    monkeypatch.setattr("api.main.queries.run_whatif", boom)
    r = client.post("/api/sim/whatif", json={**PLAN, "stints": [{"compound": "M", "laps": 10}, {"compound": "H", "laps": 10}]})
    assert r.status_code == 422 and "add up to 20 laps" in r.json()["detail"]


def test_traffic_driver_codes_are_validated(client):
    assert client.get("/api/races/11/traffic?driver=" + "A" * 300).status_code == 422
    r = client.get("/api/races/11/traffic?driver=ZZZ")
    assert r.status_code == 422 and "ZZZ has no laps" in r.json()["detail"]


def test_oversized_body_is_413(client):
    r = client.post("/api/sim/whatif", content=b"{" + b" " * (security.MAX_BODY_BYTES + 10) + b"}",
                    headers={"content-type": "application/json"})
    assert r.status_code == 413


def test_heavy_endpoints_are_rate_limited(client, monkeypatch):
    monkeypatch.setattr(security, "LIMITER", security.RateLimiter(burst=3, refill_per_s=0.001))
    codes = [client.get("/api/sim/best/11/ZZZ").status_code for _ in range(5)]
    assert codes[:3] == [422, 422, 422] and codes[3:] == [429, 429]
    assert client.get("/api/meta").status_code == 200  # cheap endpoints aren't limited
    r = client.get("/api/sim/best/11/ZZZ", headers={"cf-connecting-ip": "203.0.113.9"})
    assert r.status_code == 422  # another visitor has their own allowance


def test_rate_limiter_refills():
    lim = security.RateLimiter(burst=2, refill_per_s=1.0)
    assert lim.allow("a", now=0) and lim.allow("a", now=0) and not lim.allow("a", now=0)
    assert lim.allow("a", now=1.5)


def test_security_headers(client):
    r = client.get("/api/meta")
    for h in ("strict-transport-security", "x-content-type-options", "x-frame-options", "referrer-policy"):
        assert h in r.headers
    assert "content-security-policy" not in r.headers  # JSON needs none


def test_pages_get_a_csp_that_allows_the_theme_script(client):
    index = security.Path(__file__).resolve().parents[1] / "web" / "dist" / "index.html"
    if not index.is_file():
        pytest.skip("web/dist not built")
    r = client.get("/race/21")
    csp = r.headers["content-security-policy"]
    assert "frame-ancestors 'none'" in csp and "'unsafe-eval'" not in csp
    assert "'sha256-" in csp  # the inline theme snippet is allowed by its hash, nothing else inline
