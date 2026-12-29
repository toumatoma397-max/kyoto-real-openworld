#!/usr/bin/env python3
"""Landscape data: OSM land-use raster + coarse horizon DEM.

1) Land use (OSM via Overpass, ODbL, (c) OpenStreetMap contributors):
   forest / farmland / park / water / residential / commercial etc. polygons
   for Kameoka + Kyoto, rasterised onto a 10 m grid and packed per 2.5 km
   supertile as run-length encoded rows. Runtime (src/landuse.js) samples
   the code at each terrain vertex and colours the ground accordingly, so
   fields, forests, parks, river surfaces and urban ground follow the real
   mapped polygons and the DEM exactly. Painting order is largest polygon
   first, so small specific areas (a park inside a residential zone) win.
   Scanline even-odd fill over all member edges handles multipolygons
   without ring assembly.
2) Horizon DEM (GSI elevation tiles dem_png z12, attribution required):
   150 m grid over the whole map extent + 8 km margin, int16 dm relative
   to H0, base64. Runtime builds a distant terrain ring around the 1.5 km
   window so the surrounding mountains (Higashiyama, Arashiyama, the
   Kameoka basin rim) are visible instead of a flat blue horizon.

Outputs: data/landuse/super_<sx>_<sz>.json + manifest.json,
         data/horizon.json
Raw downloads cached under data/raw/landuse/ (gitignored).
"""
import base64, gzip, hashlib, json, math, os, sys, time
import urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from fetch_city import to_xz, inv, E0, N0, H0  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "data/raw/landuse")
OUT = os.path.join(ROOT, "data/landuse")
AREAS = [("kameoka", 357785), ("kyoto", 357794)]
CELL = 10.0          # land-use raster cell (m)
SUPER = 2500.0       # supertile edge (m), same convention as roadside
N = int(SUPER / CELL)  # 250

# code: 0 none, 1 forest, 2 farmland, 3 grass, 4 park, 5 sports,
#       6 water, 7 residential, 8 commercial/industrial, 9 cemetery,
#       10 scrub/heath, 11 sand/rock/quarry, 12 railway land
CODE = {}
for v in ("forest", "wood"):
    CODE[v] = 1
for v in ("farmland", "orchard", "allotments", "vineyard", "greenhouse_horticulture"):
    CODE[v] = 2
for v in ("grass", "meadow", "grassland", "village_green", "recreation_ground", "common"):
    CODE[v] = 3
for v in ("park", "garden", "playground", "nature_reserve"):
    CODE[v] = 4
for v in ("pitch", "track", "golf_course", "sports_centre", "stadium"):
    CODE[v] = 5
for v in ("water", "reservoir", "basin", "wetland"):
    CODE[v] = 6
CODE["residential"] = 7
for v in ("commercial", "retail", "industrial", "education", "religious"):
    CODE[v] = 8
CODE["cemetery"] = 9
for v in ("scrub", "heath"):
    CODE[v] = 10
for v in ("sand", "beach", "bare_rock", "scree", "quarry"):
    CODE[v] = 11
CODE["railway"] = 12

VALUES = "|".join(sorted(CODE))


def fetch_area(name, rel):
    path = os.path.join(RAW, f"{name}.json")
    if os.path.exists(path) and os.path.getsize(path) > 100:
        return json.load(open(path))
    q = f"""[out:json][timeout:300];
rel({rel});map_to_area->.a;
(
 way["landuse"~"^({VALUES})$"](area.a);
 relation["landuse"~"^({VALUES})$"](area.a);
 way["natural"~"^({VALUES})$"](area.a);
 relation["natural"~"^({VALUES})$"](area.a);
 way["leisure"~"^({VALUES})$"](area.a);
 relation["leisure"~"^({VALUES})$"](area.a);
);
out geom;"""
    req = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": q}).encode(),
        headers={"User-Agent": "kyoto-real-openworld landscape (personal, free data)"})
    with urllib.request.urlopen(req, timeout=320) as r:
        body = r.read()
    with open(path, "wb") as fh:
        fh.write(body)
    print(name, len(body), "bytes", flush=True)
    return json.loads(body)


def feature_rings(el):
    """All member edges as rings in X/Z (assembly not needed for scanline)."""
    rings = []
    if el["type"] == "way":
        pts = [to_xz(p["lat"], p["lon"]) for p in el.get("geometry", [])]
        if len(pts) >= 3:
            rings.append(pts)
    else:
        for m in el.get("members", []):
            if m.get("type") != "way":
                continue
            pts = [to_xz(p["lat"], p["lon"]) for p in m.get("geometry", [])]
            if len(pts) >= 2:
                rings.append(pts)
    return rings


def build_landuse(tile_set):
    # supertiles intersecting the map (+1 supertile margin is unnecessary:
    # terrain window is inside the map tiles)
    wanted = set()
    for cx, cz in tile_set:
        for x in (cx * 500 - 250, cx * 500 + 250):
            for z in (cz * 500 - 250, cz * 500 + 250):
                wanted.add((math.floor((x + 250) / SUPER), math.floor((z + 250) / SUPER)))
    grids = {k: bytearray(N * N) for k in wanted}

    features = []
    seen = set()
    for name, rel in AREAS:
        data = fetch_area(name, rel)
        for el in data["elements"]:
            key = (el["type"], el["id"])
            if key in seen:
                continue
            seen.add(key)
            tags = el.get("tags") or {}
            code = CODE.get(tags.get("landuse") or tags.get("natural") or tags.get("leisure"))
            if not code:
                continue
            rings = feature_rings(el)
            if not rings:
                continue
            xs = [p[0] for r in rings for p in r]
            zs = [p[1] for r in rings for p in r]
            bbox_area = (max(xs) - min(xs)) * (max(zs) - min(zs))
            features.append((bbox_area, code, rings))
    # largest first: small specific polygons paint over big zones
    features.sort(key=lambda f: -f[0])
    print("landuse features", len(features), flush=True)

    painted = 0
    for _, code, rings in features:
        # bucket edge/scanline intersections by global raster row
        rows = {}
        for ring in rings:
            pts = ring if ring[0] == ring[-1] else ring + [ring[0]]
            for (ax, az), (bx, bz) in zip(pts, pts[1:]):
                if az == bz:
                    continue
                z0, z1 = (az, bz) if az < bz else (bz, az)
                # rows whose centre zc = -250+5+10*j ... global: centre = 10*j+5
                j0 = math.ceil((z0 - 5) / CELL)
                j1 = math.ceil((z1 - 5) / CELL) - 1
                for j in range(j0, j1 + 1):
                    zc = j * CELL + 5
                    t = (zc - az) / (bz - az)
                    rows.setdefault(j, []).append(ax + (bx - ax) * t)
        for j, xs in rows.items():
            if len(xs) < 2:
                continue
            xs.sort()
            zc = j * CELL + 5
            sz = math.floor((zc + 250) / SUPER)
            lj = int((zc - (sz * SUPER - 250)) // CELL)
            if lj < 0 or lj >= N:
                continue
            for a, b in zip(xs[0::2], xs[1::2]):
                i0 = math.ceil((a - 5) / CELL)
                i1 = math.ceil((b - 5) / CELL) - 1
                for i in range(i0, i1 + 1):
                    xc = i * CELL + 5
                    sx = math.floor((xc + 250) / SUPER)
                    grid = grids.get((sx, sz))
                    if grid is None:
                        continue
                    li = int((xc - (sx * SUPER - 250)) // CELL)
                    if 0 <= li < N:
                        grid[lj * N + li] = code
                        painted += 1
    print("painted cells", painted, flush=True)

    os.makedirs(OUT, exist_ok=True)
    meta, total, total_gz = [], 0, 0
    for (sx, sz), grid in sorted(grids.items()):
        if not any(grid):
            continue
        # run-length encode each row: [[code,count],...] flattened
        rows = []
        for j in range(N):
            row = grid[j * N:(j + 1) * N]
            runs = []
            cur, cnt = row[0], 1
            for v in row[1:]:
                if v == cur:
                    cnt += 1
                else:
                    runs += [cur, cnt]
                    cur, cnt = v, 1
            runs += [cur, cnt]
            rows.append(runs)
        name = f"super_{sx:+d}_{sz:+d}.json".replace("+", "p").replace("-", "m")
        blob = json.dumps({"sx": sx, "sz": sz, "x0": sx * SUPER - 250,
                           "z0": sz * SUPER - 250, "cell": CELL, "n": N,
                           "rows": rows}, separators=(",", ":")).encode()
        with open(os.path.join(OUT, name), "wb") as fh:
            fh.write(blob)
        gz = len(gzip.compress(blob, 9))
        total += len(blob)
        total_gz += gz
        cells = sum(1 for v in grid if v)
        meta.append({"file": name, "sx": sx, "sz": sz, "cells": cells,
                     "bytes": len(blob), "sha256": hashlib.sha256(blob).hexdigest()})
    manifest = {"generated": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
                "spec": "OSM landuse/natural/leisure polygons rasterised to 10m cells, "
                        "2.5km supertiles, RLE rows. Codes: 1 forest 2 farmland 3 grass "
                        "4 park 5 sports 6 water 7 residential 8 commercial/industrial "
                        "9 cemetery 10 scrub 11 sand/rock 12 railway",
                "source": "OpenStreetMap via Overpass (ODbL, (c) OpenStreetMap contributors)",
                "supers": meta}
    with open(os.path.join(OUT, "manifest.json"), "w") as fh:
        json.dump(manifest, fh, separators=(",", ":"))
    print(f"landuse supers {len(meta)} total {total} gzip {total_gz}", flush=True)
    return manifest


# ---- horizon DEM (GSI dem_png z12, 150 m grid) ----
H_STEP = 150.0
H_MARGIN = 8000.0


def build_horizon(tile_set):
    xs = [cx * 500 for cx, _ in tile_set]
    zs = [cz * 500 for _, cz in tile_set]
    x0 = math.floor((min(xs) - 250 - H_MARGIN) / H_STEP) * H_STEP
    x1 = math.ceil((max(xs) + 250 + H_MARGIN) / H_STEP) * H_STEP
    z0 = math.floor((min(zs) - 250 - H_MARGIN) / H_STEP) * H_STEP
    z1 = math.ceil((max(zs) + 250 + H_MARGIN) / H_STEP) * H_STEP
    nx = int((x1 - x0) / H_STEP) + 1
    nz = int((z1 - z0) / H_STEP) + 1
    print(f"horizon grid {nx}x{nz} x[{x0},{x1}] z[{z0},{z1}]", flush=True)

    zoom = 12
    # lat/lon per grid point (linear approx per row is plenty at 150 m)
    lat = np.zeros((nz, nx))
    lon = np.zeros((nz, nx))
    for j in range(nz):
        z = z0 + j * H_STEP
        la, lo = inv(E0 + x0, N0 - z)
        lb, lob = inv(E0 + x1, N0 - z)
        lat[j] = la + (lb - la) * np.arange(nx) / (nx - 1)
        lon[j] = lo + (lob - lo) * np.arange(nx) / (nx - 1)

    nn = 2 ** zoom
    fx = (lon + 180.0) / 360.0 * nn
    fy = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * nn
    tx, ty = fx.astype(int), fy.astype(int)
    needed = sorted({(int(a), int(b)) for a, b in zip(tx.ravel(), ty.ravel())})
    print("gsi z12 tiles", len(needed), flush=True)

    def dl(t):
        path = os.path.join(RAW, f"gsi_dem_z12_{t[0]}_{t[1]}.png")
        if os.path.exists(path) and os.path.getsize(path) > 100:
            return t, path
        url = f"https://cyberjapandata.gsi.go.jp/xyz/dem_png/12/{t[0]}/{t[1]}.png"
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": "kyoto-real-openworld landscape (personal, free data)"})
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read()
            with open(path, "wb") as fh:
                fh.write(body)
            return t, path
        except Exception as e:  # noqa: BLE001
            print("gsi fail", t, e, flush=True)
            return t, None

    imgs = {}
    with ThreadPoolExecutor(8) as ex:
        for t, path in ex.map(dl, needed):
            if path:
                imgs[t] = np.asarray(Image.open(path).convert("RGB")).astype(np.int32)
    print("gsi tiles loaded", len(imgs), flush=True)

    px = np.minimum(255, ((fx - tx) * 256).astype(int))
    py = np.minimum(255, ((fy - ty) * 256).astype(int))
    h = np.full((nz, nx), np.nan)
    for (a, b), img in imgs.items():
        mask = (tx == a) & (ty == b)
        if not mask.any():
            continue
        rgb = img[py[mask], px[mask]]
        v = rgb[:, 0] * 65536 + rgb[:, 1] * 256 + rgb[:, 2]
        vals = np.where(v == 8388608, np.nan,
                        np.where(v < 8388608, v * 0.01, (v - 16777216) * 0.01))
        h[mask] = vals
    # fill missing (sea / no data) by neighbour average
    for _ in range(200):
        if not np.isnan(h).any():
            break
        filled = h.copy()
        for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            src = np.roll(h, (dj, di), axis=(0, 1))
            m = np.isnan(filled) & ~np.isnan(src)
            filled[m] = src[m]
        h = filled
    h = np.nan_to_num(h, nan=0.0)
    dm = np.clip(np.round((h - H0) * 10), -32768, 32767).astype("<i2")
    blob = {"generated": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "spec": "GSI dem_png z12 sampled to 150m grid, int16 dm rel H0, rows z asc",
            "source": "国土地理院 標高タイル (dem_png)",
            "x0": x0, "z0": z0, "step": H_STEP, "nx": nx, "nz": nz,
            "h_min": float(h.min()), "h_max": float(h.max()),
            "b64": base64.b64encode(dm.tobytes()).decode()}
    path = os.path.join(ROOT, "data/horizon.json")
    with open(path, "w") as fh:
        json.dump(blob, fh, separators=(",", ":"))
    print(f"horizon.json {os.path.getsize(path)} bytes h[{h.min():.0f},{h.max():.0f}]",
          flush=True)


def main():
    os.makedirs(RAW, exist_ok=True)
    manifest = json.load(open(os.path.join(ROOT, "data/city_manifest.json")))
    tile_set = {tuple(map(int, t.split(","))) for t in manifest["tiles"]}
    if "--horizon-only" not in sys.argv:
        build_landuse(tile_set)
    if "--landuse-only" not in sys.argv:
        build_horizon(tile_set)


if __name__ == "__main__":
    main()
