"""Race forecasts in three stages, stored for the web app's Predictions page.

Usage:
    python src/forecast.py --round 21 --stage pre        # before the weekend
    python src/forecast.py --round 21 --stage practice   # after FP3
    python src/forecast.py --round 21 --stage quali      # after qualifying (the real grid)
    python src/forecast.py --backtest 3-20               # every stage, re-made for finished rounds
    python src/forecast.py --import-saved 20             # a forecast predict.py saved in outputs/
Options: --rain-race 0.3  --penalty VER:back (quali stage: grid penalties)  --sims  --seed

Stages (each one keeps everything the one before had):
  pre       season form (recent race pace, recent grid slots) + circuit history: how each
            driver usually finishes here against their season average (history.py), the
            circuit's safety car / VSC / red flag record, each team's retirement rate.
  practice  + practice pace from FP1-FP3 (OpenF1): one-lap and long-run pace, as predict.py.
  quali     + the real starting grid; qualifying lap times sharpen race pace.
Then predict.simulate's Monte Carlo of the race.

Backtests are made now, for finished rounds, with only what was known before that stage:
form, retirement rates and safety car odds from earlier races only. They are stored with
backtest = true and the page says so. Genuine forecasts (made before the session) have
backtest = false.
"""

import argparse
import json
import re
import sys
import warnings
from datetime import datetime, timezone

import duckdb
import numpy as np
import pandas as pd
import requests

import config
import db
import history
import openf1
import predict

SEASON = predict.SEASON
STAGES = ["pre", "practice", "quali"]
LOCATION_CIRCUIT = config.LOCATION_CIRCUIT
AFF_S_PER_PLACE = 0.03     # s/lap of pace per place of circuit affinity
GRID_PLACE_S = 0.06        # s/lap per grid slot of recent qualifying form
W_GRID_FORM = 0.5          # pre-weekend one-lap pace: share from recent grid slots
W_QUALI_TIME = 0.3         # quali stage: share of race pace taken from qualifying lap times
ODDS_PRIOR = 2             # pseudo-races at the all-circuit rate for SC / VSC / red odds
DEFAULT_LAPS = 57
DEFAULT_REF_LAP = 90.0
MAX_LONG_RUN_SPREAD_S = 4.0  # s/lap between fastest and slowest long run; more = a broken fit
LONGSHOT = (0.03, 0.30)   # podium chance that makes a driver outside the top 5 a long shot
HIGH_DNF = 0.25
SPECIALIST = 1.0           # places of circuit affinity worth a mention
RECOVERY = 4               # places a driver starts behind where their pace puts them

SCHEMA = """
CREATE TABLE IF NOT EXISTS forecasts (
    season INTEGER, round INTEGER, stage VARCHAR, made_at TIMESTAMP, backtest BOOLEAN,
    sims INTEGER, sessions VARCHAR, circuit VARCHAR, race_laps INTEGER, history_visits INTEGER,
    p_sc DOUBLE, p_vsc DOUBLE, p_red DOUBLE, p_lap1_sc DOUBLE, rain_race DOUBLE,
    exp_dnfs DOUBLE, p_upset DOUBLE, penalties VARCHAR, outliers VARCHAR,
    PRIMARY KEY (season, round, stage)
);
CREATE TABLE IF NOT EXISTS forecast_drivers (
    season INTEGER, round INTEGER, stage VARCHAR, driver VARCHAR, team VARCHAR,
    grid DOUBLE, grid_known BOOLEAN, q_gap DOUBLE, pace_gap DOUBLE, affinity DOUBLE,
    pole DOUBLE, top3_grid DOUBLE, win DOUBLE, podium DOUBLE, points DOUBLE, dnf DOUBLE,
    exp_pos DOUBLE, p10 DOUBLE, p90 DOUBLE
);
"""


# ---------------------------------------------------------------------------
# What was known before the round
# ---------------------------------------------------------------------------
def schedule_row(con, rnd: int) -> pd.Series:
    row = con.execute("SELECT * FROM schedule WHERE season = ? AND round = ?", [SEASON, rnd]).df()
    if row.empty:
        raise predict.PredictError(f"No round {rnd} in the {SEASON} schedule.")
    return row.iloc[0]


def circuit_of(con, rnd: int, location: str) -> str:
    hit = con.execute("SELECT circuit FROM races WHERE season = ? AND round = ?", [SEASON, rnd]).fetchone()
    return hit[0] if hit else LOCATION_CIRCUIT.get(location, location)


def entry_list(con, rnd: int) -> dict[str, str]:
    """driver -> team for the last race before this round."""
    r = con.execute("""SELECT driver, team FROM race_results WHERE season = ? AND round =
                       (SELECT max(round) FROM race_results WHERE season = ? AND round < ?)""",
                    [SEASON, SEASON, rnd]).df()
    return dict(zip(r["driver"], r["team"]))


def dnf_rates(con, rnd: int) -> pd.Series:
    """team -> retirement chance per race, from this season's earlier races (shrunk)."""
    r = con.execute("SELECT team, status FROM race_results WHERE season = ? AND round < ? AND team IS NOT NULL",
                    [SEASON, rnd]).df()
    r["dnf"] = ~r["status"].isin(["Finished", "Lapped"])
    mean = r["dnf"].mean()
    g = r.groupby("team")["dnf"].agg(["sum", "count"])
    return (g["sum"] + predict.DNF_SHRINK * mean) / (g["count"] + predict.DNF_SHRINK)


def neutral_odds(con, rnd: int, circuit: str) -> dict:
    """Chances of at least one SC / VSC / red flag / lap-1 safety car at this circuit,
    from races before this round, pulled towards the all-circuit rate (few visits)."""
    s = con.execute("SELECT * FROM sc_race_summary WHERE season < ? OR (season = ? AND round < ?)",
                    [SEASON, SEASON, rnd]).df()
    here = s[s["circuit_name"].str.lower() == circuit.lower()]
    out = {"visits": len(here), "laps": int(here["total_laps"].iloc[-1]) if len(here) else None}
    for key, col in [("p_sc", "had_sc"), ("p_vsc", "had_vsc"), ("p_red", "had_red"), ("p_lap1_sc", "had_lap1_sc")]:
        base = s[col].fillna(False).astype(bool).mean()
        out[key] = float((here[col].fillna(False).astype(bool).sum() + ODDS_PRIOR * base) / (len(here) + ODDS_PRIOR))
    return out


def grid_form(con, rnd: int) -> pd.Series:
    """driver -> average starting slot over the recent races (pit lane / unknown left out)."""
    g = con.execute("""SELECT round, driver, grid FROM classification
                       WHERE season = ? AND session = 'race' AND round < ? AND grid > 0""", [SEASON, rnd]).df()
    recent = sorted(g["round"].unique())[-predict.PRIOR_ROUNDS:]
    return g[g["round"].isin(recent)].groupby("driver")["grid"].mean()


# ---------------------------------------------------------------------------
# Pace per stage (seconds per lap behind the fastest)
# ---------------------------------------------------------------------------
def _norm(s: pd.Series, drivers: list[str]) -> pd.Series:
    s = s.reindex(drivers)
    s = s.fillna(s.max() + 0.3)  # no data at all: back of the field
    return s - s.min()


def pre_pace(con, rnd: int, drivers: list[str], teams: dict, hist: pd.DataFrame
             ) -> tuple[pd.Series, pd.Series, pd.Series]:
    """(one-lap gap, race-pace gap, affinity in places) before anything has run."""
    ref = history.ref_lap(hist) or DEFAULT_REF_LAP
    prior = predict.season_form(con, rnd) * ref
    for d in drivers:  # no season form (stand-in / rookie): the teammate's, plus a margin
        mates = [m for m in drivers if m != d and teams.get(m) == teams.get(d) and m in prior]
        if d not in prior and mates:
            prior[d] = prior[mates].mean() + predict.NEW_DRIVER_S
    aff = history.affinity(hist).reindex(drivers).fillna(0.0)
    race = _norm(prior, drivers) - aff * AFF_S_PER_PLACE
    slots = grid_form(con, rnd).reindex(drivers)
    one_lap = ((1 - W_GRID_FORM) * _norm(prior, drivers)
               + W_GRID_FORM * _norm((slots - slots.min()) * GRID_PLACE_S, drivers)) - aff * AFF_S_PER_PLACE
    return one_lap - one_lap.min(), race - race.min(), aff


def session_starts(row: pd.Series) -> dict[str, pd.Timestamp]:
    return {row[f"session{i}"]: pd.Timestamp(row[f"session{i}_utc"]) for i in range(1, 6)
            if isinstance(row.get(f"session{i}"), str) and pd.notna(row.get(f"session{i}_utc"))}


def fastf1_quali_result(rnd: int) -> pd.DataFrame:
    """openf1.quali_result's columns from FastF1 (needs the F1 sign-in: python -m fastf1 auth f1tv
    --authenticate), for when OpenF1 is closed during a live session."""
    import fastf1
    fastf1.Cache.configure(cache_dir=str(db.PROJECT_ROOT / "cache"))
    fastf1.set_log_level("ERROR")
    s = fastf1.get_session(SEASON, rnd, "Qualifying")
    try:
        s.load(laps=False, telemetry=False, weather=False, messages=False)
        r = s.results
    except Exception:  # not published yet
        return pd.DataFrame()
    if r is None or r.empty or r["Position"].isna().all():
        return pd.DataFrame()
    best = r[["Q3", "Q2", "Q1"]].apply(lambda c: c.dt.total_seconds()).bfill(axis=1)["Q3"]
    return pd.DataFrame({"driver": r["Abbreviation"], "team": r["TeamName"], "position": r["Position"],
                         "best_s": best}).dropna(subset=["position"])


def practice_pace(load, drivers: list[str], q_pre: pd.Series, r_pre: pd.Series
                  ) -> tuple[pd.Series, pd.Series, list[str]]:
    """(one-lap gap, race-pace gap, sessions used) blended with the pre stage.
    load() gives (session names, laps): OpenF1's, or FastF1's when OpenF1 is closed."""
    names, laps = load()
    if laps.empty:
        raise predict.PredictError("No practice laps for this round yet.")
    dry_soft = (~laps["wet"]) & (laps["compound"] == "SOFT")
    q_prac = predict.quali_pace(laps) if dry_soft.any() else pd.Series(dtype=float)  # wet / no soft runs
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # rank-deficient fits are caught by the spread check below
        r_prac, counts = predict.race_pace(laps, drivers)
    if len(r_prac) and (r_prac.max() - r_prac.min()) > MAX_LONG_RUN_SPREAD_S:
        r_prac = pd.Series(dtype=float)  # too few / too similar long runs to separate drivers
    w_race = predict.W_RACE_PRACTICE * counts / (counts + predict.LONG_RUN_SHRINK)
    q = predict.blend(q_prac, q_pre, predict.W_QUALI_PRACTICE, drivers)
    r = predict.blend(r_prac, r_pre, w_race, drivers)
    return q, r, [n.replace("Practice ", "FP") + (" (wet)" if laps.loc[laps["session"] == n, "wet"].any() else "")
                  for n in names]


# ---------------------------------------------------------------------------
# Simulation -> rows + outliers
# ---------------------------------------------------------------------------
def run(drivers: list[str], teams: dict, q_gap: pd.Series, r_gap: pd.Series, aff: pd.Series, dnf_team: pd.Series,
        odds: dict, laps: int, rain: float, sims: int, seed: int, known_grid: pd.Series | None = None,
        penalties: dict | None = None) -> tuple[pd.DataFrame, float]:
    """(per driver rows, chance the winner starts outside the top three)."""
    dnf = pd.Series([dnf_team.get(teams.get(d), dnf_team.mean()) for d in drivers], index=drivers)
    rng = np.random.default_rng(seed)
    grid_arr = None if known_grid is None else known_grid.reindex(drivers).to_numpy()
    quali_pos, grid, finish = predict.simulate(q_gap.reindex(drivers), r_gap.reindex(drivers), dnf, odds["p_sc"],
                                               laps, sims, rng, penalties, 0.0, rain, grid_arr)
    fin = np.where(finish == 0, np.nan, finish).astype(float)
    dnf_shown = (1 - rain) * dnf + rain * np.minimum(dnf * predict.WET_DNF_MULT, predict.WET_DNF_MAX)
    rows = pd.DataFrame({
        "driver": drivers, "team": [teams.get(d) for d in drivers],
        "grid": grid.mean(axis=0), "grid_known": known_grid is not None,
        "q_gap": q_gap.reindex(drivers).to_numpy(), "pace_gap": r_gap.reindex(drivers).to_numpy(),
        "affinity": aff.reindex(drivers).fillna(0).to_numpy(),
        "pole": (quali_pos == 1).mean(axis=0), "top3_grid": (quali_pos <= 3).mean(axis=0),
        "win": (finish == 1).mean(axis=0), "podium": ((finish >= 1) & (finish <= 3)).mean(axis=0),
        "points": ((finish >= 1) & (finish <= 10)).mean(axis=0), "dnf": dnf_shown.to_numpy(),
        "exp_pos": np.nanmean(fin, axis=0),
        "p10": np.nanpercentile(fin, 10, axis=0), "p90": np.nanpercentile(fin, 90, axis=0),
    }).sort_values("exp_pos").reset_index(drop=True)
    winner_grid = grid[np.arange(sims), np.argmax(finish == 1, axis=1)]
    has_winner = (finish == 1).any(axis=1)
    return rows, float((winner_grid[has_winner] > 3).mean())


def wildcards(rows: pd.DataFrame, stage: str) -> list[dict]:
    """The drivers most likely to break the forecast, and why: {driver, kind, text}."""
    out = []
    fav = rows.sort_values("win", ascending=False).iloc[0]
    out.append({"driver": fav.driver, "kind": "favourite",
                "text": f"Favourite, but off the podium in {1 - fav.podium:.0%} of races"})
    for x in rows.iloc[5:].itertuples():
        if LONGSHOT[0] <= x.podium <= LONGSHOT[1]:
            out.append({"driver": x.driver, "kind": "longshot",
                        "text": f"Long shot: podium in {x.podium:.0%} of races from around P{x.exp_pos:.0f}"})
    for x in rows.itertuples():
        if x.affinity >= SPECIALIST:
            out.append({"driver": x.driver, "kind": "specialist",
                        "text": f"Goes well here: {x.affinity:+.1f} places on their usual finish in past visits"})
        elif x.affinity <= -SPECIALIST:
            out.append({"driver": x.driver, "kind": "struggles",
                        "text": f"Struggles here: {x.affinity:+.1f} places on their usual finish in past visits"})
    if stage == "quali":
        by_pace = rows["pace_gap"].rank(method="first")
        for x, pace_rank in zip(rows.itertuples(), by_pace):
            if x.grid - pace_rank >= RECOVERY:
                out.append({"driver": x.driver, "kind": "recovery",
                            "text": f"Starts P{x.grid:.0f} with P{pace_rank:.0f} pace: expected to finish around P{x.exp_pos:.0f}"})
    for x in rows[rows["dnf"] >= HIGH_DNF].sort_values("dnf", ascending=False).itertuples():
        out.append({"driver": x.driver, "kind": "reliability",
                    "text": f"{x.team} have retired in {x.dnf:.0%} of starts this season (shrunk to the field)"})
    return out


# ---------------------------------------------------------------------------
# Stages
# ---------------------------------------------------------------------------
def make(con, rnd: int, stage: str, backtest: bool, rain: float, penalties: dict, sims: int, seed: int) -> tuple[dict, pd.DataFrame]:
    row = schedule_row(con, rnd)
    circuit = circuit_of(con, rnd, row["location"])
    hist = history.circuit_history(circuit, SEASON)
    odds = neutral_odds(con, rnd, circuit)
    laps_hit = con.execute("SELECT total_laps FROM races WHERE season = ? AND round = ?", [SEASON, rnd]).fetchone()
    race_laps = (laps_hit[0] if laps_hit else None) or odds["laps"] or DEFAULT_LAPS
    teams = entry_list(con, rnd)
    sessions, known_grid = [], None

    if stage == "quali" and backtest:  # the real grid of a finished race
        g = con.execute("""SELECT driver, team, grid FROM classification
                           WHERE season = ? AND round = ? AND session = 'race'""", [SEASON, rnd]).df()
        teams = dict(zip(g["driver"], g["team"]))
        known_grid = g.set_index("driver")["grid"].where(lambda x: x > 0).fillna(len(g)).rank(method="first")
    drivers = sorted(teams)
    q_gap, r_gap, aff = pre_pace(con, rnd, drivers, teams, hist)

    starts = session_starts(row)
    keys, use_fastf1 = {}, False
    if stage != "pre":
        try:
            keys = openf1.find_sessions(SEASON, starts)
        except requests.HTTPError as exc:  # OpenF1 shuts free users out while a session is live
            print(f"R{rnd:02d} {stage}: OpenF1 unavailable ({exc.response.status_code}), reading FastF1 instead")
            use_fastf1 = True
    if use_fastf1:
        now = pd.Timestamp.now(tz="UTC").tz_localize(None)
        keys = {k: None for k, v in starts.items() if v < now}  # sessions that have started
    load = ((lambda: predict.load_practice(rnd)[2:]) if use_fastf1 else (lambda: openf1.practice_laps(keys)))
    if stage in ("practice", "quali") and any(k.startswith("Practice") for k in keys):
        try:
            q_gap, r_gap, sessions = practice_pace(load, drivers, q_gap, r_gap)
        except predict.PredictError:
            if stage == "practice":
                raise
    elif stage == "practice":
        raise predict.PredictError("Practice hasn't run yet (or OpenF1 doesn't list it).")

    if stage == "quali" and not backtest:
        if "Qualifying" not in keys:
            raise predict.PredictError("Qualifying hasn't run yet (or isn't listed yet).")
        res = fastf1_quali_result(rnd) if use_fastf1 else openf1.quali_result(keys["Qualifying"])
        if res.empty:
            raise predict.PredictError("No qualifying result published yet.")
        teams = {**{d: teams.get(d) for d in res["driver"]}, **dict(zip(res["driver"], res["team"]))}
        drivers = sorted(res["driver"])
        quali_pos = res.set_index("driver")["position"].reindex(drivers).to_numpy()[None, :]
        known_grid = pd.Series(predict.apply_penalties(quali_pos, drivers, penalties)[0], index=drivers)
        q_time = res.set_index("driver")["best_s"]
        if q_time.notna().sum() >= 5:
            r_gap = predict.blend(q_time - q_time.min(), r_gap, W_QUALI_TIME, drivers)
        q_gap, r_gap = q_gap.reindex(drivers).fillna(q_gap.max()), r_gap.reindex(drivers).fillna(r_gap.max())
        aff = aff.reindex(drivers).fillna(0.0)
    if stage == "quali":
        sessions = sessions + ["Qualifying"]

    rows, p_upset = run(drivers, teams, q_gap, r_gap, aff, dnf_rates(con, rnd), odds, race_laps, rain, sims, seed,
                        known_grid, penalties)
    p_sc = (1 - rain) * odds["p_sc"] + rain * max(odds["p_sc"], predict.WET_SC)
    meta = {
        "season": SEASON, "round": rnd, "stage": stage, "made_at": datetime.now(timezone.utc).replace(tzinfo=None),
        "backtest": backtest, "sims": sims, "sessions": json.dumps(sessions), "circuit": circuit,
        "race_laps": int(race_laps), "history_visits": int(hist["season"].nunique()) if len(hist) else 0,
        "p_sc": p_sc, "p_vsc": odds["p_vsc"], "p_red": odds["p_red"], "p_lap1_sc": odds["p_lap1_sc"],
        "rain_race": rain, "exp_dnfs": float(rows["dnf"].sum()), "p_upset": p_upset,
        "penalties": json.dumps({d: ("back of grid" if v == predict.BACK else f"+{v} places") for d, v in penalties.items()}),
        "outliers": json.dumps({"circuit": history.notable(hist), "drivers": wildcards(rows, stage)}, ensure_ascii=False),
    }
    return meta, rows


def import_saved(con, rnd: int) -> tuple[dict, pd.DataFrame]:
    """A forecast predict.py made before the race (outputs/predict_R<rnd>_*.csv + its HTML
    report), stored as a genuine post-practice forecast."""
    out = predict.OUT_DIR
    race = pd.read_csv(out / f"predict_R{rnd:02d}_race.csv")
    quali = pd.read_csv(out / f"predict_R{rnd:02d}_quali.csv")
    html = next((out / "predictions").glob(f"R{rnd:02d}_*.html"))
    data = json.loads(re.search(r"const D=(\{.*?\});\n", html.read_text(encoding="utf-8")).group(1))
    row = schedule_row(con, rnd)
    circuit = circuit_of(con, rnd, row["location"])
    hist = history.circuit_history(circuit, SEASON)
    odds = neutral_odds(con, rnd, circuit)
    rows = race.merge(quali[["driver", "gap_s", "pole", "top3", "exp_grid"]], on="driver", how="left")
    rows = pd.DataFrame({
        "driver": rows["driver"], "team": rows["team"], "grid": rows["exp_start"], "grid_known": False,
        "q_gap": rows["gap_s"], "pace_gap": rows["pace_gap"],
        "affinity": history.affinity(hist).reindex(rows["driver"]).fillna(0).to_numpy(),
        "pole": rows["pole"], "top3_grid": rows["top3"], "win": rows["win"], "podium": rows["podium"],
        "points": rows["points"], "dnf": rows["dnf"], "exp_pos": rows["exp_pos"], "p10": np.nan, "p90": np.nan,
    })
    made = datetime.fromtimestamp((out / f"predict_R{rnd:02d}_race.csv").stat().st_mtime, timezone.utc).replace(tzinfo=None)
    meta = {
        "season": SEASON, "round": rnd, "stage": "practice", "made_at": made, "backtest": False,
        "sims": int(data["sims"]), "sessions": json.dumps(data["sessions"]), "circuit": circuit,
        "race_laps": predict.RACE_LAPS.get(circuit, odds["laps"] or DEFAULT_LAPS),
        "history_visits": int(hist["season"].nunique()) if len(hist) else 0,
        "p_sc": float(data["sc"]), "p_vsc": odds["p_vsc"], "p_red": odds["p_red"], "p_lap1_sc": odds["p_lap1_sc"],
        "rain_race": float(data["rainR"]), "exp_dnfs": float(rows["dnf"].sum()), "p_upset": None,
        "penalties": json.dumps(data["penalties"]),
        "outliers": json.dumps({"circuit": history.notable(hist), "drivers": wildcards(rows, "practice")}, ensure_ascii=False),
    }
    return meta, rows


def store(meta: dict, rows: pd.DataFrame) -> None:
    con = duckdb.connect(str(db.DB_PATH))
    try:
        con.execute(SCHEMA)
        key = [meta["season"], meta["round"], meta["stage"]]
        old = con.execute("SELECT backtest FROM forecasts WHERE season = ? AND round = ? AND stage = ?", key).fetchone()
        if meta["backtest"] and old is not None and not old[0]:
            print(f"R{meta['round']:02d} {meta['stage']}: kept the genuine forecast, backtest not stored")
            return
        con.execute("DELETE FROM forecasts WHERE season = ? AND round = ? AND stage = ?", key)
        con.execute("DELETE FROM forecast_drivers WHERE season = ? AND round = ? AND stage = ?", key)
        m = pd.DataFrame([meta])
        con.execute("INSERT INTO forecasts BY NAME SELECT * FROM m")
        d = rows.assign(season=meta["season"], round=meta["round"], stage=meta["stage"])
        con.execute("INSERT INTO forecast_drivers BY NAME SELECT * FROM d")
    finally:
        con.close()


def summary(meta: dict, rows: pd.DataFrame) -> str:
    top = rows.sort_values("win", ascending=False).head(3)
    tag = "backtest" if meta["backtest"] else "forecast"
    return (f"R{meta['round']:02d} {meta['stage']:<8} {tag}: " + ", ".join(f"{x.driver} {x.win:.0%}" for x in top.itertuples())
            + f" | SC {meta['p_sc']:.0%} VSC {meta['p_vsc']:.0%} red {meta['p_red']:.0%}")


def main() -> int:
    sys.stdout.reconfigure(errors="replace")
    ap = argparse.ArgumentParser(description="Stage-by-stage race forecasts for the Predictions page")
    ap.add_argument("--round", type=int)
    ap.add_argument("--stage", choices=STAGES)
    ap.add_argument("--backtest", metavar="FIRST-LAST", help="re-make every stage for these finished rounds")
    ap.add_argument("--import-saved", type=int, metavar="ROUND")
    ap.add_argument("--rain-race", type=float, default=0.0)
    ap.add_argument("--penalty", action="append", metavar="DRIVER:PLACES")
    ap.add_argument("--sims", type=int, default=20000)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    jobs = []
    if a.backtest:
        first, _, last = a.backtest.partition("-")
        jobs = [(r, s, True) for r in range(int(first), int(last or first) + 1) for s in STAGES]
    elif a.round and a.stage:
        jobs = [(a.round, a.stage, False)]
    elif not a.import_saved:
        ap.error("give --round and --stage, --backtest or --import-saved")

    con = duckdb.connect(str(db.DB_PATH), read_only=True)
    made = []
    try:
        if a.import_saved:
            made.append(import_saved(con, a.import_saved))
        for rnd, stage, backtest in jobs:
            try:
                penalties = predict.parse_penalties(a.penalty) if stage == "quali" else {}
                made.append(make(con, rnd, stage, backtest, a.rain_race, penalties, a.sims, a.seed))
            except predict.PredictError as exc:
                print(f"R{rnd:02d} {stage}: skipped, {exc}")
            except Exception as exc:  # one broken round must not lose the others' results
                print(f"R{rnd:02d} {stage}: FAILED, {type(exc).__name__}: {exc}")
    finally:
        con.close()
    for meta, rows in made:
        store(meta, rows)
        print(summary(meta, rows))
    return 0 if made else 2


if __name__ == "__main__":
    sys.exit(main())
