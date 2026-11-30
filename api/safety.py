"""/api/circuit-odds: safety car, VSC and red flag history per circuit (src/sc_history.py),
every visit since 2022 with the laps each neutralisation covered."""

import config
import queries
from api import circuit_facts
from api import safety_schemas as s
from api import season
from api.race import num, whole
from api.season import RACE_DONE_AFTER, _now, _sessions


def _calendar(t: dict) -> dict[str, int]:
    """sc_history circuit name -> this season's round there."""
    sched = queries.season_rows(t["schedule"])
    races = queries.season_rows(t["races"])
    held = dict(zip(races["round"], races["circuit"])) if not races.empty else {}
    out = {}
    for r in sched.itertuples():
        name = held.get(r.round) or config.LOCATION_CIRCUIT.get(r.location, r.location)
        out.setdefault(name, int(r.round))
    return out


def _next_round(t: dict) -> int | None:
    """The first round whose race hasn't finished yet."""
    now = _now()
    for _, r in queries.season_rows(t["schedule"]).sort_values("round").iterrows():
        race = next((u for n, u in _sessions(r.to_dict()) if n == "Race"), None)
        if race is not None and race + RACE_DONE_AFTER > now:
            return int(r["round"])
    return None


def _share(rows, col: str) -> float:
    return float(rows[col].astype(bool).mean()) if len(rows) else 0.0


def circuit_odds(t: dict) -> s.CircuitOdds:
    races, events = t["sc_races"], t["sc_events"]
    if races.empty:
        return s.CircuitOdds(seasons=[], overall=None, circuits=[])
    cal, next_round = _calendar(t), _next_round(t)
    outlined = season.circuits()  # None without the outlines file: no lengths or corner counts
    outlines = {c.round: (c.length_km, len(c.corners)) for c in outlined.circuits} if outlined else {}
    facts = circuit_facts.facts(t, races, cal, outlines)
    weather = t.get("race_weather")
    rain = ({(r.season, r.round): bool(r.rain) for r in weather.itertuples()}
            if weather is not None and not weather.empty else {})
    ev = {k: g.sort_values("start_lap") for k, g in events.groupby(["season", "round"])} if not events.empty else {}
    circuits = []
    for key, g in races.groupby("circuit_key"):
        g = g.sort_values(["season", "round"])
        name = g["circuit_name"].iloc[-1]
        visits = []
        for r in g.itertuples():
            e = ev.get((r.season, r.round))
            visits.append(s.Visit(
                season=int(r.season), round=int(r.round), event_name=r.event_name, total_laps=whole(r.total_laps),
                sc=int(r.n_sc), vsc=int(r.n_vsc), red=int(r.n_red), lap1_sc=bool(r.had_lap1_sc),
                started_behind_sc=bool(r.started_behind_sc), rain=rain.get((r.season, r.round)),
                events=[] if e is None else [s.Neutral(kind=x.kind, start_lap=whole(x.start_lap), end_lap=whole(x.end_lap))
                                             for x in e.itertuples()]))
        rnd = cal.get(name)
        circuits.append(s.CircuitHistory(
            key=int(key), name=name, round=rnd, next=rnd is not None and rnd == next_round,
            races=len(g), pct_sc=_share(g, "had_sc"), pct_vsc=_share(g, "had_vsc"), pct_red=_share(g, "had_red"),
            pct_any=float((g["had_sc"] | g["had_vsc"] | g["had_red"]).mean()),
            avg_sc=num(g["n_sc"].mean()) or 0.0, avg_vsc=num(g["n_vsc"].mean()) or 0.0,
            lap1_sc=int(g["had_lap1_sc"].sum()), facts=facts[int(key)], visits=visits))
    circuits.sort(key=lambda c: (-c.pct_any, -c.pct_sc, c.name))
    overall = s.Overall(races=len(races), pct_sc=_share(races, "had_sc"), pct_vsc=_share(races, "had_vsc"),
                        pct_red=_share(races, "had_red"),
                        pct_any=float((races["had_sc"] | races["had_vsc"] | races["had_red"]).mean()))
    return s.CircuitOdds(seasons=sorted(int(x) for x in races["season"].unique()), overall=overall, circuits=circuits)
