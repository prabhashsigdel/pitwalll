"""/api/races/{round}/practice: what FP1-FP3 said, from the practice_laps table (src/practice.py).

- each session's timesheet: best lap, gap, laps run, the tyre the best lap was on
- one-lap pace: best soft laps, corrected for track evolution between sessions (predict.quali_pace)
- long-run pace: the forecast's fit of race-pace runs (predict.race_pace), plus each
  driver's longest run as a lap-by-lap trace
- tyre wear per compound from those long runs (the same fit's tyre-age slopes)
"""

import warnings

import pandas as pd
import statsmodels.formula.api as smf

import predict
import queries
from api import schemas
from api.race import num, team

SHORT = {"Practice 1": "FP1", "Practice 2": "FP2", "Practice 3": "FP3"}


def _team_of(colors: dict, laps: pd.DataFrame, strategies: pd.DataFrame):
    """driver -> Team. OpenF1 and FastF1 spell a few team names differently, so a name we
    have no colour for falls back to the driver's team in our own race data."""
    latest = (queries.season_rows(strategies).sort_values("round").groupby("driver")["team"].last()
              if not strategies.empty else pd.Series(dtype=str))
    out = {}
    for drv, name in laps.groupby("driver")["team"].last().items():
        out[drv] = team(name if name in colors else latest.get(drv, name), colors)
    return out


def _sessions(laps: pd.DataFrame, teams: dict) -> list[schemas.PracticeSession]:
    out = []
    for name in [s for s in predict.QUALI_WEIGHT if s in set(laps["session"])]:
        s = laps[laps["session"] == name]
        best = s.loc[s.groupby("driver")["lap_duration"].idxmin()].sort_values("lap_duration")
        top = float(best["lap_duration"].iloc[0])
        counts = s.groupby("driver").size()
        out.append(schemas.PracticeSession(
            name=SHORT.get(name, name), wet=bool(s["wet"].any()), laps=len(s),
            results=[schemas.PracticeTime(driver=r.driver, team=teams[r.driver], best=float(r.lap_duration),
                                          gap=float(r.lap_duration) - top, laps=int(counts[r.driver]),
                                          compound=r.compound)
                     for r in best.itertuples()]))
    return out


def _one_lap(laps: pd.DataFrame, teams: dict) -> list[schemas.PracticePace]:
    dry_soft = laps[~laps["wet"] & (laps["compound"] == "SOFT")]
    if dry_soft.empty:
        return []
    pace = predict.quali_pace(laps).dropna().sort_values()
    return [schemas.PracticePace(driver=d, team=teams[d], gap=float(v - pace.iloc[0]), laps=None)
            for d, v in pace.items()]


def _long_runs(laps: pd.DataFrame, teams: dict) -> tuple[list[schemas.LongRun], list[schemas.LongRunCompound]]:
    drivers = sorted(teams)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        pace, counts = predict.race_pace(laps, drivers)
    lr = predict.long_run_laps(laps, drivers)
    if pace.empty or lr.empty:
        return [], []
    pace = pace.sort_values()
    rows = []
    for drv, off in pace.items():
        mine = lr[lr["driver"] == drv]
        # the driver's longest run (fastest average on a tie) as the trace
        runs = mine.groupby("stint_id").agg(n=("lap_duration", "size"), avg=("lap_duration", "mean"))
        best = runs.sort_values(["n", "avg"], ascending=[False, True]).index[0]
        run = mine[mine["stint_id"] == best].sort_values("stint_lap")
        rows.append(schemas.LongRun(
            driver=drv, team=teams[drv], gap=float(off - pace.iloc[0]), laps=int(counts.get(drv, 0)),
            run=schemas.LongRunTrace(session=SHORT.get(run["session"].iloc[0], run["session"].iloc[0]),
                                     compound=run["compound"].iloc[0], avg=float(run["lap_duration"].mean()),
                                     times=[float(x) for x in run["lap_duration"]])))
    fit_laps = lr[lr["driver"].isin(pace.index)]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        fit = smf.ols(predict.LONG_RUN_FORMULA, data=fit_laps).fit()
    compounds = []
    for comp in ("SOFT", "MEDIUM", "HARD"):
        key = f"C(compound)[{comp}]:tyre_age"
        n = int((fit_laps["compound"] == comp).sum())
        if key in fit.params and n:
            compounds.append(schemas.LongRunCompound(compound=comp, deg_per_lap=num(fit.params[key]), laps=n))
    return rows, compounds


def practice(t: dict, colors: dict, rnd: int) -> schemas.Practice:
    laps = queries.season_rows(t["practice_laps"])
    laps = laps[laps["round"] == rnd] if not laps.empty else laps
    if laps.empty:
        return schemas.Practice(round=rnd, sessions=[], one_lap=[], long_run=[], compounds=[])
    teams = _team_of(colors, laps, t["strategies"])
    long_run, compounds = _long_runs(laps, teams)
    return schemas.Practice(round=rnd, sessions=_sessions(laps, teams), one_lap=_one_lap(laps, teams),
                            long_run=long_run, compounds=compounds)
