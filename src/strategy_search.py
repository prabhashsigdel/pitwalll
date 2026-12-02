"""The fastest strategy the race model can find for one driver ("Best possible" on the
Strategy Sim page).

It prices plans the same way sim.run_whatif does (same laps, pit losses, tyre model and
red flag handling), but loads the race once and only compares lap-time sums, so it can
try a few thousand plans in about a second:
  - every one-stop: each ordered pair of different modelled compounds, every pit lap
  - two-stops: every compound triple using at least two compounds, pit laps on a coarse
    grid, then the best few refined lap by lap
In a red flag race the best few are re-run through sim.run_whatif, whose restart
handling decides the real finish. A plan breaks no rule sim.run_whatif enforces (two dry compounds, modelled compounds
only, at least MIN_STINT laps a stint). Cars still run alone: no traffic, no reactions.
"""

from itertools import product

import numpy as np
import pandas as pd

import sim
from sim import SEASON

MIN_STINT = 5  # laps; shorter stints are never a real plan
COARSE_STEP = 3  # two-stop pit laps are tried every few laps first ...
REFINE = 2  # ... then +-this many laps around the best few
KEEP_FOR_REFINE = 6
RESCORE_RED = 8  # red flag races: plans re-run through sim.run_whatif


class Context:
    """Everything one driver's plans are priced against, loaded once."""

    def __init__(self, con, models: dict, rnd: int, driver: str, season_laps: pd.DataFrame | None = None):
        m = models.get(rnd)
        if m is None:
            raise sim.WhatIfError(f"No model for round {rnd}.")
        laps = season_laps if season_laps is not None else con.execute(sim.LAPS_SQL, [SEASON]).df()
        laps = laps[laps["round"] == rnd]
        d = laps[laps["driver"] == driver].sort_values("lap_number")
        if d.empty:
            raise sim.WhatIfError(f"{driver} has no laps in round {rnd}.")
        if f"driver_{driver}" not in m.p.index:
            raise sim.WhatIfError(f"{driver} has too few clean laps in this race for a pace baseline.")
        used = set(laps["compound"].dropna()) & sim.DRY
        self.compounds = sorted(c for c in used if f"slope:{c}" in m.p.index)
        if len(self.compounds) < 2:
            raise sim.WhatIfError("This race's model prices fewer than two dry compounds.")
        self.m, self.d, self.driver, self.n = m, d, driver, len(d)
        self.field_median = laps[~laps["is_in"] & ~laps["is_out"]].groupby("lap_number")["lap_time"].median()
        green, sc = sim.pit_losses(m, laps, self.field_median)
        self.loss = {"green": float(np.median(green))}
        self.loss["sc"], self.loss["sc_source"] = ((float(np.median(sc)), "") if sc else (self.loss["green"] / 2, ""))
        self.first_age = sim.start_age(d[d["stint"] == d["stint"].iloc[0]])
        # sim.simulate_plan's per-lap inputs as plain lists (pandas row lookups were 90% of the time)
        rows = d.set_index("lap_number")
        self.laps = [int(x) for x in rows.index]
        self.neutral = dict(zip(self.laps, rows["neutral"].astype(bool)))
        self.fixed: dict[int, float | None] = {}  # laps whose time doesn't depend on the plan
        for lap, r in rows.iterrows():
            median = self.field_median.get(lap, np.nan)
            if r["neutral"] and (r["is_in"] or r["is_out"]) and not r["red"] and pd.notna(median):
                self.fixed[lap] = float(median)
            elif lap == 1 or r["neutral"] or r["after_red"]:
                self.fixed[lap] = None if pd.isna(r["lap_time"]) else float(r["lap_time"])
        self.segment = dict(zip(self.laps, rows["segment"]))
        self._model: dict[tuple[str, int, int], float | None] = {}
        self.real_time = self._time(sim.real_plan(d))

    def _lap(self, comp: str, age: int, lap: int) -> float | None:
        key = (comp, age, lap)
        if key not in self._model:
            self._model[key] = self.m.lap(self.driver, comp, age, lap, self.segment[lap])
        return self._model[key]

    def _time(self, plan: list[tuple[str, int, int, bool]]) -> float | None:
        """sim.simulate_plan's total for a plan [(compound, laps, start_age, free_stop)]."""
        total, lap = 0.0, self.laps[0]
        for i, (comp, n, start_age, free_stop) in enumerate(plan):
            for j in range(n):
                t = self.fixed[lap] if lap in self.fixed else self._lap(comp, start_age + j, lap)
                if t is None:
                    return None
                total += t
                lap += 1
            if i < len(plan) - 1 and not free_stop:
                total += self.loss["sc"] if self.neutral.get(lap - 1) or self.neutral.get(lap) else self.loss["green"]
        return total

    def price(self, plan: list[tuple[str, int]]) -> float | None:
        """Simulated race time minus the real strategy's (None when the model can't price it)."""
        wi = [(c, n, self.first_age if i == 0 else 1, False) for i, (c, n) in enumerate(plan)]
        wi, _ = sim.apply_red_flag_change(wi, self.d, None)
        t = self._time(wi)
        return None if t is None or self.real_time is None else t - self.real_time


def _valid(compounds: tuple[str, ...]) -> bool:
    return len(set(compounds)) >= 2


def one_stops(ctx: Context):
    for a, b in product(ctx.compounds, repeat=2):
        if a == b:
            continue
        for lap in range(MIN_STINT, ctx.n - MIN_STINT + 1):
            yield [(a, lap), (b, ctx.n - lap)]


def two_stops(ctx: Context, step: int, around: list[tuple[int, int]] | None = None):
    combos = [c for c in product(ctx.compounds, repeat=3) if _valid(c)]
    if around is None:
        pits = [(p1, p2) for p1 in range(MIN_STINT, ctx.n, step) for p2 in range(p1 + MIN_STINT, ctx.n - MIN_STINT + 1, step)]
    else:
        pits = sorted({(p1 + i, p2 + j) for p1, p2 in around for i in range(-REFINE, REFINE + 1) for j in range(-REFINE, REFINE + 1)
                       if MIN_STINT <= p1 + i and p1 + i + MIN_STINT <= p2 + j <= ctx.n - MIN_STINT})
    for a, b, c in combos:
        for p1, p2 in pits:
            yield [(a, p1), (b, p2 - p1), (c, ctx.n - p2)]


def _best(ctx: Context, plans) -> list[tuple[float, list[tuple[str, int]]]]:
    scored = [(t, p) for p in plans if (t := ctx.price(p)) is not None]
    return sorted(scored, key=lambda x: x[0])


def best_plan(con, models: dict, rnd: int, driver: str, season_laps: pd.DataFrame | None = None) -> dict:
    """{"plan": [(compound, laps)], "delta": s vs the real strategy, "tried": n plans}.
    season_laps: LAPS_SQL's result, when the caller already holds it."""
    ctx = Context(con, models, rnd, driver, season_laps)
    one = _best(ctx, one_stops(ctx))
    coarse = _best(ctx, two_stops(ctx, COARSE_STEP))
    seeds = [(p[0][1], p[0][1] + p[1][1]) for _, p in coarse[:KEEP_FOR_REFINE]]
    fine = _best(ctx, two_stops(ctx, 1, seeds)) if seeds else []
    every = sorted(one + coarse + fine, key=lambda x: x[0])
    if not every:
        raise sim.WhatIfError("No strategy could be priced for this driver.")
    tried = len(one) + len(coarse) + len(fine)
    if sim.red_flag_lap(ctx.d) is None:
        delta, plan = every[0]
        return {"plan": plan, "delta": float(delta), "tried": tried}
    # Red flag race: only time gained after the restart reaches the finish (sim.run_whatif
    # reorders the restart), so the lap-time sum can rank plans wrongly. Re-score the best
    # few the full way and keep the one that really finishes quickest.
    rescored = []
    for _, plan in every[:RESCORE_RED]:
        try:
            rescored.append((sim.run_whatif(con, models, rnd, driver, plan, season_laps=season_laps)["delta"], plan))
        except sim.WhatIfError:
            continue
    if not rescored:
        raise sim.WhatIfError("No strategy could be priced for this driver.")
    delta, plan = min(rescored, key=lambda x: x[0])
    return {"plan": plan, "delta": float(delta), "tried": tried}
