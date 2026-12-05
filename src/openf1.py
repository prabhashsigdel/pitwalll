"""Practice and qualifying laps from OpenF1 (free, no sign-in), for src/forecast.py.

F1's own live-timing archive (FastF1's source) now needs an F1 account, so the forecast
reads OpenF1 instead. practice_laps() returns the same columns as predict.load_practice,
so predict.quali_pace / predict.race_pace work on it unchanged.

Laps dropped (as in predict.load_practice): out laps, laps into the pits, laps whose time
race control deleted, and laps that started while the track was neutralised (yellow in
the lap's sector is not available on OpenF1; red / SC / VSC are, from race control).
OpenF1's free tier allows about 30 requests a minute: each session costs 5.
"""

import functools
import logging
import re
import time
from datetime import timedelta

import pandas as pd
import requests

log = logging.getLogger("openf1")

OPENF1 = "https://api.openf1.org/v1"
PAUSE_S = 2.2
RETRIES = 4
MATCH = timedelta(hours=2)  # an OpenF1 session is ours if it starts this close to the schedule
PRACTICE = ["Practice 1", "Practice 2", "Practice 3"]
DELETED_RE = re.compile(r"CAR (\d+) .*TIME ([\d:.]+) .*DELETED")
# anchored: "CHEQUERED FLAG" and stewards' notes ("... RED FLAG INFRINGEMENT") must not match
NEUTRAL_RE = re.compile(r"^(?:RED FLAG|SAFETY CAR DEPLOYED|VSC DEPLOYED|VIRTUAL SAFETY CAR DEPLOYED)")
CLEAR_RE = re.compile(r"^(?:GREEN LIGHT|SAFETY CAR IN THIS LAP|VSC ENDING|VIRTUAL SAFETY CAR ENDING|TRACK CLEAR)")
WET_COMPOUNDS = {"INTERMEDIATE", "WET"}
WET_RAIN_SHARE = 0.10  # share of weather samples with rain before a slick session counts as wet


def session_is_wet(rainfall, compounds) -> bool:
    """Wet if anyone ran wet tyres, or rain showed in a real share of the weather samples:
    the feed sometimes flags one stray sample (Abu Dhabi 2026 FP2: 1 of 84, all on slicks)."""
    if any(c in WET_COMPOUNDS for c in compounds):
        return True
    flags = [bool(r) for r in rainfall]
    return bool(flags) and sum(flags) / len(flags) >= WET_RAIN_SHARE


@functools.lru_cache(maxsize=None)  # one run asks for the same session more than once
def get(path: str) -> list[dict]:
    """OpenF1 rows for path (treat as read-only: they are cached)."""
    for attempt in range(RETRIES):
        time.sleep(PAUSE_S)
        r = requests.get(f"{OPENF1}/{path}", timeout=60)
        if r.status_code == 429 and attempt < RETRIES - 1:
            log.info("OpenF1 rate limit, waiting a minute")
            time.sleep(60)
            continue
        if r.status_code == 404:  # "No results found."
            return []
        r.raise_for_status()
        return r.json()
    return []


def _ts(iso: str | None) -> pd.Timestamp | None:
    return pd.Timestamp(iso).tz_convert(None) if iso else None


def find_sessions(season: int, starts: dict[str, pd.Timestamp]) -> dict[str, int]:
    """session name -> OpenF1 session_key, matched by start time to our schedule
    (starts: name -> UTC start). Sessions OpenF1 doesn't list yet are left out."""
    out = {}
    listed = get(f"sessions?year={season}")
    for name, utc in starts.items():
        for s in listed:
            if s["session_name"] == name and abs(_ts(s["date_start"]) - utc) < MATCH and not s.get("is_cancelled"):
                out[name] = s["session_key"]
    return out


def _drivers(key: int) -> pd.DataFrame:
    d = pd.DataFrame(get(f"drivers?session_key={key}"))
    return d[["driver_number", "name_acronym", "team_name"]].drop_duplicates("driver_number") if len(d) else d


def _neutral_windows(rc: list[dict]) -> list[tuple[pd.Timestamp, pd.Timestamp]]:
    """(start, end) of every red flag / SC / VSC period, from race control."""
    windows, start = [], None
    for m in sorted(rc, key=lambda x: x["date"]):
        msg = m.get("message") or ""
        if start is None and NEUTRAL_RE.search(msg):
            start = _ts(m["date"])
        elif start is not None and CLEAR_RE.search(msg):
            windows.append((start, _ts(m["date"])))
            start = None
    if start is not None:
        windows.append((start, pd.Timestamp.max))
    return windows


def _session_laps(key: int, name: str) -> pd.DataFrame:
    laps = pd.DataFrame(get(f"laps?session_key={key}"))
    if laps.empty:
        return laps
    stints = pd.DataFrame(get(f"stints?session_key={key}"))
    rc = get(f"race_control?session_key={key}")
    weather = get(f"weather?session_key={key}")
    drivers = _drivers(key)

    laps = laps.dropna(subset=["lap_duration"])
    laps = laps[~laps["is_pit_out_lap"].fillna(False).astype(bool)].copy()
    laps["start"] = laps["date_start"].map(_ts)
    # deleted lap times (track limits): match on car number and the time to 3 decimals
    deleted = set()
    for m in rc:
        hit = DELETED_RE.search(m.get("message") or "")
        if hit:
            mins, _, secs = hit.group(2).rpartition(":")
            deleted.add((int(hit.group(1)), round((int(mins) if mins else 0) * 60 + float(secs), 3)))
    laps = laps[[(n, round(t, 3)) not in deleted for n, t in zip(laps["driver_number"], laps["lap_duration"])]]
    for a, b in _neutral_windows(rc):
        laps = laps[~laps["start"].between(a, b)]

    # stint per lap: compound, stint number, tyre age; the lap before a stint change is an in lap
    rows = []
    for _, lap in laps.iterrows():
        s = stints[(stints["driver_number"] == lap["driver_number"]) & (stints["lap_start"] <= lap["lap_number"])
                   & (stints["lap_end"] >= lap["lap_number"])] if len(stints) else stints
        if s.empty:
            continue
        s = s.iloc[0]
        if lap["lap_number"] == s["lap_end"] and len(stints[(stints["driver_number"] == lap["driver_number"])
                                                             & (stints["stint_number"] > s["stint_number"])]):
            continue  # in lap
        rows.append({
            "driver_number": lap["driver_number"], "compound": s["compound"], "stint_number": s["stint_number"],
            "tyre_age": s["tyre_age_at_start"] + lap["lap_number"] - s["lap_start"],
            "lap_number": lap["lap_number"], "lap_duration": lap["lap_duration"],
            "s1": lap.get("duration_sector_1"), "s2": lap.get("duration_sector_2"), "s3": lap.get("duration_sector_3"),
        })
    out = pd.DataFrame(rows)
    if out.empty:
        return out
    # counted from the stint's first CLEAN lap, as predict.load_practice does (which also
    # keeps it from being an exact copy of tyre_age)
    out["stint_lap"] = out["lap_number"] - out.groupby(["driver_number", "stint_number"])["lap_number"].transform("min")
    out = out.merge(drivers, on="driver_number", how="left")
    return out.assign(driver=out["name_acronym"], team=out["team_name"], session=name,
                      wet=session_is_wet([w.get("rainfall") for w in weather], out["compound"]))[
        ["driver", "team", "compound", "stint_number", "tyre_age", "stint_lap", "lap_duration", "session", "wet",
         "lap_number", "s1", "s2", "s3"]]


def practice_laps(keys: dict[str, int]) -> tuple[list[str], pd.DataFrame]:
    """(practice sessions with laps, laps) for the practice sessions among keys."""
    names, frames = [], []
    for name in PRACTICE:
        if name not in keys:
            continue
        d = _session_laps(keys[name], name)
        if len(d):
            names.append(name)
            frames.append(d)
    return names, (pd.concat(frames, ignore_index=True) if frames else pd.DataFrame())


def practice_weather(keys: dict[str, int]) -> pd.DataFrame:
    """Every weather sample of the practice sessions among keys; session_time_s is counted
    from the session's first sample (OpenF1 samples about once a minute)."""
    frames = []
    for name in PRACTICE:
        rows = pd.DataFrame(get(f"weather?session_key={keys[name]}")) if name in keys else pd.DataFrame()
        if rows.empty:
            continue
        t = pd.to_datetime(rows["date"], utc=True, format="ISO8601")
        frames.append(pd.DataFrame({
            "session": name, "session_time_s": (t - t.min()).dt.total_seconds().round(1),
            "air_temp": rows["air_temperature"], "track_temp": rows["track_temperature"],
            "humidity": rows["humidity"], "pressure": rows["pressure"], "rainfall": rows["rainfall"].astype(bool),
            "wind_speed": rows["wind_speed"], "wind_direction": rows["wind_direction"]}))
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def quali_result(key: int) -> pd.DataFrame:
    """driver, team, position, best_s (best lap of the furthest part reached) for qualifying."""
    res = pd.DataFrame(get(f"session_result?session_key={key}"))
    if res.empty:
        return res
    res = res.merge(_drivers(key), on="driver_number", how="left")
    best = [min((t for t in (d or []) if t), default=None) if isinstance(d, list) else d for d in res["duration"]]
    return pd.DataFrame({"driver": res["name_acronym"], "team": res["team_name"],
                         "position": res["position"], "best_s": best}).dropna(subset=["position"])
