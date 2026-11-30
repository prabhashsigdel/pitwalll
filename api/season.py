"""Builds the season responses (schedule, results, standings) from the schedule and
classification tables written by src/championship.py."""

import json
import math
from datetime import datetime, timedelta, timezone

import pandas as pd

import queries
from api import season_schemas as s
from api.race import num, whole
from api.schemas import Team

RACE_DONE_AFTER = timedelta(hours=3)  # a race counts as finished 3h after its start
SESSION_LIVE_FOR = timedelta(hours=1)  # any other session is "live" for an hour after its start
CITY_NAMES = {"Miami Gardens": "Miami"}  # FastF1 location -> the name everyone uses
# Rounds run away from their usual country: FastF1 location -> the circuit fans know it by
# (2026's Bahrain Grand Prix ran at Sepang, Malaysia, so its flag is Malaysia's).
HELD_AT = {"Kuala Lumpur": "Sepang"}
# Official FIA lap lengths (km) by FastF1 location. The outlines are traced from qualifying
# position data, whose racing line runs ~1% short of the FIA centreline, so the length shown
# is the official one wherever we have it (Madrid's new circuit isn't listed: measured stays).
OFFICIAL_LENGTH_KM = {
    "Melbourne": 5.278, "Shanghai": 5.451, "Suzuka": 5.807, "Miami Gardens": 5.412, "Montréal": 4.361,
    "Monte Carlo": 3.337, "Barcelona": 4.657, "Spielberg": 4.318, "Silverstone": 5.891,
    "Spa-Francorchamps": 7.004, "Budapest": 4.381, "Zandvoort": 4.259, "Monza": 5.793, "Baku": 6.003,
    "Kuala Lumpur": 5.543, "Marina Bay": 4.940, "Austin": 5.513, "Mexico City": 4.304,
    "São Paulo": 4.309, "Las Vegas": 6.201, "Lusail": 5.419, "Yas Marina": 5.281,
}
COMPOUND_CODES = {"S": "SOFT", "M": "MEDIUM", "H": "HARD", "I": "INTERMEDIATE", "W": "WET"}
STATUS_TEXT = {"R": "DNF", "D": "DSQ", "E": "DSQ", "W": "DNS", "F": "DNS", "N": "NC"}


class NoSeasonData(LookupError):
    """The schedule / classification tables haven't been built yet."""


def _need(t: dict, name: str) -> pd.DataFrame:
    df = queries.season_rows(t.get(name, pd.DataFrame()))
    if df.empty:
        raise NoSeasonData(f"No {name} data yet. Run: python src/championship.py --season {queries.SEASON}")
    return df


def _team(name, colour) -> Team:
    name = name if isinstance(name, str) and name else "UNKNOWN"
    c = colour if isinstance(colour, str) and len(colour) == 7 else queries.GREY
    return Team(name=name, colour=queries.readable(c))


def _iso(ts) -> str:
    return pd.Timestamp(ts).strftime("%Y-%m-%dT%H:%M:%SZ")


def _now() -> pd.Timestamp:
    return pd.Timestamp(datetime.now(timezone.utc)).tz_localize(None)


def _sessions(row) -> list[tuple[str, pd.Timestamp]]:
    out = []
    for i in range(1, 6):
        name, utc = row.get(f"session{i}"), row.get(f"session{i}_utc")
        if isinstance(name, str) and name and pd.notna(utc):
            out.append((name, pd.Timestamp(utc)))
    return out


def _live_for(name: str) -> timedelta:
    """How long a session counts as running. The race gets the same window as RACE_DONE_AFTER,
    so the next-session pill and the round's status flip at the same moment."""
    return RACE_DONE_AFTER if name == "Race" else SESSION_LIVE_FOR


def race_time(seconds) -> str | None:
    v = num(seconds)
    if v is None:
        return None
    h, rem = divmod(v, 3600)
    m, sec = divmod(rem, 60)
    return f"{int(h)}:{int(m):02d}:{sec:06.3f}"


def short_names(sch: pd.DataFrame) -> dict[int, str]:
    """round -> country, or the city when that country hosts more than one round
    (United States: Miami / Austin / Las Vegas; Spain: Barcelona / Madrid)."""
    counts = sch["country"].value_counts()
    return {int(r.round): (CITY_NAMES.get(r.location, r.location) if counts[r.country] > 1 else r.country)
            for r in sch.itertuples()}


def _winners(t: dict) -> dict[int, s.Winner]:
    c = queries.season_rows(t.get("classification", pd.DataFrame()))
    if c.empty:
        return {}
    w = c[(c["session"] == "race") & (c["position"] == 1)]
    return {int(r.round): s.Winner(code=r.driver, full_name=r.full_name, team=_team(r.team, r.team_color))
            for r in w.itertuples()}


# ---------------------------------------------------------------------------
# /api/schedule
# ---------------------------------------------------------------------------
def schedule(t: dict) -> s.Schedule:
    sch = _need(t, "schedule").sort_values("round")
    winners, now, short = _winners(t), _now(), short_names(sch)
    rounds, current_found, next_session = [], False, None
    for row in sch.to_dict("records"):
        sess = _sessions(row)
        race = next((u for n, u in sess if n == "Race"), sess[-1][1] if sess else None)
        done = race is not None and race + RACE_DONE_AFTER < now
        status = "past" if done else ("upcoming" if current_found else "current")
        current_found = current_found or not done
        if next_session is None:
            nxt = next(((n, u) for n, u in sess if u + _live_for(n) > now), None)
            if nxt:
                next_session = s.NextSession(round=row["round"], event_name=row["event_name"],
                                             short_name=short[row["round"]], country=row["country"],
                                             country_code=row["country_code"], name=nxt[0], utc=_iso(nxt[1]),
                                             utc_offset_min=whole(row["utc_offset_min"]))
        dates = [u for _, u in sess] or [pd.Timestamp(row["event_date"])]
        rounds.append(s.ScheduleRound(
            round=row["round"], event_name=row["event_name"], short_name=short[row["round"]],
            country=row["country"], country_code=row["country_code"], location=row["location"],
            held_at=HELD_AT.get(row["location"]), sprint="sprint" in str(row["event_format"]), start_date=min(dates).date().isoformat(),
            end_date=max(dates).date().isoformat(), status=status,
            utc_offset_min=whole(row["utc_offset_min"]),
            sessions=[s.Session(name=n, utc=_iso(u)) for n, u in sess],
            winner=winners.get(row["round"]) if done else None))
    return s.Schedule(season=queries.SEASON, rounds=rounds, next_session=next_session)


# ---------------------------------------------------------------------------
# /api/circuits: outlines written by src/circuits.py, re-read when the file changes
# ---------------------------------------------------------------------------
_circuits: dict = {"mtime": None, "data": None, "terrain": {}}


def _load_circuits() -> bool:
    path = queries.db.PROJECT_ROOT / "data" / f"circuits_{queries.SEASON}.json"
    if not path.exists():
        return False
    mtime = path.stat().st_mtime
    if _circuits["mtime"] != mtime:
        raw = json.loads(path.read_text(encoding="utf-8"))
        for c in raw["circuits"]:
            c["length_km"] = OFFICIAL_LENGTH_KM.get(c["location"], c["length_km"])
        terrain = {c["round"]: s.Terrain(**c.pop("terrain")) for c in raw["circuits"] if c.get("terrain")}
        _circuits.update(mtime=mtime, data=s.Circuits(**raw), terrain=terrain)
    return True


def circuits() -> s.Circuits | None:
    """Outlines only: the terrain is large, so it has its own per-round endpoint."""
    return _circuits["data"] if _load_circuits() else None


def circuit_terrain(rnd: int) -> s.Terrain | None:
    return _circuits["terrain"].get(rnd) if _load_circuits() else None


# ---------------------------------------------------------------------------
# /api/results and /api/results/{round}
# ---------------------------------------------------------------------------
def winner_stints(strategies: pd.DataFrame, rnd: int, driver: str | None) -> list[s.StintSummary]:
    """The winner's stints from the strategies table ("M-H" / "12-46" -> Medium 12, Hard 46)."""
    if driver is None or strategies.empty:
        return []
    row = strategies[(strategies["round"] == rnd) & (strategies["driver"] == driver)]
    if row.empty:
        return []
    codes = str(row["compound_sequence"].iloc[0]).split("-")
    lengths = str(row["stint_lengths"].iloc[0]).split("-")
    if len(codes) != len(lengths):
        return []
    return [s.StintSummary(compound=COMPOUND_CODES.get(c, "UNKNOWN"), laps=int(n))
            for c, n in zip(codes, lengths) if n.isdigit()]


def results(t: dict) -> list[s.ResultSummary]:
    sch = _need(t, "schedule").set_index("round")
    c = _need(t, "classification")
    race = c[c["session"] == "race"]
    strategies = queries.season_rows(t.get("strategies", pd.DataFrame()))
    winners, short = _winners(t), short_names(sch.reset_index())
    out = []
    for rnd in sorted(race["round"].unique()):
        e = sch.loc[rnd]
        w = race[(race["round"] == rnd) & (race["position"] == 1)]
        p2 = race[(race["round"] == rnd) & (race["position"] == 2)]
        winner = winners.get(int(rnd))
        out.append(s.ResultSummary(
            round=int(rnd), event_name=e["event_name"], short_name=short[int(rnd)], country=e["country"],
            country_code=e["country_code"], held_at=HELD_AT.get(e["location"]),
            date=_race_date(e), winner=winners.get(int(rnd)),
            laps=None if w.empty else whole(w["laps"].iloc[0]),
            time=None if w.empty else race_time(w["time_s"].iloc[0]),
            margin_s=None if p2.empty else num(p2["gap_s"].iloc[0]),
            winner_stints=winner_stints(strategies, int(rnd), winner.code if winner else None)))
    return out


def _race_date(e) -> str:
    sess = _sessions(e.to_dict() if hasattr(e, "to_dict") else e)
    race = next((u for n, u in sess if n == "Race"), None)
    return (race or pd.Timestamp(e["event_date"])).date().isoformat()


def _time_text(r, winner_laps) -> str:
    cp = str(r.classified_position)
    if cp in STATUS_TEXT:
        return STATUS_TEXT[cp]
    if r.position == 1:
        return race_time(r.time_s) or "–"
    gap = num(r.gap_s)
    if gap is not None:
        return f"+{gap:.3f}s"
    down = (winner_laps or 0) - (whole(r.laps) or 0)
    if down > 0:
        return f"+{down} lap{'s' if down > 1 else ''}"
    return str(r.status)


def _rows(df: pd.DataFrame) -> list[s.ClassifiedRow]:
    df = df.sort_values("position", na_position="last")
    lead = df[df["position"] == 1]
    winner_laps = whole(lead["laps"].iloc[0]) if not lead.empty else None
    out = []
    for r in df.itertuples():
        cp = str(r.classified_position)
        out.append(s.ClassifiedRow(
            position=whole(r.position), position_text=STATUS_TEXT.get(cp, cp if cp.isdigit() else "NC"),
            number=str(r.number), code=r.driver, full_name=r.full_name, team=_team(r.team, r.team_color),
            grid=whole(r.grid) or None, laps=whole(r.laps), time=_time_text(r, winner_laps),
            points=float(r.points) if not (isinstance(r.points, float) and math.isnan(r.points)) else 0.0))
    return out


def race_result(t: dict, rnd: int) -> s.RaceResult | None:
    sch = _need(t, "schedule").set_index("round")
    c = _need(t, "classification")
    mine = c[c["round"] == rnd]
    if rnd not in sch.index or mine.empty:
        return None
    e = sch.loc[rnd]
    sprint = mine[mine["session"] == "sprint"]
    return s.RaceResult(round=rnd, event_name=e["event_name"], short_name=short_names(sch.reset_index())[rnd],
                        country=e["country"], country_code=e["country_code"],
                        date=_race_date(e), race=_rows(mine[mine["session"] == "race"]),
                        sprint=_rows(sprint) if not sprint.empty else None)


# ---------------------------------------------------------------------------
# /api/standings
# ---------------------------------------------------------------------------
def standings(t: dict) -> s.Standings:
    c = _need(t, "classification")
    sch = _need(t, "schedule").set_index("round")
    last = int(c["round"].max())
    latest = c.sort_values(["round", "session"]).groupby("driver").tail(1).set_index("driver")  # current team
    race = c[c["session"] == "race"]
    d = c.groupby("driver")["points"].sum().rename("points").to_frame()
    d["wins"] = race[race["position"] == 1].groupby("driver").size()
    d["podiums"] = race[race["position"] <= 3].groupby("driver").size()
    d = d.fillna(0).join(latest[["full_name", "team", "team_color"]])
    # ties: more wins first, then name
    d = d.reset_index().sort_values(["points", "wins", "driver"], ascending=[False, False, True])
    drivers = [s.DriverStanding(position=i + 1, code=r.driver, full_name=r.full_name, team=_team(r.team, r.team_color),
                                points=float(r.points), wins=int(r.wins), podiums=int(r.podiums))
               for i, r in enumerate(d.itertuples())]

    colour = c.sort_values("round").groupby("team")["team_color"].last()
    k = c.groupby("team")["points"].sum().rename("points").to_frame()
    k["wins"] = race[race["position"] == 1].groupby("team").size()
    k = k.fillna(0).reset_index().sort_values(["points", "wins"], ascending=False)
    constructors = [s.TeamStanding(position=i + 1, team=_team(r.team, colour.get(r.team)), points=float(r.points),
                                   wins=int(r.wins)) for i, r in enumerate(k.itertuples())]
    return s.Standings(season=queries.SEASON, after_round=last,
                       after_event=str(sch.loc[last, "event_name"]) if last in sch.index else None,
                       drivers=drivers, constructors=constructors)


COMPOUND_ORDER = ["SOFT", "MEDIUM", "HARD", "INTERMEDIATE", "WET"]


def compound_laps(laps: pd.DataFrame, total: int) -> list[s.CompoundLaps]:
    """Race laps per compound, softest first, with laps lacking tyre data as UNKNOWN so the
    parts add up to `total` (the official classification laps)."""
    counts = laps["compound"].value_counts() if not laps.empty else pd.Series(dtype=int)
    known = [s.CompoundLaps(compound=c, laps=int(counts[c])) for c in COMPOUND_ORDER if counts.get(c, 0) > 0]
    rest = total - sum(k.laps for k in known)
    return known + ([s.CompoundLaps(compound="UNKNOWN", laps=rest)] if rest > 0 else [])


def longest_stint(laps: pd.DataFrame, names: dict, events: dict) -> s.LongestStint | None:
    """The most laps any driver ran on one set of tyres this season."""
    run = laps.dropna(subset=["stint", "compound"])
    if run.empty:
        return None
    g = (run.groupby(["round", "driver", "stint"])
         .agg(laps=("lap_number", "size"), compound=("compound", lambda c: c.mode().iloc[0]))
         .reset_index().sort_values(["laps", "round"], ascending=[False, True]))
    top = g.iloc[0]
    name, team, colour = names.get(top["driver"], (top["driver"], None, None))
    return s.LongestStint(driver=top["driver"], full_name=name, team=_team(team, colour),
                          round=int(top["round"]), event_name=events.get(int(top["round"]), ""),
                          compound=str(top["compound"]), laps=int(top["laps"]))


def biggest_climb(race: pd.DataFrame, events: dict) -> s.BiggestClimb | None:
    """Most places made up from the grid by a classified finisher. Pit-lane starts are grid 0
    in the timing data, so they're left out rather than counted as a climb from P0."""
    fin = race[race["position"].notna() & (race["grid"] > 0)]
    if fin.empty:
        return None
    fin = fin.assign(gain=fin["grid"] - fin["position"]).sort_values(["gain", "round"], ascending=[False, True])
    top = fin.iloc[0]
    if top["gain"] <= 0:
        return None
    return s.BiggestClimb(driver=top["driver"], full_name=top["full_name"], team=_team(top["team"], top["team_color"]),
                          round=int(top["round"]), event_name=events.get(int(top["round"]), ""),
                          grid=int(top["grid"]), finish=int(top["position"]))


def findings(t: dict) -> s.SeasonFindings:
    c = _need(t, "classification")
    race = c[c["session"] == "race"]
    sch = _need(t, "schedule")
    events = {int(r["round"]): r["event_name"] for r in sch.to_dict("records")}
    names = {r.driver: (r.full_name, r.team, r.team_color) for r in race.itertuples()}
    laps = queries.season_rows(t.get("laps", pd.DataFrame()))
    total = whole(race["laps"].sum()) or 0
    return s.SeasonFindings(
        season=queries.SEASON, races=int(race["round"].nunique()), total_laps=total,
        compounds=compound_laps(laps, total), longest_stint=longest_stint(laps, names, events),
        biggest_climb=biggest_climb(race, events))


def stats(t: dict) -> s.SeasonStats:
    c = _need(t, "classification")
    race = c[c["session"] == "race"]
    finished = race[race["position"].notna() & (race["grid"] > 0)]
    gained = (finished["grid"] - finished["position"]).clip(lower=0)
    strat = queries.season_rows(t.get("strategies", pd.DataFrame()))
    stops = 0 if strat.empty else whole(strat["n_stops"].sum()) or 0
    return s.SeasonStats(
        season=queries.SEASON, races=int(race["round"].nunique()), laps=whole(race["laps"].sum()) or 0,
        pit_stops=stops, places_gained=whole(gained.sum()) or 0)
