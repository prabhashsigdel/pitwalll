"""Builds the predictions responses from the forecasts / forecast_drivers tables written by
src/forecast.py, scored against the classification once a race has run."""

import json
import math

import pandas as pd

import queries
from api import prediction_schemas as p
from api.season import RACE_DONE_AFTER, STATUS_TEXT, _iso, _need, _now, _race_date, _sessions, _team, short_names

STAGES = ["pre", "practice", "quali"]
WAITS_FOR = {"practice": "Practice 3", "quali": "Qualifying"}  # stage -> the session it needs
SPRINT_WAITS_FOR = {"practice": "Practice 1", "quali": "Qualifying"}


def _num(v) -> float | None:
    return None if v is None or (isinstance(v, float) and math.isnan(v)) else float(v)


def _forecasts(t: dict) -> tuple[pd.DataFrame, pd.DataFrame]:
    f = queries.season_rows(t.get("forecasts", pd.DataFrame()))
    d = queries.season_rows(t.get("forecast_drivers", pd.DataFrame()))
    return f, d


def _actual(t: dict, rnd: int) -> pd.DataFrame:
    """driver -> actual (text) and actual_pos for a finished race; empty before it."""
    c = queries.season_rows(t.get("classification", pd.DataFrame()))
    r = c[(c["session"] == "race") & (c["round"] == rnd)] if len(c) else c
    if r.empty:
        return pd.DataFrame(columns=["actual", "actual_pos"])
    cp = r["classified_position"].astype(str)
    text = [STATUS_TEXT.get(x, x if x.isdigit() else "NC") for x in cp]
    pos = [int(x) if x.isdigit() else None for x in cp]
    return pd.DataFrame({"actual": text, "actual_pos": pos}, index=r["driver"])


def _score(rows: pd.DataFrame, actual: pd.DataFrame) -> p.Score | None:
    if actual.empty or "actual_pos" not in actual or not (actual["actual_pos"] == 1).any():
        return None
    winner = actual.index[actual["actual_pos"] == 1][0]
    fav = rows.sort_values("win", ascending=False).iloc[0]
    top3 = set(rows.sort_values("exp_pos").head(3)["driver"])
    podium = set(actual.index[actual["actual_pos"].fillna(99) <= 3])
    both = rows.join(actual, on="driver").dropna(subset=["actual_pos"])
    win_chance = rows.loc[rows["driver"] == winner, "win"]
    return p.Score(favourite=fav.driver, favourite_won=fav.driver == winner, winner=winner,
                   winner_chance=float(win_chance.iloc[0]) if len(win_chance) else 0.0,
                   podium_hits=len(top3 & podium),
                   mae=float((both["exp_pos"] - both["actual_pos"]).abs().mean()) if len(both) else None)


def _status(sch: pd.DataFrame) -> dict[int, str]:
    out, current_found, now = {}, False, _now()
    for row in sch.sort_values("round").to_dict("records"):
        race = next((u for n, u in _sessions(row) if n == "Race"), None)
        done = race is not None and race + RACE_DONE_AFTER < now
        out[int(row["round"])] = "past" if done else ("upcoming" if current_found else "current")
        current_found = current_found or not done
    return out


def _latest(f: pd.DataFrame, rnd: int) -> pd.Series | None:
    mine = f[f["round"] == rnd]
    if mine.empty:
        return None
    return mine.assign(o=mine["stage"].map(STAGES.index)).sort_values("o").iloc[-1]


# ---------------------------------------------------------------------------
# /api/predictions
# ---------------------------------------------------------------------------
def index(t: dict) -> p.PredictionIndex:
    sch = _need(t, "schedule").sort_values("round")
    f, d = _forecasts(t)
    short, status = short_names(sch), _status(sch)
    rounds, scored = [], []
    for row in sch.itertuples():
        rnd = int(row.round)
        mine = f[f["round"] == rnd] if len(f) else f
        actual = _actual(t, rnd)
        for s in mine.itertuples():  # every stage, for the season record
            sc = _score(d[(d["round"] == rnd) & (d["stage"] == s.stage)], actual)
            if sc:
                scored.append((s.stage, sc))
        last = _latest(f, rnd) if len(f) else None
        if last is None and status[rnd] == "past":
            continue  # no forecast was ever made for it
        rows = d[(d["round"] == rnd) & (d["stage"] == last["stage"])] if last is not None else pd.DataFrame()
        fav = rows.sort_values("win", ascending=False).iloc[0] if len(rows) else None
        rounds.append(p.PredictionRound(
            round=rnd, event_name=row.event_name, short_name=short[rnd], country_code=row.country_code,
            date=_race_date(sch.set_index("round").loc[rnd]), status=status[rnd],
            stages=[p.StageRef(stage=s.stage, backtest=bool(s.backtest))
                    for s in mine.assign(o=mine["stage"].map(STAGES.index)).sort_values("o").itertuples()] if len(mine) else [],
            favourite=fav.driver if fav is not None else None,
            favourite_chance=float(fav.win) if fav is not None else None,
            winner=actual.index[actual["actual_pos"] == 1][0] if (actual.get("actual_pos") == 1).any() else None,
            score=_score(rows, actual) if len(rows) else None))
    record = []
    for stage in STAGES:
        sc = [x for s, x in scored if s == stage]
        if sc:
            maes = [x.mae for x in sc if x.mae is not None]
            record.append(p.StageRecord(
                stage=stage, races=len(sc), favourite_won=sum(x.favourite_won for x in sc),
                podium_hits=sum(x.podium_hits for x in sc) / len(sc),
                winner_chance=sum(x.winner_chance for x in sc) / len(sc),
                mae=sum(maes) / len(maes) if maes else None))
    return p.PredictionIndex(season=queries.SEASON, rounds=rounds, record=record)


# ---------------------------------------------------------------------------
# /api/predictions/{round}
# ---------------------------------------------------------------------------
def _people(t: dict) -> tuple[dict, dict]:
    """(driver -> full name, team -> colour) from the latest classification rows."""
    c = queries.season_rows(t.get("classification", pd.DataFrame())).sort_values("round")
    names = c.groupby("driver")["full_name"].last().to_dict()
    colours = c.groupby("team")["team_color"].last().to_dict()
    return names, colours


def _pending(row: dict, have: set[str]) -> list[p.PendingStage]:
    """Stages not made yet, with the session each one waits for."""
    sess = dict(_sessions(row))
    waits = SPRINT_WAITS_FOR if "sprint" in str(row.get("event_format")) else WAITS_FOR
    return [p.PendingStage(stage=stage, after=waits[stage], utc=_iso(sess[waits[stage]]))
            for stage in ["practice", "quali"] if stage not in have and waits[stage] in sess]


def grid_text(grid: float, known: bool) -> str:
    """The starting slot exactly as the table shows it: "P6" when known, "5.6" on average otherwise."""
    return f"P{grid:.0f}" if known else f"{grid:.1f}"


def wildcard_text(w: dict, row) -> str:
    """The line under each "drivers to watch" heading, rebuilt from the same driver row the
    table reads (stored forecasts say "from around P5" off the expected finish, which read as a
    start and disagreed with the table). The heading names the kind, so no prefix here."""
    if row is None:
        return w["text"]
    kind = w["kind"]
    if kind == "favourite":
        return f"Off the podium in {1 - row.podium:.0%} of races"
    if kind == "longshot":
        start = "starting " + grid_text(row.grid, bool(row.grid_known)) if row.grid_known else f"from an average grid of {row.grid:.1f}"
        return f"Podium in {row.podium:.0%} of races, {start}"
    if kind in ("specialist", "struggles"):
        return f"{row.affinity:+.1f} places on their usual finish in past visits"
    if kind == "reliability":
        return f"{row.team} have retired in {row.dnf:.0%} of starts this season"
    return w["text"]


def detail(t: dict, rnd: int) -> p.PredictionDetail | None:
    sch = _need(t, "schedule")
    f, d = _forecasts(t)
    mine = f[f["round"] == rnd] if len(f) else f
    if rnd not in set(sch["round"]) or mine.empty:
        return None
    e = sch.set_index("round").loc[rnd]
    status = _status(sch)[rnd]
    actual = _actual(t, rnd)
    names, colours = _people(t)
    stages = []
    for s in mine.assign(o=mine["stage"].map(STAGES.index)).sort_values("o").itertuples():
        rows = d[(d["round"] == rnd) & (d["stage"] == s.stage)].sort_values("exp_pos")
        out = json.loads(s.outliers or "{}")
        drivers = []
        by_code = {r.driver: r for r in rows.itertuples()}
        for r in rows.join(actual, on="driver").itertuples():
            drivers.append(p.DriverForecast(
                code=r.driver, full_name=names.get(r.driver, r.driver), team=_team(r.team, colours.get(r.team)),
                grid=float(r.grid), grid_known=bool(r.grid_known), q_gap=_num(r.q_gap), pace_gap=_num(r.pace_gap),
                affinity=_num(r.affinity) or 0.0, pole=_num(r.pole), win=float(r.win), podium=float(r.podium),
                points=float(r.points), dnf=float(r.dnf), exp_pos=float(r.exp_pos), p10=_num(r.p10), p90=_num(r.p90),
                actual=r.actual if isinstance(r.actual, str) else None,
                actual_pos=int(r.actual_pos) if _num(r.actual_pos) is not None else None))
        stages.append(p.StageForecast(
            stage=s.stage, backtest=bool(s.backtest), sessions=json.loads(s.sessions or "[]"),
            sims=int(s.sims), race_laps=int(s.race_laps), history_visits=int(s.history_visits),
            p_sc=float(s.p_sc), p_vsc=float(s.p_vsc), p_red=float(s.p_red), p_lap1_sc=float(s.p_lap1_sc),
            rain_race=float(s.rain_race), exp_dnfs=float(s.exp_dnfs), p_upset=_num(s.p_upset),
            penalties=json.loads(s.penalties or "{}"),
            circuit_notes=[p.CircuitNote(season=n["season"], text=n["text"], calm=bool(n.get("calm")))
                           for n in out.get("circuit", [])],
            wildcards=[p.Wildcard(code=w["driver"], kind=w["kind"], text=wildcard_text(w, by_code.get(w["driver"])))
                       for w in out.get("drivers", [])],
            drivers=drivers, score=_score(rows, actual)))
    return p.PredictionDetail(
        round=rnd, event_name=e["event_name"], short_name=short_names(sch)[rnd], country_code=e["country_code"],
        date=_race_date(e), circuit=str(mine["circuit"].iloc[0]), status=status, stages=stages,
        pending=[] if status == "past" else _pending(e.to_dict(), set(mine["stage"])))
