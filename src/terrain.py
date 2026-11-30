"""Real surroundings for the track maps, from OpenStreetMap (Overpass API).

Used by circuits.py. For a circuit it fetches the raceway, roads, water, parkland, woods,
sand / gravel, car parks and buildings around the venue, then lines the F1 outline up
with OSM's raceway (rigid ICP: rotation + translation, both handednesses tried, scale is
fixed because both are metres) so every feature can be moved into the outline's own
coordinates. Returns None when the fit is poor, so a bad match never draws wrong terrain.
"""

import json
import logging
import math
import time
from pathlib import Path

import numpy as np
import requests
from scipy.spatial import cKDTree

log = logging.getLogger("terrain")

OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
HEADERS = {"User-Agent": "pitwall-local/1.0 (track maps)"}
OVERPASS_PAUSE_S = 4      # be polite to the public Overpass server between circuits
MARGIN_M = 600            # fetch this far beyond the outline's own extent
MAX_FIT_P90_M = 20        # 90% of the outline must sit this close to OSM's track, else no terrain
START_OFFSETS_M = (-400, 0, 400)  # also try starting this far off the venue point / track centre
COARSE_STEPS, FINE_STEPS = 15, 30  # ICP iterations per pose in the coarse and fine passes
REFINE_TOP = 12                    # coarse poses refined
SCALES = (0.96, 0.98, 1.0, 1.02, 1.04)
CACHE = Path(__file__).resolve().parent.parent / "cache" / "osm"  # Overpass answers, so re-runs are free
SIMPLIFY_M = 4            # drop vertices closer than this to the last one kept
VIEW_PAD = 170            # map units shown round the outline (the plate in TrackMap3D.tsx)
MAX_BUILDINGS = 450       # largest N only, so a city circuit doesn't ship 10k boxes

# Where each venue is (same table as web/src/features/landing/circuits.ts).
COORDS = {
    "Melbourne": (-37.8497, 144.968), "Shanghai": (31.3389, 121.2197), "Suzuka": (34.8431, 136.5407),
    "Sakhir": (26.0325, 50.5106), "Jeddah": (21.6319, 39.1044), "Miami Gardens": (25.9581, -80.2389),
    "Imola": (44.3439, 11.7167), "Monte Carlo": (43.7347, 7.4206), "Barcelona": (41.57, 2.2611),
    "Madrid": (40.4637, -3.616), "Montréal": (45.5, -73.5228), "Spielberg": (47.2197, 14.7647),
    "Silverstone": (52.0786, -1.0169), "Spa-Francorchamps": (50.4372, 5.9714), "Budapest": (47.5789, 19.2486),
    "Zandvoort": (52.3888, 4.5409), "Monza": (45.6156, 9.2811), "Baku": (40.3725, 49.8533),
    "Kuala Lumpur": (2.7608, 101.7382), "Marina Bay": (1.2914, 103.864), "Austin": (30.1328, -97.6411),
    "Mexico City": (19.4042, -99.0907), "São Paulo": (-23.7036, -46.6997), "Las Vegas": (36.1147, -115.173),
    "Lusail": (25.49, 51.4542), "Yas Marina": (24.4672, 54.6031),
}

# road class -> drawn width in metres (before the map's exaggeration)
ROAD_WIDTH_M = {
    "motorway": 16, "trunk": 14, "primary": 11, "secondary": 9, "tertiary": 7,
    "unclassified": 5, "residential": 5, "service": 3.5, "raceway": 9,
}

AREA_LAYERS = {
    "water": [("natural", "water"), ("waterway", "riverbank"), ("landuse", "reservoir"), ("landuse", "basin")],
    "wood": [("landuse", "forest"), ("natural", "wood"), ("natural", "scrub")],
    "green": [("landuse", "grass"), ("landuse", "meadow"), ("landuse", "recreation_ground"),
              ("landuse", "village_green"), ("leisure", "park"), ("leisure", "golf_course"),
              ("natural", "grassland"), ("natural", "heath")],
    "sand": [("natural", "sand"), ("natural", "beach"), ("landuse", "construction")],
    "paved": [("amenity", "parking")],
}


def _fetch(location: str, lat: float, lng: float, radius: int) -> list[dict]:
    """Overpass answer for a venue, from the local cache when we already have it."""
    path = CACHE / f"{location}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    elements = _query(lat, lng, radius)
    time.sleep(OVERPASS_PAUSE_S)
    CACHE.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(elements), encoding="utf-8")
    return elements


def _query(lat: float, lng: float, radius: int) -> list[dict]:
    around = f"(around:{radius},{lat},{lng})"
    roads = "|".join(ROAD_WIDTH_M)
    parts = [f'way["highway"~"^({roads})$"]{around};', f'way["building"]{around};',
             f'way["waterway"~"^(river|canal)$"]{around};']
    for tags in AREA_LAYERS.values():
        for k, v in tags:
            parts += [f'way["{k}"="{v}"]{around};', f'relation["{k}"="{v}"]{around};']
    q = f"[out:json][timeout:120];({''.join(parts)});out geom;"
    attempts = 4
    for attempt in range(attempts):
        server = OVERPASS[attempt % len(OVERPASS)]  # alternate mirrors: the main one is often overloaded
        r = requests.post(server, data={"data": q}, headers=HEADERS, timeout=180)
        if r.status_code in (429, 502, 503, 504) and attempt < attempts - 1:
            log.info("Overpass busy (%s at %s), trying again", r.status_code, server)
            time.sleep(20)
            continue
        r.raise_for_status()
        return r.json()["elements"]
    return []


class _Local:
    """Lat/lng <-> metres east / north of a reference point (fine at circuit scale)."""

    def __init__(self, lat: float, lng: float):
        self.lat0, self.lng0 = lat, lng
        self.kx = 111_320 * math.cos(math.radians(lat))
        self.ky = 110_540

    def __call__(self, pts: list[dict]) -> np.ndarray:
        return np.array([[(p["lon"] - self.lng0) * self.kx, (p["lat"] - self.lat0) * self.ky] for p in pts])


def _densify(lines: list[np.ndarray], step: float = 5.0) -> np.ndarray:
    out = []
    for g in lines:
        for a, b in zip(g, g[1:]):
            n = max(1, int(np.hypot(*(b - a)) / step))
            out += [a + (b - a) * k / n for k in range(n)]
    return np.array(out)


def _kabsch(src: np.ndarray, dst: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Rotation R and translation t with src @ R.T + t ~ dst (proper rotation only)."""
    ms, md = src.mean(0), dst.mean(0)
    u, _, vt = np.linalg.svd((src - ms).T @ (dst - md))
    r = (u @ vt).T
    if np.linalg.det(r) < 0:
        vt[-1] *= -1
        r = (u @ vt).T
    return r, md - ms @ r.T


def _icp(x: np.ndarray, target: np.ndarray, tree: cKDTree, steps: int) -> tuple[np.ndarray, float]:
    """Rigid ICP from pose x; returns the moved points and their p90 distance to the target."""
    for _ in range(steps):
        dist, idx = tree.query(x)
        keep = dist <= np.quantile(dist, 0.85)  # trim: pit lanes, other layouts
        r, t = _kabsch(x[keep], target[idx[keep]])
        x = x @ r.T + t
    return x, float(np.quantile(tree.query(x)[0], 0.9))


def fit(outline_m: np.ndarray, target: np.ndarray, starts: list[np.ndarray]) -> tuple[np.ndarray, np.ndarray, float] | None:
    """Best map outline -> OSM: (2x2 linear part, translation, p90 error in metres).

    Coarse pass: short rigid ICP from every 4 degrees, both handednesses and each start
    point. Fine pass: the best few poses refined at scales round 1 (the outline's length is
    a resampled racing line, so it can be a little off OSM's centre line). The score is the
    90th percentile of outline-to-target distance, untrimmed, so matching most of a street
    grid doesn't pass.
    """
    tree = cKDTree(target)
    coarse = []
    for mirror in (1.0, -1.0):
        a0 = outline_m * [mirror, 1.0]
        c0 = a0 - a0.mean(0)
        for start in starts:
            for th in np.radians(np.arange(0, 360, 4)):
                rot = np.array([[math.cos(th), -math.sin(th)], [math.sin(th), math.cos(th)]])
                x, err = _icp(c0 @ rot.T + start, target, tree, COARSE_STEPS)
                coarse.append((err, mirror, x))
    coarse.sort(key=lambda c: c[0])
    best = None
    for _, mirror, x in coarse[:REFINE_TOP]:
        a0 = outline_m * [mirror, 1.0]
        r0, t0 = _kabsch(a0, x)  # pose reached by the coarse pass
        for sc in SCALES:
            xs, err = _icp((a0 * sc) @ r0.T + t0 + (x.mean(0) - ((a0 * sc) @ r0.T + t0).mean(0)), target, tree, FINE_STEPS)
            if best is None or err < best[0]:
                r, t = _kabsch(a0 * sc, xs)
                best = (err, r @ np.diag([mirror * sc, sc]), t)
    if best is None:
        return None
    err, lin, t = best
    return lin, t, err


def _simplify(g: np.ndarray) -> np.ndarray:
    keep = [g[0]]
    for p in g[1:]:
        if np.hypot(*(p - keep[-1])) >= SIMPLIFY_M:
            keep.append(p)
    if len(g) > 1 and not np.array_equal(keep[-1], g[-1]):
        keep.append(g[-1])
    return np.array(keep)


def _area(g: np.ndarray) -> float:
    x, y = g[:, 0], g[:, 1]
    return 0.5 * abs(float(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))))


def _layer_of(tags: dict) -> str | None:
    if "building" in tags:
        return "buildings"
    for layer, pairs in AREA_LAYERS.items():
        if any(tags.get(k) == v for k, v in pairs):
            return layer
    return None


def terrain(location: str, outline_view: np.ndarray, length_km: float) -> dict | None:
    """Terrain layers as SVG path data in the map's view space.

    outline_view: the stored outline (map coordinates: rotated, scaled, y down).
    length_km:    its real length, which fixes the map scale; the fit finds the rest
                  (rotation, position, and the y flip as the mirrored case).
    """
    loop = np.vstack([outline_view, outline_view[:1]])
    k = length_km * 1000 / float(np.sum(np.hypot(*np.diff(loop, axis=0).T)))  # metres per map unit
    outline_m = outline_view * k

    lo = outline_view.min(0) - VIEW_PAD
    hi = outline_view.max(0) + VIEW_PAD

    def to_view(g: np.ndarray) -> np.ndarray:
        return g / k

    def shown(g_view: np.ndarray) -> bool:  # any vertex on the plate
        return bool(np.any(np.all((g_view >= lo) & (g_view <= hi), axis=1)))

    if location not in COORDS:
        return None
    lat, lng = COORDS[location]
    local = _Local(lat, lng)
    extent = float(np.max(np.hypot(*(outline_m - outline_m.mean(0)).T)))
    elements = _fetch(location, lat, lng, int(extent + MARGIN_M))

    def lines(kind: str) -> list[np.ndarray]:
        return [local(e["geometry"]) for e in elements if e["type"] == "way" and e.get("geometry")
                and (e.get("tags", {}).get("highway") == "raceway" if kind == "raceway"
                     else e.get("tags", {}).get("highway") in ROAD_WIDTH_M)]

    offsets = [np.array([dx, dy], float) for dx in START_OFFSETS_M for dy in START_OFFSETS_M]
    found = None
    raceway = lines("raceway")
    if raceway:  # a permanent circuit: OSM maps it as a raceway
        target = _densify(raceway)
        found = fit(outline_m, target, [target.mean(0), *offsets])
    if found is None or found[2] > MAX_FIT_P90_M:  # a street circuit: it runs on public roads
        street = fit(outline_m, _densify(lines("roads")), offsets)
        if street and (found is None or street[2] < found[2]):
            found = street
    if found is None or found[2] > MAX_FIT_P90_M:
        log.warning("%s: outline doesn't match OSM (%s m off), no terrain",
                    location, f"{found[2]:.0f}" if found else "?")
        return None
    lin, t, err = found

    def to_f1(g: np.ndarray) -> np.ndarray:  # OSM metres -> outline frame metres
        return (g - t) @ np.linalg.inv(lin).T

    areas: dict[str, list[np.ndarray]] = {k: [] for k in [*AREA_LAYERS, "buildings"]}
    roads: dict[float, list[np.ndarray]] = {}
    rivers: list[np.ndarray] = []
    for e in elements:
        tags = e.get("tags", {})
        geoms = [e["geometry"]] if e["type"] == "way" else \
            [m["geometry"] for m in e.get("members", []) if m.get("role") == "outer" and m.get("geometry")]
        for raw in geoms:
            if not raw or len(raw) < 2:
                continue
            g = _simplify(to_f1(local(raw)))
            if len(g) < 2:
                continue
            hw = tags.get("highway")
            if hw in ROAD_WIDTH_M:
                roads.setdefault(ROAD_WIDTH_M[hw], []).append(g)
            elif tags.get("waterway") in ("river", "canal"):
                rivers.append(g)
            elif (layer := _layer_of(tags)) and len(g) >= 3 and raw[0] == raw[-1]:
                areas[layer].append(g)

    on_plate = [g for g in areas["buildings"] if shown(to_view(g))]
    areas["buildings"] = sorted(on_plate, key=_area, reverse=True)[:MAX_BUILDINGS]

    def path(gs: list[np.ndarray], closed: bool) -> str:
        out = []
        for g in gs:
            v = to_view(g).round(1)
            if not shown(v):
                continue
            out.append("M" + "L".join(f"{x:g} {y:g}" for x, y in v) + ("Z" if closed else ""))
        return "".join(out)

    log.info("%s: terrain fitted (90%% within %.1f m), %d buildings, %d road groups",
             location, err, len(areas["buildings"]), len(roads))
    return {
        "fit_error_m": round(err, 1),
        "areas": {k: path(v, True) for k, v in areas.items() if v},
        "roads": [{"w_m": w, "d": path(gs, False)} for w, gs in sorted(roads.items())],
        "rivers": path(rivers, False),
    }
