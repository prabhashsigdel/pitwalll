# Deploying PITWALL

PITWALL ships as **one container**: FastAPI serves the API under `/api` and the built React
site at `/`, from the same address. The `Dockerfile` builds it; `fly.toml` deploys it to
[Fly.io](https://fly.io).

Why Fly.io: `fly deploy` builds from **this folder on your machine**. That matters because
the race data (`data/f1.duckdb`, ~12 MB) is not in git, so a host that builds from GitHub
(Render, Railway, Vercel) would get no races. Fly has a free allowance and the app sleeps
when nobody's visiting.

---

## 0. What you need

- **Docker Desktop**, running (only for step 1, the local test).
- The data: `data/f1.duckdb` and `data/circuits_2026.json` must exist (run the pipeline
  first if not; see the README).
- A Fly.io account (free to create; it asks for a card to stop abuse).

## 1. Test the production build on your machine

From the project folder:

```bash
docker build -t pitwall .
```

```bash
docker run --rm -p 8080:8080 pitwall
```

Open http://localhost:8080. That's exactly what will run online: same container, same
data. Check a few pages (landing globe, a race, the simulator). Stop it with Ctrl+C.

If this works, the deploy will work.

## 2. Install the Fly CLI and sign in

Windows (PowerShell):

```powershell
iwr https://fly.io/install.ps1 -useb | iex
```

Close and reopen the terminal so `fly` is found, then:

```bash
fly auth signup
```

(or `fly auth login` if you already have an account). It opens the browser; you type
your own details there.

## 3. Create the app (once)

Pick a name. It becomes your address: `https://<name>.fly.dev`. Open `fly.toml` and set
`app = "<name>"` (it's `pitwall-f1` now; that may be taken). `primary_region` is where the
server lives: `lhr` London, `ams` Amsterdam, `iad` Virginia, `sjc` California, `syd`
Sydney, `bom` Mumbai. Pick the one nearest you.

Then:

```bash
fly apps create <name>
```

## 4. Deploy

```bash
fly deploy
```

It uploads the folder, builds the image on Fly's servers (a few minutes the first time)
and starts it. When it finishes:

```bash
fly open
```

That's it: the site is live at `https://<name>.fly.dev`.

## 5. Updating it later

- **New races** (e.g. after Las Vegas): run the pipeline on your machine as usual (see
  NOTES / the README), then `fly deploy` again. The new `data/f1.duckdb` goes up with it.
- **Code changes:** commit, then `fly deploy`.

## Useful commands

| Command | What it does |
|---|---|
| `fly logs` | Live server log (errors show up here). |
| `fly status` | Is it running, where, which version. |
| `fly open` | Open the site in the browser. |
| `fly scale memory 2048` | More memory if `fly logs` shows it running out. |
| `fly apps destroy <name>` | Delete the app entirely. |

## Settings (environment variables)

Set with `fly secrets set NAME=value` (none are needed for a normal deploy):

| Name | Default | Meaning |
|---|---|---|
| `PITWALL_CORS_ORIGINS` | none | Extra sites allowed to call the API from a browser, comma separated (only if a *different* site uses it). |
| `PITWALL_SKIP_FASTF1` | `1` in the image | Skip the FastF1 team-colour lookup (needs the F1 login and a cache the server doesn't have); built-in colours are used. |
| `PORT` | `8080` | Port the server listens on. |

## Your own domain (optional)

```bash
fly certs add pitwall.yourdomain.com
```

It prints the DNS record to add at your domain registrar; HTTPS is set up automatically.

## If something goes wrong

- **Build fails on `COPY data/...`**: the data files are missing. Run the pipeline first.
- **Site loads but says "The API isn't running" / no races**: `fly logs` shows why.
  Usually the database didn't make it into the image (see above).
- **First visit is slow**: the app was asleep (`auto_stop_machines`); it wakes in a few
  seconds. Set `min_machines_running = 1` in `fly.toml` to keep it awake (costs a little).
- **Out of memory in the logs**: `fly scale memory 2048`.

## Render (no downloads: builds from GitHub)

Use this if installing the Fly CLI is a pain (slow connection). Render builds the same
Dockerfile on its servers straight from the GitHub repo; you only click through its
website. `render.yaml` holds the settings.

The catch: Render can only see what's **in the repo**, so the race database has to be
committed. Make the repo **private first** (GitHub → the repo → Settings → General →
Danger Zone → Change visibility → Private) so the raw data file isn't public.

1. **Put the data in the repo** (once the repo is private):

   ```bash
   git add -f data/f1.duckdb
   ```

   ```bash
   git commit -m "data: race database for deployment"
   ```

   ```bash
   git push
   ```

   (`-f` because `.gitignore` normally keeps the database out.)
2. Go to **render.com** → **Get Started** → sign up **with GitHub**, and allow Render to
   see the `pitwall` repo.
3. **New** → **Blueprint** → pick `pitwall` → **Apply**. Render reads `render.yaml` and
   starts building (5 to 10 minutes the first time; watch the log in the browser).
4. When it says **Live**, open the `https://pitwall-xxxx.onrender.com` link at the top.
   That's the address to share.

Updating: every push to `main` redeploys. After new races, run the pipeline, then
`git add -f data/f1.duckdb`, commit and push.

Free plan notes: it sleeps after 15 minutes without visitors and takes up to a minute to
wake; 512 MB of memory (enough for PITWALL; if the log shows it running out, the paid
Starter plan has more).

## What's in the image (and what isn't)

In: `api/`, `src/`, the two data files, the built site, `requirements.txt` packages.
Out (`.dockerignore`): `.venv`, the 300 MB FastF1 `cache/`, `outputs/`, tests, notes,
`.env` files, `.claude/`. No keys or passwords are needed or included.
