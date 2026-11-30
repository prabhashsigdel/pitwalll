"""What to expect at a circuit, for /api/circuit-odds: track facts, race-day weather
(src/race_weather.py), this season's tyre wear and strategy here, and how much the start
order matters (Jolpica results 2022 on, plus our own classification for this season).

Everything is keyed by (season, round) through the safety car history (sc_race_summary),
whose circuit keys and names the rest of the circuits page already uses.
"""

import pandas as pd

import history
import queries
from api import safety_schemas as s
from api.race import num

HIGH_DEG, LOW_DEG = 1.25, 0.8  # a circuit's wear against the season's median track
WET_RACE = 0.05                # wet-lap share above which the race page calls a race unreliable: no wear reading


def _results(t: dict, races: pd.DataFrame) -> pd.DataFrame:
    """Race results since 2022 with the circuit key: season, round, circuit_key, grid, position."""
    frames = []
    for season in sorted(set(races["season"]) - {queries.SEASON}):
        try:
            r = history.season_results(int(season))  # cache/jolpica; fetched once per finished season
        except Exception:  # offline and not cached: that season just has no start stats
            continue
        frames.append(r[["season", "round", "grid", "position"]])
    c = queries.season_rows(t["classification"])
    if not c.empty:
        c = c[c["session"].astype(str).str.lower() == "race"]
        frames.append(pd.DataFrame({"season": c["season"], "round": c["round"],
                                    "grid": c["grid"].where(c["grid"] > 0),
                                    "position": pd.to_numeric(c["classified_position"], errors="coerce")}))
    if not frames:
        return pd.DataFrame(columns=["season", "round", "circuit_key", "grid", "position"])
    out = pd.concat(frames, ignore_index=True)
    return out.merge(races[["season", "round", "circuit_key"]], on=["season", "round"])


def _starts(res: pd.DataFrame) -> s.Starts | None:
    if res.empty:
        return None
    wins = res[res["position"] == 1]
    finished = res.dropna(subset=["grid", "position"])
    return s.Starts(
        races=int(res[["season", "round"]].drop_duplicates().shape[0]),
        pole_wins=int((wins["grid"] == 1).sum()),
        winner_grid=num(wins["grid"].mean()),
        places_moved=num((finished["grid"] - finished["position"]).abs().mean()),
    )


def _weather(w: pd.DataFrame) -> s.Weather | None:
    if w.empty:
        return None
    return s.Weather(races=len(w), rain_races=int(w["rain"].sum()), air_temp=num(w["air_temp"].mean()),
                     track_temp=num(w["track_temp"].mean()))


def _tyres(t: dict, rnd: int | None) -> s.Tyres | None:
    """This season's race here: wear per compound against the season's median track, and
    how the field and the winner ran it."""
    deg = queries.season_rows(t["tyre_deg"])
    if rnd is None or deg.empty or rnd not in set(deg["round"]):
        return None
    eff = queries.season_rows(t["race_effects"])
    wet_rounds = set(eff.loc[eff["wet_pct"].fillna(0) > WET_RACE, "round"]) if not eff.empty else set()
    deg = deg[~deg["low_confidence"].fillna(True).astype(bool)]
    median = deg[~deg["round"].isin(wet_rounds)].groupby("compound")["deg_per_lap"].median()
    wet = rnd in wet_rounds
    here = pd.Series(dtype=float) if wet else deg[deg["round"] == rnd].set_index("compound")["deg_per_lap"]
    ratios = [here[c] / median[c] for c in here.index if median.get(c, 0) > 0]
    ratio = sum(ratios) / len(ratios) if ratios else None
    level = None if ratio is None else "high" if ratio >= HIGH_DEG else "low" if ratio <= LOW_DEG else "medium"
    strat = queries.season_rows(t["strategies"])
    strat = strat[strat["round"] == rnd] if not strat.empty else strat
    fin = strat[strat["finished"].astype(bool)] if not strat.empty else strat
    win = strat[strat["finish_position"] == 1] if not strat.empty else strat
    return s.Tyres(
        wet=wet, level=level, vs_season=num(ratio),
        compounds=[s.CompoundWear(compound=c, deg_per_lap=float(v)) for c, v in here.items()],
        stops=num(fin["n_stops"].median()) if len(fin) else None,
        winner=None if win.empty else str(win["compound_sequence"].iloc[0]),
    )


def facts(t: dict, races: pd.DataFrame, calendar: dict[str, int], outlines: dict[int, tuple]) -> dict[int, s.Facts]:
    """circuit_key -> Facts. calendar: circuit name -> this season's round; outlines: that
    round -> (length_km, corners)."""
    weather = t.get("race_weather", pd.DataFrame())
    res = _results(t, races)
    out = {}
    for key, g in races.groupby("circuit_key"):
        last = g.sort_values(["season", "round"]).iloc[-1]
        rnd = calendar.get(last["circuit_name"])
        length, corners = outlines.get(rnd, (None, None))
        w = weather[weather["circuit_key"] == key] if not weather.empty else weather
        out[int(key)] = s.Facts(
            laps=int(last["total_laps"]) if pd.notna(last["total_laps"]) else None,
            length_km=length, corners=corners, weather=_weather(w), tyres=_tyres(t, rnd),
            starts=_starts(res[res["circuit_key"] == key]))
    return out
