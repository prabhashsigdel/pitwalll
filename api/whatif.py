"""POST /api/sim/whatif: checks the request, runs sim.run_whatif, shapes the result.

Same rules as the Strategy Sim page: races marked unreliable are switched off,
and every rule break in sim.run_whatif comes back as its readable message.
"""

import numpy as np
import pandas as pd

import config
import queries
from api import schemas
from api.race import effects_row, race_laps, red_flag_laps, status_word, team, text

COMPOUNDS = {"S": "SOFT", "M": "MEDIUM", "H": "HARD", "SOFT": "SOFT", "MEDIUM": "MEDIUM", "HARD": "HARD"}


class Refused(ValueError):
    """A what-if that can't be run; the message is shown to the user as is."""


def compound(name: str) -> str:
    c = COMPOUNDS.get(name.strip().upper())
    if c is None:
        raise Refused(f"Unknown compound '{name}'. Use SOFT, MEDIUM or HARD (or S, M, H).")
    return c


def check(t: dict, req: schemas.WhatIfRequest) -> tuple[str, list[tuple[str, int]], str | None]:
    """Normalised (driver, plan, red_flag_compound), or Refused with a readable reason."""
    e = effects_row(t, req.round)
    if e is None:
        raise Refused(f"Round {req.round} has no race model.")
    if not bool(e["is_reliable"]):
        raise Refused(f"Round {req.round} is marked unreliable ({e['unreliable_reason']}), "
                      "so the strategy simulator is switched off for it.")
    if not req.stints:
        raise Refused("Add at least one stint.")
    driver = req.driver.strip().upper()
    # the cheap checks first, against the laps already in memory, so a request that can't
    # run never costs a simulation
    laps = race_laps(t, req.round)
    ran = int((laps["driver"] == driver).sum()) if not laps.empty else 0
    if ran == 0:
        raise Refused(f"{driver} has no laps in round {req.round}.")
    planned = sum(s.laps for s in req.stints)
    if planned != ran:
        raise Refused(f"Stints add up to {planned} laps; {driver} ran {ran}.")
    plan = [(compound(s.compound), s.laps) for s in req.stints]
    red_comp = compound(req.red_flag_compound) if req.red_flag_compound else None
    return driver, plan, red_comp


def plan_rows(plan) -> list[schemas.PlanStint]:
    return [schemas.PlanStint(compound=c, laps=int(n), start_age=int(age), red_flag_change=bool(free))
            for c, n, age, free in plan]


def finishing_order(r: dict, t: dict, colors: dict) -> list[schemas.OrderRow]:
    """Everyone's official time plus the what-if driver's new time, ordered like the
    Strategy Sim page tower (more laps first, then time)."""
    o = pd.concat([r["others"].assign(whatif=False),
                   pd.DataFrame([{"driver": r["driver"], "laps": r["laps"], "time": r["whatif_time"],
                                  "whatif": True}])], ignore_index=True)
    o = o[o["laps"] > 0]  # non-starters aren't in the race
    o = o.sort_values(["laps", "time"], ascending=[False, True]).reset_index(drop=True)
    lead_t, lead_n = o.loc[0, "time"], o.loc[0, "laps"]
    s = queries.season_rows(t["strategies"])
    s = s[s["round"] == r["round"]]
    teams = dict(zip(s["driver"], s["team"]))

    def gap(i: int, row) -> str:
        if np.isinf(row.time):
            return "DNF"
        if row.laps < lead_n:
            return f"+{int(lead_n - row.laps)} lap(s)"
        return "leader" if i == 0 else f"+{row.time - lead_t:.1f}s"

    actual = {**dict(zip(r["others"]["driver"], r["others"]["position"])), r["driver"]: r["actual_pos"]}
    return [schemas.OrderRow(position=i + 1, actual_position=_int(actual.get(row.driver)), driver=row.driver,
                             team=team(teams.get(row.driver), colors), gap=gap(i, row), whatif=bool(row.whatif))
            for i, row in enumerate(o.itertuples())]


def _int(v) -> int | None:
    return None if v is None or pd.isna(v) else int(v)


def elapsed(t: dict, rnd: int) -> pd.DataFrame:
    """Race time at the end of every lap: index lap, one column per driver."""
    laps = race_laps(t, rnd)
    if laps.empty:
        return pd.DataFrame()
    end = laps.assign(end=laps["lap_start_time"] + laps["lap_time"])
    return end.pivot_table(index="lap_number", columns="driver", values="end", aggfunc="first")


def cumulative(lap_deltas: dict[int, float]) -> pd.Series:
    """What-if minus real race time at the end of each lap."""
    return pd.Series(lap_deltas, dtype=float).sort_index().cumsum()


def stop_laps(plan) -> list[int]:
    """In-laps of a plan's real stops (free red flag tyre changes aren't stops)."""
    out, lap = [], 0
    for c, n, _age, free in plan[:-1]:
        lap += n
        if not free:
            out.append(lap)
    return out


def rejoins(r: dict, end: pd.DataFrame) -> list[schemas.Rejoin]:
    """Where each what-if stop drops the driver back in: their what-if race time at the end
    of the out-lap against everyone's real time at the end of that lap (rivals don't react)."""
    me, cum, out = r["driver"], cumulative(r["lap_deltas"]), []
    if end.empty or me not in end.columns:
        return out
    for k in stop_laps(r["whatif_plan"]):
        lap = k + 1
        if lap not in end.index or lap not in cum.index or pd.isna(end.at[lap, me]):
            continue
        mine = float(end.at[lap, me] + cum[lap])
        others = end.loc[lap].drop(me).dropna()
        ahead = others[others < mine]
        gap = None if ahead.empty else float(mine - ahead.max())
        out.append(schemas.Rejoin(stop_lap=k, position=1 + len(ahead), ahead=None if ahead.empty else str(ahead.idxmax()),
                                  gap_ahead_s=gap, clean_air=gap is None or gap >= config.TRAFFIC_GAP_S))
    return out


def rival_of(r: dict) -> str | None:
    """The car the driver really finished behind; for the winner, the runner-up."""
    o = r["others"]
    want = r["actual_pos"] - 1 if r["actual_pos"] > 1 else 2
    hit = o[o["position"] == want]
    return None if hit.empty else str(hit["driver"].iloc[0])


def rival_gap(r: dict, end: pd.DataFrame, rival: str | None) -> list[schemas.RivalLap]:
    me = r["driver"]
    if rival is None or end.empty or me not in end.columns or rival not in end.columns:
        return []
    cum = cumulative(r["lap_deltas"])
    real = (end[me] - end[rival]).dropna()
    return [schemas.RivalLap(lap=int(lap), real=float(g), whatif=float(g + cum[lap]))
            for lap, g in real.items() if lap in cum.index]


def per_lap(lap_deltas: dict[int, float]) -> list[schemas.LapDelta]:
    out, total = [], 0.0
    for lap, delta in sorted(lap_deltas.items()):
        total += delta
        out.append(schemas.LapDelta(lap=lap, delta=delta, cumulative=total))
    return out


def sim_warning(t: dict, rnd: int) -> str | None:
    races = queries.season_rows(t["races"])
    return queries.sim_reliability(queries.season_rows(t["sim_replay"]), races).get(rnd)


def options(t: dict, models: dict, colors: dict, race_row: pd.Series) -> schemas.SimOptions:
    """What the builder needs for one race: who can be simulated, which compounds the
    model can price, the red flag lap, and each finisher's real plan to start from."""
    rnd = int(race_row["round"])
    e = effects_row(t, rnd)
    m = models.get(rnd)
    laps = race_laps(t, rnd)
    used = set(laps["compound"].dropna())
    params = [] if m is None else m.p.index
    compounds = [c for c in queries.DRY if c in used and f"slope:{c}" in params]
    s = queries.season_rows(t["strategies"])
    fin = s[(s["round"] == rnd) & s["finished"].astype(bool)]
    # the official classification (after penalties), which the what-if is scored against
    official = official_positions(t, rnd)
    fin = fin.assign(finish_position=[official.get(d, p) for d, p in zip(fin["driver"], fin["finish_position"])])
    fin = fin.sort_values("finish_position")
    n_laps = laps.groupby("driver").size()
    ahead = gaps_ahead(t, rnd)
    drivers = [schemas.SimDriver(
        code=r.driver, team=team(r.team, colors), position=int(r.finish_position), laps=int(n_laps.get(r.driver, 0)),
        simulable=f"driver_{r.driver}" in params,
        real_plan=[schemas.StintIn(compound=COMPOUNDS.get(c, c), laps=int(n))
                   for c, n in zip(r.compound_sequence.split("-"), r.stint_lengths.split("-"))],
        gap_ahead_s=ahead.get(r.driver))
        for r in fin.itertuples()]
    reds = red_flag_laps(laps)
    return schemas.SimOptions(
        round=rnd, event_name=race_row["event_name"], total_laps=int(laps["lap_number"].max()) if not laps.empty else 0,
        reliable=bool(e is not None and e["is_reliable"]),
        unreliable_reason=None if e is None else text(e["unreliable_reason"]),
        sim_warning=sim_warning(t, rnd), compounds=compounds,
        red_flag_lap=reds[-1] if reds else None, neutral_laps=neutral_laps(t, rnd), drivers=drivers)


def neutral_laps(t: dict, rnd: int) -> list[schemas.NeutralLap]:
    """Laps the leader's timing marks as safety car or VSC (red flag laps are shown apart)."""
    full = t.get("laps_full", pd.DataFrame())
    if full.empty:
        return []
    full = full[full["round"] == rnd]
    out = []
    for lap, g in full.groupby("lap_number"):
        kind = status_word(g["track_status"])
        if kind in ("sc", "vsc"):
            out.append(schemas.NeutralLap(lap=int(lap), kind=kind))
    return out


def official_positions(t: dict, rnd: int) -> dict[str, int]:
    rr = queries.season_rows(t["race_results"])
    rr = rr[(rr["round"] == rnd) & rr["position"].notna()]
    return {d: int(p) for d, p in zip(rr["driver"], rr["position"])}


def gaps_ahead(t: dict, rnd: int) -> dict[str, float]:
    """Gap to the car directly ahead at the flag, for cars finishing on the same lap."""
    rr = queries.season_rows(t["race_results"])
    rr = rr[(rr["round"] == rnd) & rr["gap_to_winner_s"].notna()].sort_values("position")
    gaps = rr["gap_to_winner_s"].astype(float).diff()
    return {d: float(g) for d, g in zip(rr["driver"], gaps) if pd.notna(g)}


def response(r: dict, t: dict, colors: dict) -> schemas.WhatIf:
    warn = sim_warning(t, r["round"])
    red = r["red"]
    end = elapsed(t, r["round"])
    rival = rival_of(r)
    return schemas.WhatIf(
        round=r["round"], driver=r["driver"], reliable=bool(r["reliable"]), sim_warning=warn,
        delta=r["delta"], actual_time=r["actual_time"], whatif_time=r["whatif_time"],
        actual_pos=r["actual_pos"], pred_pos=r["pred_pos"], laps=r["laps"],
        real_plan=plan_rows(r["real_plan"]), whatif_plan=plan_rows(r["whatif_plan"]),
        pit_loss=schemas.PitLoss(**r["loss"], n_green_stops=r["n_green_stops"]),
        red=None if red is None else schemas.RedFlag(**red),
        notes=list(r["notes"]), finishing_order=finishing_order(r, t, colors),
        per_lap=per_lap(r["lap_deltas"]), rejoins=rejoins(r, end), rival=rival,
        rival_gap=rival_gap(r, end, rival))
