"""PITWALL API: the dashboard's data as JSON for the React frontend.

Run from the project root with api.bat (uvicorn on http://localhost:8000).
Interactive docs: http://localhost:8000/docs

In production (the Dockerfile) the same app also serves the built React site from
web/dist, so the site and the API share one address. Settings, from the environment:
    PITWALL_CORS_ORIGINS  extra browser origins allowed to call the API (comma separated)
    PITWALL_HIDE_DOCS     set (the Dockerfile does): no public /docs, /redoc or /openapi.json

Every endpoint reads the cached tables / models (api/cache.py), which open the
DuckDB file read-only and close it straight away. Errors always come back as
{"detail": "<readable message>"}:
    404  unknown round
    422  bad input, or a what-if / traffic request the rules refuse
    503  database busy (a pipeline script is writing) or missing
    500  anything unexpected (details in the api.bat window)
"""

import logging
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))  # reuse the pipeline code (queries, sim, traffic)

import duckdb  # noqa: E402
import pandas as pd  # noqa: E402
from fastapi import FastAPI, HTTPException, Path, Query, Request  # noqa: E402
from fastapi.exceptions import RequestValidationError  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import FileResponse, JSONResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

import queries  # noqa: E402
import sim  # noqa: E402
import traffic as traffic_mod  # noqa: E402
from api import cache, practice, race, safety, schemas, season, security, whatif  # noqa: E402
from api import safety_schemas, season_schemas  # noqa: E402
from api import prediction_schemas, predictions  # noqa: E402

log = logging.getLogger("pitwall.api")

HIDE_DOCS = bool(os.environ.get("PITWALL_HIDE_DOCS"))
app = FastAPI(title="PITWALL API", version="1.0",
              description="F1 race strategy data: stints, tyre degradation, pit battles, traffic, what-ifs.",
              docs_url=None if HIDE_DOCS else "/docs", redoc_url=None if HIDE_DOCS else "/redoc",
              openapi_url=None if HIDE_DOCS else "/openapi.json")
# the dev server always; a deployed site is same-origin, so it needs nothing here
ORIGINS = ["http://localhost:5173", *filter(None, (o.strip() for o in os.environ.get("PITWALL_CORS_ORIGINS", "").split(",")))]
# Guard first, CORS last: Starlette runs the last-added middleware outermost, so even a 429 or
# 413 from the guard still carries CORS headers and the dev site can read its message.
app.add_middleware(security.Guard, csp=security.content_security_policy(ROOT / "web" / "dist" / "index.html"))
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["GET", "POST"], allow_headers=["*"])


# ---------------------------------------------------------------------------
# Errors: always a readable {"detail": "..."}
# ---------------------------------------------------------------------------
@app.exception_handler(duckdb.IOException)
async def database_busy(_: Request, exc: duckdb.IOException) -> JSONResponse:
    if not queries.DB_PATH.exists():
        msg = "No database found at data/f1.duckdb. Run the pipeline scripts first (src/ingest.py ...)."
    else:
        msg = queries.BUSY_MESSAGE
    log.warning("database unavailable: %s", exc)
    return JSONResponse(status_code=503, content={"detail": msg})


@app.exception_handler(season.NoSeasonData)
async def no_season_data(_: Request, exc: season.NoSeasonData) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.exception_handler(RequestValidationError)
async def bad_input(_: Request, exc: RequestValidationError) -> JSONResponse:
    """'stints.0.laps: Input should be a valid integer' instead of a nested list."""
    parts = [f"{'.'.join(str(x) for x in e['loc'] if x not in ('body', 'query'))}: {e['msg']}"
             for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": "; ".join(parts) or "Invalid request."})


@app.exception_handler(Exception)
async def unexpected(_: Request, exc: Exception) -> JSONResponse:
    log.exception("unexpected error")  # the details go to the server log, never to the visitor
    return JSONResponse(status_code=500, content={
        "detail": "Something went wrong on the server. Try again in a moment."})


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def race_row(t: dict, rnd: int) -> pd.Series:
    """The races row for a round, or 404."""
    races = queries.season_rows(t["races"])
    row = races[races["round"] == rnd]
    if row.empty:
        loaded = ", ".join(str(r) for r in sorted(races["round"]))
        raise HTTPException(404, f"Round {rnd} isn't loaded. Loaded rounds: {loaded}.")
    return row.iloc[0]


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/meta", response_model=schemas.Meta)
def meta() -> schemas.Meta:
    """Season, how many races are loaded, and the latest one."""
    races = queries.season_rows(cache.tables()["races"]).sort_values("round")
    last = None
    if not races.empty:
        r = races.iloc[-1]
        last = schemas.LastRace(round=int(r["round"]), event_name=r["event_name"], date=race.iso_date(r["date"]))
    return schemas.Meta(season=queries.SEASON, races_loaded=len(races), last_race=last)


@app.get("/api/races", response_model=list[schemas.RaceSummary])
def races() -> list[schemas.RaceSummary]:
    """Every loaded race, in round order."""
    return race.summaries(cache.tables())


@app.get("/api/races/{rnd}", response_model=schemas.RaceHeader)
def race_header(rnd: int) -> schemas.RaceHeader:
    """Header data: winner, fuel, model fit, track temp, red flags, reliability."""
    t = cache.tables()
    return race.header(t, cache.models(), cache.team_colors(), race_row(t, rnd))


@app.get("/api/races/{rnd}/strategies", response_model=schemas.Strategies)
def race_strategies(rnd: int) -> schemas.Strategies:
    """One row per driver in official finishing order (DNFs last) with their stints."""
    t = cache.tables()
    race_row(t, rnd)
    return race.strategies(t, cache.team_colors(), rnd)


@app.get("/api/races/{rnd}/practice", response_model=schemas.Practice)
def race_practice(rnd: int) -> schemas.Practice:
    """FP1-FP3: timesheets, one-lap and long-run pace, long-run tyre wear. Works before the
    race has run (any round on the schedule); empty lists until src/practice.py has run."""
    t = cache.tables()
    sched = queries.season_rows(t["schedule"])
    if sched.empty or rnd not in set(sched["round"]):
        raise HTTPException(404, f"Round {rnd} isn't on the schedule.")
    return practice.practice(t, cache.team_colors(), rnd)


@app.get("/api/races/{rnd}/replay", response_model=schemas.Replay)
def race_replay(rnd: int) -> schemas.Replay:
    """Every lap of every driver (times, sectors, position, tyre, pit), the track status and
    weather per lap, and the race control messages: enough to replay the race lap by lap."""
    t = cache.tables()
    race_row(t, rnd)
    return race.replay(t, cache.team_colors(), rnd)


@app.get("/api/races/{rnd}/deg", response_model=schemas.Deg)
def race_deg(rnd: int) -> schemas.Deg:
    """Deg per compound and the clean lap points + fitted lines for the chart."""
    t = cache.tables()
    race_row(t, rnd)
    return race.deg(t, cache.models(), rnd)


@app.get("/api/races/{rnd}/battles", response_model=schemas.Battles)
def race_battles(rnd: int,
                 hide_sc: bool = Query(True, description="hide battles with a SC/VSC in the window"),
                 hide_teammates: bool = Query(True, description="hide teammate battles"),
                 hide_early: bool = Query(True, description="hide stops before the minimum stop lap"),
                 hide_outliers: bool = Query(True, description="hide outliers (retired, lapped, penalty, "
                                                                "damage, gap change over 30s)")
                 ) -> schemas.Battles:
    """Pit stop battles with the result in plain words and the gap breakdown."""
    t = cache.tables()
    race_row(t, rnd)
    return race.battles(t, cache.team_colors(), rnd, hide_sc, hide_teammates, hide_early, hide_outliers)


@app.get("/api/races/{rnd}/traffic", response_model=schemas.Traffic)
def race_traffic(rnd: int, driver: str = Query(..., pattern=schemas.DRIVER_CODE, description="e.g. HAM"),
                 blocker: str | None = Query(None, pattern=schemas.DRIVER_CODE,
                                             description="only laps directly behind this car")
                 ) -> schemas.Traffic:
    """Time a driver lost stuck behind other cars (src/traffic.py)."""
    t = cache.tables()
    race_row(t, rnd)
    code = driver.upper()
    blocker = blocker.upper() if blocker else None
    known = set(race.race_laps(t, rnd)["driver"])
    for c in filter(None, (code, blocker)):
        if c not in known:
            raise HTTPException(422, f"{c} has no laps in round {rnd}.")
    try:
        tr = queries.traffic(cache.models(), rnd, code, blocker, t["laps"])
    except traffic_mod.TrafficError as exc:
        raise HTTPException(422, str(exc)) from exc
    return race.traffic(tr)


@app.get("/api/sim/options/{rnd}", response_model=schemas.SimOptions)
def sim_options(rnd: int) -> schemas.SimOptions:
    """What the strategy builder needs for a race: finishers (and whether each can be
    simulated), priceable compounds, reliability, the red flag lap, real plans."""
    t = cache.tables()
    return whatif.options(t, cache.models(), cache.team_colors(), race_row(t, rnd))


@app.get("/api/sim/best/{rnd}/{driver}", response_model=schemas.BestPlan)
def sim_best(rnd: int, driver: str = Path(..., pattern=schemas.DRIVER_CODE)) -> schemas.BestPlan:
    """The fastest strategy the race model finds for a driver (src/strategy_search.py)."""
    t = cache.tables()
    race_row(t, rnd)
    code = driver.upper()
    if code not in set(race.race_laps(t, rnd)["driver"]):
        raise HTTPException(422, f"{code} has no laps in round {rnd}.")
    e = race.effects_row(t, rnd)
    if e is None or not bool(e["is_reliable"]):
        raise HTTPException(422, f"Round {rnd} has no reliable race model, so there's no best strategy to find.")
    try:
        b = cache.best_plan(rnd, code)
    except sim.WhatIfError as exc:
        raise HTTPException(422, str(exc)) from exc
    return schemas.BestPlan(round=rnd, driver=code, delta=b["delta"], tried=b["tried"],
                            plan=[schemas.StintIn(compound=c, laps=int(n)) for c, n in b["plan"]])


@app.post("/api/sim/whatif", response_model=schemas.WhatIf)
def sim_whatif(req: schemas.WhatIfRequest) -> schemas.WhatIf:
    """Run another strategy for one driver (src/sim.py run_whatif)."""
    t = cache.tables()
    race_row(t, req.round)
    try:
        driver, plan, red_comp = whatif.check(t, req)
        r = queries.run_whatif(cache.models(), req.round, driver, plan, req.red_flag_change, red_comp, t["laps"])
    except (whatif.Refused, sim.WhatIfError) as exc:
        raise HTTPException(422, str(exc)) from exc
    return whatif.response(r, t, cache.team_colors())


# ---------------------------------------------------------------------------
# Season: calendar, results, standings (tables from src/championship.py)
# ---------------------------------------------------------------------------
@app.get("/api/schedule", response_model=season_schemas.Schedule)
def season_schedule() -> season_schemas.Schedule:
    """Every round with its sessions, status (past / current / upcoming) and the next session."""
    return season.schedule(cache.tables())


@app.get("/api/predictions", response_model=prediction_schemas.PredictionIndex)
def predictions_index() -> prediction_schemas.PredictionIndex:
    """Every round with a forecast (src/forecast.py), scored once raced, plus the season record."""
    return predictions.index(cache.tables())


@app.get("/api/predictions/{rnd}", response_model=prediction_schemas.PredictionDetail)
def prediction_detail(rnd: int) -> prediction_schemas.PredictionDetail:
    """A round's forecasts, stage by stage (pre-weekend, after practice, after qualifying)."""
    out = predictions.detail(cache.tables(), rnd)
    if out is None:
        raise HTTPException(404, f"No forecast for round {rnd} yet.")
    return out


@app.get("/api/results", response_model=list[season_schemas.ResultSummary])
def season_results() -> list[season_schemas.ResultSummary]:
    """Winner, laps and time of every race run so far."""
    return season.results(cache.tables())


@app.get("/api/results/{rnd}", response_model=season_schemas.RaceResult)
def season_race_result(rnd: int) -> season_schemas.RaceResult:
    """Official classification of one round: the race and, on sprint weekends, the sprint."""
    r = season.race_result(cache.tables(), rnd)
    if r is None:
        raise HTTPException(404, f"No result for round {rnd} yet.")
    return r


@app.get("/api/season/stats", response_model=season_schemas.SeasonStats)
def season_stats() -> season_schemas.SeasonStats:
    """Season totals: races run, laps driven, pit stops, places gained from the grid."""
    return season.stats(cache.tables())


@app.get("/api/season/findings", response_model=season_schemas.SeasonFindings)
def season_findings() -> season_schemas.SeasonFindings:
    """Compound mileage, the longest stint and the biggest climb from the grid, season so far."""
    return season.findings(cache.tables())


@app.get("/api/circuit-odds", response_model=safety_schemas.CircuitOdds)
def circuit_odds() -> safety_schemas.CircuitOdds:
    """Safety car, VSC and red flag record of every circuit since 2022, visit by visit."""
    return safety.circuit_odds(cache.tables())


@app.get("/api/circuits", response_model=season_schemas.Circuits)
def season_circuits() -> season_schemas.Circuits:
    """Track outlines with corners and sector boundaries (file from src/circuits.py)."""
    data = season.circuits()
    if data is None:
        raise HTTPException(404, "No circuit outlines yet: run python src/circuits.py --season <year>.")
    return data


@app.get("/api/circuits/{rnd}/terrain", response_model=season_schemas.Terrain)
def season_circuit_terrain(rnd: int) -> season_schemas.Terrain:
    """OpenStreetMap surroundings for one round's track map (roads, water, parkland, buildings)."""
    t = season.circuit_terrain(rnd)
    if t is None:
        raise HTTPException(404, f"No terrain for round {rnd}.")
    return t


@app.get("/api/standings", response_model=season_schemas.Standings)
def season_standings() -> season_schemas.Standings:
    """Drivers' and constructors' championship (race + sprint points)."""
    return season.standings(cache.tables())


# ---------------------------------------------------------------------------
# The built React site (production only: npm run build writes web/dist). Registered last,
# so every /api route above wins. Unknown paths get index.html: the router takes it from
# there (/race/19 reloaded in the browser still works).
# ---------------------------------------------------------------------------
WEB_DIST = ROOT / "web" / "dist"

if WEB_DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def site(path: str):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404, "No such API endpoint.")
        file = (WEB_DIST / path).resolve()
        if path and file.is_file() and file.is_relative_to(WEB_DIST.resolve()):
            return FileResponse(file)
        return FileResponse(WEB_DIST / "index.html")
