# PITWALL

An F1 race strategy analysis site. It takes a season's timing data and works out what
actually decided each race: tyre wear, pit stop battles, time lost in traffic, safety car
luck. It also lets you replay a race lap by lap, try other strategies in a simulator and
see race forecasts before the weekend.

**Live site: [pitwall-kgtw.onrender.com](https://pitwall-kgtw.onrender.com/)**
(free hosting: the first visit after a quiet spell can take up to a minute to wake it).

Unofficial fan project. Not associated with Formula 1 or the FIA.

## What's in it

- **Race analysis:** a lap-by-lap replay with a timing tower and live track map, the race
  story, tyre degradation per compound, undercut / overcut battles with a gap breakdown,
  and time lost stuck behind other cars.
- **Strategy simulator:** drag pit stops and change tyres on a timeline (safety car and VSC
  laps marked) and see the time against the real race, the predicted finish and where the
  car rejoins. A solver finds the fastest strategy the race model can price.
- **Predictions:** a Monte Carlo race forecast (20,000 simulated races) in three stages
  (before practice, after practice, after qualifying), scored against the results.
- **Circuits:** safety car, VSC and red flag odds per track since 2022, with every visit
  drawn as a timeline.
- **Season pages:** schedule, results and standings.

## How it's built

| Part | Stack |
|---|---|
| Data pipeline (`src/`) | Python, pandas, statsmodels, DuckDB |
| API (`api/`) | FastAPI, reads the DuckDB file read-only |
| Web (`web/`) | React, TypeScript, Vite, Tailwind, ECharts, GSAP |

The tyre model is one regression per race on clean laps (driver baseline, track evolution,
fuel, compound offset and a wear slope per compound). The strategy simulator and traffic
analysis reuse that model, so every number on the site comes from the same fit.

## Data

The database isn't in this repository: build it yourself with the pipeline below.
Sources:

- [FastF1](https://github.com/theOehrly/Fast-F1) for laps, timing, race control and
  weather. Recent seasons need an F1 TV sign-in:
  `python -m fastf1 auth f1tv --authenticate`.
- [OpenF1](https://openf1.org) for practice sessions and circuit data.
- [Jolpica](https://github.com/jolpica/jolpica-f1) (the Ergast successor) for results and
  circuit history.
- [OpenStreetMap](https://www.openstreetmap.org/copyright) for the terrain around each
  track (ODbL: credit is shown wherever it's drawn).

F1 timing data is for personal, non-commercial use.

## Running it locally

You need Python 3.11 and Node 20.19 or newer (the Docker image uses Node 22).

```bash
python -m venv .venv
.venv/Scripts/activate          # Windows; on macOS / Linux: source .venv/bin/activate
pip install -r requirements.txt
cd web && npm ci && cd ..
```

### 1. Build the database

Run from the project root, in this order (each step reads the tables the previous ones
wrote). The first run downloads a lot and takes a while; later runs only add new races.

```bash
python src/ingest.py --season 2026
python src/clean.py
python src/deg.py
python src/battles.py
python src/results.py --season 2026
python src/sim.py replay
python src/championship.py --season 2026
python src/sc_history.py --seasons 2022 2023 2024 2025 2026
python src/race_weather.py --seasons 2022 2023 2024 2025 2026
python src/circuits.py --season 2026
python src/practice.py --rounds 1-23
python src/forecast.py --backtest 3-22
```

For an upcoming race, run the forecast per stage:

```bash
python src/forecast.py --round 23 --stage pre        # before the weekend
python src/forecast.py --round 23 --stage practice   # after FP3
python src/forecast.py --round 23 --stage quali      # after qualifying
```

### 2. Start the API and the site

```bash
uvicorn api.main:app --reload --port 8000     # API, docs at http://localhost:8000/docs
cd web && npm run dev                         # site at http://localhost:5173
```

On Windows, `start.bat` opens both in their own windows (`api.bat` starts just the API).

### Tests

```bash
python -m pytest tests -q
```

The API tests check the endpoints against the database, so they need step 1 first.

## Settings

All optional (see `.env.example`):

| Variable | What it does |
|---|---|
| `PITWALL_CORS_ORIGINS` | Extra browser origins allowed to call the API, comma separated |
| `PITWALL_HIDE_DOCS` | Set to hide `/docs`, `/redoc` and `/openapi.json` |
| `PITWALL_SKIP_FASTF1` | Set where there's no FastF1 cache or F1 sign-in (the Docker image sets it) |

## Deploying

The `Dockerfile` builds the site and the API into one image. `DEPLOY.md` walks through
Fly.io and Render. The image copies in `data/f1.duckdb` and `data/circuits_2026.json`, so
run the pipeline before building it.

## License

MIT, see [LICENSE](LICENSE). This covers the code only, not F1 data.
