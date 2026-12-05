"""Predict qualifying and the race for an upcoming Grand Prix from its practice sessions.

Usage:
    python src/predict.py --round 20
    python src/predict.py --round 20 --sims 20000 --seed 7

Data:
  * Practice laps from FastF1 (official timing; needs a signed-in F1 account:
    `python -m fastf1 auth f1tv --authenticate`). Cached in cache/.
  * Season form from data/f1.duckdb: per race driver pace (driver_baselines),
    retirements (race_results) and the circuit's safety car odds (sc_circuit_odds).

Method (all in seconds per lap, gaps to the fastest driver):
  Qualifying pace = best soft-tyre lap per practice session, corrected for track evolution
                    between sessions, weighted FP3 > FP2 > FP1, blended with season form.
  Race pace       = long-run laps (stints of 6+ laps) fitted with driver + session +
                    compound + tyre wear + fuel burn terms, blended with season form.
  Then a Monte Carlo of qualifying (noise on pace) and the race (grid cost, pace noise,
  a safety car that bunches the field, retirements at each team's season rate).

Limits: practice fuel loads and engine modes are unknown, so practice pace is noisy;
wet sessions are modelled as less predictable, not by driver wet skill; no first-lap incidents or strategy differences beyond noise.
"""

import argparse
import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd
import statsmodels.formula.api as smf

import db
import openf1
from predict_report import write_report

SEASON = 2026
OUT_DIR = db.PROJECT_ROOT / "outputs"

PRACTICE = ["Practice 1", "Practice 2", "Practice 3"]
QUALI_WEIGHT = {"Practice 1": 1.0, "Practice 2": 2.0, "Practice 3": 3.0}
QUALI_DROP_S = 0.8        # a session's best this much slower than the driver's best = no quali run
LONG_RUN_MIN_LAPS = 6     # stint length that counts as a long run
LONG_RUN_MIN_DRIVER = 8   # long-run laps a driver needs for a race pace estimate
LONG_RUN_MAX_PCT = 1.10   # race-pace laps are within 110% of the session's fastest lap
LONG_RUN_SHRINK = 10      # long-run laps at which practice gets half of W_RACE_PRACTICE
PRIOR_ROUNDS = 6          # recent reliable races used for season form
W_QUALI_PRACTICE = 0.7    # weight of practice vs season form
W_RACE_PRACTICE = 0.6
SIGMA_QUALI = 0.18        # s/lap: noise of one qualifying performance
SIGMA_RACE_PACE = 0.22    # s/lap: race-day form + how unsure the practice-based pace is
SIGMA_RACE_TOTAL = 6.0    # s: strategy / incident noise over the race
GRID_COST_S = 0.35        # s per grid slot (start, dirty air, track position)
SC_RESTART_GAP_S = 0.8    # gap between cars after a safety car restart
# Wet sessions: no per-driver wet skill (2026 has ~130 wet laps in total, far too few to
# rate drivers); a wet session is just much less predictable.
WET_SIGMA_QUALI = 0.55        # s/lap
WET_SIGMA_RACE_PACE = 0.50    # s/lap
WET_SIGMA_RACE_TOTAL = 20.0   # s
WET_SC = 0.95                 # chance of at least one safety car
WET_DNF_MULT = 1.5            # retirement rate multiplier, capped at WET_DNF_MAX
WET_DNF_MAX = 0.6
OVERTAKE_COST_S = 1.5     # s lost per place gained on track (dirty air, defending, DRS trains)
NEW_DRIVER_S = 0.15       # s/lap: a driver with no season form = teammate + this
DNF_SHRINK = 10           # starts of the season average mixed into each team's DNF rate
RACE_LAPS = {"Interlagos": 71}  # circuit -> race distance in laps
CIRCUITS = {"São Paulo": "Interlagos"}  # FastF1 location -> circuit name in sc_circuit_odds


class PredictError(RuntimeError):
    """Something the user can fix or wait for (data not available yet, ...)."""


# ---------------------------------------------------------------------------
# Practice laps (FastF1: the official timing feed; needs a signed-in F1 account,
# see `python -m fastf1 auth f1tv --authenticate`)
# ---------------------------------------------------------------------------
NEUTRAL_STATUS = "24567"  # yellow, SC, red, VSC, VSC ending


def load_practice(rnd: int) -> tuple[str, str, list[str], pd.DataFrame]:
    """(event name, location, session names, laps) for a round's practice sessions.
    Only clean, timed laps: no in/out laps, no deleted laps, no yellow/SC/red laps."""
    import fastf1
    fastf1.Cache.configure(cache_dir=str(db.PROJECT_ROOT / "cache"))
    fastf1.set_log_level("ERROR")
    frames, names, event, location = [], [], "", ""
    for name in PRACTICE:
        s = fastf1.get_session(SEASON, rnd, name)
        try:
            s.load(laps=True, telemetry=False, weather=True, messages=False)
            laps = s.laps
        except Exception:  # session not run yet / no data (sprint weekends have one FP)
            continue
        if laps is None or laps.empty:
            continue
        event, location = str(s.event["EventName"]), str(s.event["Location"])
        d = laps.copy()
        d["lap_duration"] = d["LapTime"].dt.total_seconds()
        d = d.dropna(subset=["lap_duration", "Compound"])
        status = d["TrackStatus"].fillna("").astype(str)
        d = d[d["PitInTime"].isna() & d["PitOutTime"].isna() & ~d["Deleted"].fillna(False).astype(bool)
              & ~status.str.contains(f"[{NEUTRAL_STATUS}]", regex=True)]
        d = d.assign(
            driver=d["Driver"], team=d["Team"], compound=d["Compound"], stint_number=d["Stint"],
            tyre_age=d["TyreLife"], session=name,
            stint_lap=d["LapNumber"] - d.groupby(["Driver", "Stint"])["LapNumber"].transform("min"),
            wet=openf1.session_is_wet([] if s.weather_data is None else s.weather_data["Rainfall"],
                                      d["Compound"]),
        )
        frames.append(d[["driver", "team", "compound", "stint_number", "tyre_age", "stint_lap",
                         "lap_duration", "session", "wet"]])
        names.append(name)
    if not frames:
        raise PredictError(f"No practice data for round {rnd} yet (or the F1 sign-in expired: "
                           "run `python -m fastf1 auth f1tv --authenticate`).")
    return event, location, names, pd.concat(frames, ignore_index=True)


# ---------------------------------------------------------------------------
# Season form (prior) from our own database
# ---------------------------------------------------------------------------
def season_form(con, before_round: int) -> pd.Series:
    """driver -> average pace vs the field median over recent reliable races, as a FRACTION
    of the lap time (so it can be applied to any circuit's lap length)."""
    b = con.execute("""
        SELECT b.round, b.driver, b.baseline_s FROM driver_baselines b
        JOIN race_effects e USING (season, round)
        WHERE b.season = ? AND b.round < ? AND e.is_reliable
    """, [SEASON, before_round]).df()
    recent = sorted(b["round"].unique())[-PRIOR_ROUNDS:]
    b = b[b["round"].isin(recent)]
    b["frac"] = b["baseline_s"] / b.groupby("round")["baseline_s"].transform("median") - 1
    return b.groupby("driver")["frac"].mean()


def dnf_rates(con) -> pd.Series:
    """team -> chance of a retirement per race (season rate, shrunk to the season average)."""
    r = con.execute("SELECT team, status FROM race_results WHERE season = ? AND team IS NOT NULL",
                    [SEASON]).df()
    r["dnf"] = ~r["status"].isin(["Finished", "Lapped"])
    mean = r["dnf"].mean()
    g = r.groupby("team")["dnf"].agg(["sum", "count"])
    return (g["sum"] + DNF_SHRINK * mean) / (g["count"] + DNF_SHRINK)


def sc_chance(con, circuit: str) -> float:
    """Chance of at least one safety car (Laplace smoothed: few races per circuit)."""
    row = con.execute("SELECT races, pct_sc FROM sc_circuit_odds WHERE circuit_name ILIKE ?",
                      [f"%{circuit}%"]).fetchone()
    if row is None:
        return 0.6
    races, pct = row
    return (pct * races + 1) / (races + 2)


# ---------------------------------------------------------------------------
# Pace from practice
# ---------------------------------------------------------------------------
def quali_pace(laps: pd.DataFrame) -> pd.Series:
    """driver -> one-lap pace (s), best soft lap per session corrected for track evolution."""
    dry = laps[~laps["wet"]]
    soft = dry[dry["compound"] == "SOFT"]
    best = soft.groupby(["session", "driver"])["lap_duration"].min().unstack("session")
    ref = "Practice 3" if "Practice 3" in best else best.columns[-1]
    adj = best.copy()
    for s in best.columns:  # track evolution / fuel: median gap of drivers who ran both
        if s == ref:
            continue
        common = best[[s, ref]].dropna()
        if len(common) >= 5:
            adj[s] = best[s] - (common[s] - common[ref]).median()
        else:
            adj[s] = np.nan
    fastest = adj.min(axis=1)
    keep = adj.le(fastest + QUALI_DROP_S, axis=0)  # sessions without a proper quali run drop out
    w = pd.DataFrame({s: QUALI_WEIGHT.get(s, 1.0) for s in adj.columns}, index=adj.index).where(keep & adj.notna())
    return (adj.where(keep) * w).sum(axis=1) / w.sum(axis=1)


def long_run_laps(laps: pd.DataFrame, drivers: list[str]) -> pd.DataFrame:
    """The laps of practice long runs, with a stint_id per run.
    Only laps near race pace count: within LONG_RUN_MAX_PCT of the session's fastest lap,
    which drops the cool-down laps of push / cool / push practice runs."""
    dry = laps[~laps["wet"] & laps["compound"].isin(["SOFT", "MEDIUM", "HARD"]) & laps["driver"].isin(drivers)].copy()
    fastest = dry.groupby("session")["lap_duration"].transform("min")
    dry = dry[dry["lap_duration"] < fastest * LONG_RUN_MAX_PCT]
    dry["stint_id"] = dry["session"] + dry["driver"].astype(str) + dry["stint_number"].astype(str)
    n = dry.groupby("stint_id")["lap_duration"].transform("size")
    lr = dry[n >= LONG_RUN_MIN_LAPS].copy()
    med = lr.groupby("stint_id")["lap_duration"].transform("median")
    return lr[(lr["lap_duration"] > med * 0.98) & (lr["lap_duration"] < med * 1.03)]  # traffic, cool-down laps


LONG_RUN_FORMULA = "lap_duration ~ 0 + C(driver) + C(session) + C(compound) + C(compound):tyre_age + stint_lap"


def race_pace(laps: pd.DataFrame, drivers: list[str]) -> tuple[pd.Series, pd.Series]:
    """(driver -> long-run pace offset in s/lap, driver -> long-run laps used)."""
    lr = long_run_laps(laps, drivers)
    counts = lr.groupby("driver").size()
    lr = lr[lr["driver"].isin(counts[counts >= LONG_RUN_MIN_DRIVER].index)]
    if lr["driver"].nunique() < 5:
        return pd.Series(dtype=float), counts
    fit = smf.ols(LONG_RUN_FORMULA, data=lr).fit()
    coef = {k[len("C(driver)[") :-1]: v for k, v in fit.params.items() if k.startswith("C(driver)[")}
    pace = pd.Series(coef)
    return pace - pace.median(), counts


def blend(practice: pd.Series, prior_s: pd.Series, w: "float | pd.Series", drivers: list[str]) -> pd.Series:
    """Weighted mix of practice and season form, as a gap to the fastest driver (s/lap).
    Practice only covers who ran; season form fills the rest."""
    p = practice.reindex(drivers)
    p = p - p.median()
    q = prior_s.reindex(drivers)
    q = q - q.median()
    w = pd.Series(w, index=drivers) if np.isscalar(w) else w.reindex(drivers).fillna(0.0)
    mixed = np.where(p.notna() & q.notna(), w * p + (1 - w) * q, p.fillna(q))
    out = pd.Series(mixed, index=drivers).fillna(np.nanmax(mixed) + 0.3)  # no data at all: back of the field
    return out - out.min()


# ---------------------------------------------------------------------------
# Monte Carlo
# ---------------------------------------------------------------------------
BACK = "back"  # penalty value: start from the back of the grid


def parse_penalties(items: list[str]) -> dict[str, "int | str"]:
    """["HAM:10", "VER:back"] -> {"HAM": 10, "VER": "back"}."""
    out = {}
    for item in items or []:
        code, _, val = item.partition(":")
        val = val.strip().lower()
        if not code or not (val == BACK or val.isdigit()):
            raise PredictError(f"Bad --penalty {item!r}: use DRIVER:PLACES (HAM:10) or DRIVER:back.")
        out[code.strip().upper()] = BACK if val == BACK else int(val)
    return out


def apply_penalties(quali_pos: np.ndarray, drivers: list[str], penalties: dict) -> np.ndarray:
    """Race grid from qualifying positions. A place penalty drops the driver that many
    places (not past the back); back-of-grid drivers start behind everyone, in qualifying
    order among themselves. Others close up the gaps."""
    key = quali_pos.astype(float).copy()
    for i, d in enumerate(drivers):
        pen = penalties.get(d)
        if pen == BACK:
            key[:, i] = 1000 + quali_pos[:, i]
        elif pen:
            key[:, i] = quali_pos[:, i] + pen + 0.5  # behind whoever now holds that slot
    return key.argsort(axis=1).argsort(axis=1) + 1


def simulate(q_gap: pd.Series, r_gap: pd.Series, dnf: pd.Series, p_sc: float, laps: int, sims: int,
             rng: np.random.Generator, penalties: dict | None = None,
             rain_quali: float = 0.0, rain_race: float = 0.0, known_grid: np.ndarray | None = None
             ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(qualifying positions, race grid, finishing positions), each sims x drivers,
    1-based; DNF = 0. The race grid is qualifying with the grid penalties applied.
    rain_quali / rain_race: chance that session is wet (then it is far less predictable).
    known_grid: the real starting grid (one slot per driver) once qualifying has run;
    qualifying is then not simulated."""
    d = len(q_gap)
    drivers = list(q_gap.index)
    wet_q = (rng.random(sims) < rain_quali)[:, None]
    wet_r = (rng.random(sims) < rain_race)[:, None]
    if known_grid is not None:
        quali_pos = grid = np.tile(np.asarray(known_grid, dtype=int), (sims, 1))
    else:
        qtime = q_gap.to_numpy() + rng.normal(0, 1, (sims, d)) * np.where(wet_q, WET_SIGMA_QUALI, SIGMA_QUALI)
        quali_pos = qtime.argsort(axis=1).argsort(axis=1) + 1
        grid = apply_penalties(quali_pos, drivers, penalties or {})

    pace = r_gap.to_numpy() + rng.normal(0, 1, (sims, d)) * np.where(wet_r, WET_SIGMA_RACE_PACE, SIGMA_RACE_PACE)
    total_sd = np.where(wet_r, WET_SIGMA_RACE_TOTAL, SIGMA_RACE_TOTAL) / 2
    sc = rng.random(sims) < np.where(wet_r[:, 0], max(p_sc, WET_SC), p_sc)
    sc_lap = rng.integers(5, laps - 5, sims)
    before = np.where(sc, sc_lap, laps)[:, None]
    t = pace * before + GRID_COST_S * (grid - 1) + rng.normal(0, 1, (sims, d)) * total_sd
    # safety car: the order holds, the gaps collapse to SC_RESTART_GAP_S per car
    order_at_sc = t.argsort(axis=1).argsort(axis=1)
    t = np.where(sc[:, None], order_at_sc * SC_RESTART_GAP_S, t)
    t = t + pace * (laps - before) + rng.normal(0, 1, (sims, d)) * total_sd
    # every place gained over the grid position had to be won on track and costs time
    gained = np.maximum(0, grid - (t.argsort(axis=1).argsort(axis=1) + 1))
    t = t + OVERTAKE_COST_S * gained
    p_dnf = np.where(wet_r, np.minimum(dnf.to_numpy() * WET_DNF_MULT, WET_DNF_MAX), dnf.to_numpy())
    out = rng.random((sims, d)) < p_dnf
    t[out] = np.inf
    finish = t.argsort(axis=1).argsort(axis=1) + 1
    finish[out] = 0
    return quali_pos, grid, finish


def summarize(drivers: list[str], teams: dict, quali_pos: np.ndarray, grid: np.ndarray, finish: np.ndarray,
              q_gap: pd.Series, r_gap: pd.Series, dnf: pd.Series) -> tuple[pd.DataFrame, pd.DataFrame]:
    q = pd.DataFrame({
        "driver": drivers, "team": [teams.get(d, "?") for d in drivers],
        "gap_s": q_gap.to_numpy(),
        "pole": (quali_pos == 1).mean(axis=0), "top3": (quali_pos <= 3).mean(axis=0),
        "q3": (quali_pos <= 10).mean(axis=0), "exp_grid": quali_pos.mean(axis=0),
    }).sort_values("exp_grid").reset_index(drop=True)
    fin = np.where(finish == 0, np.nan, finish)
    r = pd.DataFrame({
        "driver": drivers, "team": [teams.get(d, "?") for d in drivers],
        "pace_gap": r_gap.to_numpy(), "exp_start": grid.mean(axis=0),
        "win": (finish == 1).mean(axis=0), "podium": ((finish >= 1) & (finish <= 3)).mean(axis=0),
        "points": ((finish >= 1) & (finish <= 10)).mean(axis=0), "dnf": dnf.to_numpy(),
        "median_pos": np.nanmedian(fin, axis=0),
        "exp_pos": np.nanmean(fin, axis=0),
    }).sort_values(["exp_pos"]).reset_index(drop=True)
    return q, r


def pct(x: float) -> str:
    return "<1%" if 0 < x < 0.005 else f"{x:.0%}"


def print_report(event: str, practice_info: list[str], q: pd.DataFrame, r: pd.DataFrame,
                 p_sc: float, sims: int, rain_quali: float = 0.0, rain_race: float = 0.0) -> None:
    print(f"\n{event} — prediction from {', '.join(practice_info)}  ({sims:,} simulations)\n")
    print(f"QUALIFYING  (chance of rain {rain_quali:.0%})")
    print(f"  {'#':>2} {'drv':<4} {'team':<17} {'gap':>7} {'pole':>5} {'top3':>5} {'Q3':>5}")
    for i, x in q.iterrows():
        print(f"  {i + 1:>2} {x.driver:<4} {x.team[:17]:<17} {x.gap_s:>+6.3f}s {pct(x.pole):>5} {pct(x.top3):>5} {pct(x.q3):>5}")
    print(f"\nRACE  (chance of rain {rain_race:.0%}; chance of a safety car {p_sc:.0%})")
    print(f"  {'#':>2} {'drv':<4} {'team':<17} {'pace':>7} {'win':>5} {'podium':>6} {'points':>6} {'DNF':>5}")
    for i, x in r.iterrows():
        print(f"  {i + 1:>2} {x.driver:<4} {x.team[:17]:<17} {x.pace_gap:>+6.3f}s {pct(x.win):>5} "
              f"{pct(x.podium):>6} {pct(x.points):>6} {pct(x.dnf):>5}")


def main() -> int:
    sys.stdout.reconfigure(errors="replace")
    ap = argparse.ArgumentParser(description="Predict qualifying and race from practice")
    ap.add_argument("--round", type=int, required=True)
    ap.add_argument("--sims", type=int, default=20000)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--laps", type=int, help="race distance in laps (default: known circuits, else 60)")
    ap.add_argument("--penalty", action="append", metavar="DRIVER:PLACES",
                    help="race grid penalty, repeatable: --penalty HAM:10 --penalty VER:back")
    ap.add_argument("--rain-quali", type=float, default=0.0, help="chance qualifying is wet, 0-1")
    ap.add_argument("--rain-race", type=float, default=0.0, help="chance the race is wet, 0-1")
    a = ap.parse_args()
    try:
        penalties = parse_penalties(a.penalty)
        event, location, names, laps = load_practice(a.round)
    except PredictError as exc:
        print(f"Can't predict yet: {exc}")
        return 2

    # Entry list = the drivers in the last practice session (FP1 rookies drop out).
    last = laps[laps["session"] == names[-1]]
    drivers = sorted(last["driver"].dropna().unique())
    teams = last.drop_duplicates("driver").set_index("driver")["team"].to_dict()
    circuit = CIRCUITS.get(location, location)

    con = duckdb.connect(str(db.DB_PATH), read_only=True)
    try:
        form = season_form(con, a.round)
        dnf_team = dnf_rates(con)
        p_sc = sc_chance(con, circuit)
    finally:
        con.close()

    q_practice = quali_pace(laps)
    ref_lap = float(q_practice.min()) if q_practice.notna().any() else 80.0
    prior_s = form * ref_lap  # fraction of a lap -> seconds at this circuit
    for d in drivers:  # no season form (stand-in / rookie): the teammate's, plus a margin
        mates = [m for m in drivers if m != d and teams.get(m) == teams.get(d) and m in prior_s]
        if d not in prior_s and mates:
            prior_s[d] = prior_s[mates].mean() + NEW_DRIVER_S
    r_practice, lr_counts = race_pace(laps, drivers)
    q_gap = blend(q_practice, prior_s, W_QUALI_PRACTICE, drivers)
    # trust each driver's long runs by how many laps back them (few laps -> lean on season form)
    w_race = W_RACE_PRACTICE * lr_counts / (lr_counts + LONG_RUN_SHRINK)
    r_gap = blend(r_practice, prior_s, w_race, drivers)
    dnf = pd.Series([dnf_team.get(teams.get(d), dnf_team.mean()) for d in drivers], index=drivers)

    race_laps = a.laps or RACE_LAPS.get(circuit, 60)
    unknown = sorted(set(penalties) - set(drivers))
    if unknown:
        print(f"Can't predict: no driver {', '.join(unknown)} in this race (entry: {', '.join(drivers)}).")
        return 2
    quali_pos, grid, finish = simulate(q_gap, r_gap, dnf, p_sc, race_laps, a.sims,
                                       np.random.default_rng(a.seed), penalties, a.rain_quali, a.rain_race)
    # retirement and safety car chances including the wet weather, for the tables
    dnf_shown = (1 - a.rain_race) * dnf + a.rain_race * np.minimum(dnf * WET_DNF_MULT, WET_DNF_MAX)
    p_sc_shown = (1 - a.rain_race) * p_sc + a.rain_race * max(p_sc, WET_SC)
    q, r = summarize(drivers, teams, quali_pos, grid, finish, q_gap, r_gap, dnf_shown)

    info = [n.replace("Practice ", "FP") + (" (wet)" if laps.loc[laps["session"] == n, "wet"].any() else "")
            for n in names]
    print_report(event, info, q, r, p_sc_shown, a.sims, a.rain_quali, a.rain_race)
    if penalties:
        print("  grid penalties: " + ", ".join(f"{d} {'back of grid' if v == BACK else f'+{v} places'}"
                                               for d, v in penalties.items()))
    print(f"\n  practice coverage: one-lap pace for {q_practice.notna().sum()} drivers, "
          f"long runs for {r_practice.notna().sum()} drivers; the rest use season form only")
    OUT_DIR.mkdir(exist_ok=True)
    q.to_csv(OUT_DIR / f"predict_R{a.round:02d}_quali.csv", index=False)
    r.to_csv(OUT_DIR / f"predict_R{a.round:02d}_race.csv", index=False)
    html = write_report(OUT_DIR / "predictions", a.round, event, info, drivers, teams, quali_pos, grid,
                        finish, q, r, q_gap, r_gap, p_sc_shown, penalties, a.sims, a.rain_quali, a.rain_race)
    print(f"\n  charts: {html}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
