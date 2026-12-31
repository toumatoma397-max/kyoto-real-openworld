#!/usr/bin/env python3
"""Kameoka-city-wide map data: 500 m tiles packed into 5x5 supertiles.

Sources (free, no API key):
  - OpenStreetMap via Overpass API (ODbL, (c) OpenStreetMap contributors)
  - GSJ seamless elevation tiles 'kyoto' z15 (CC BY; source: Kyoto Pref. /
    Forestry Agency via GSJ/AIST)
Coordinates: EPSG:6674, origin = Kameoka station south-exit T-junction.
X east+, Z south+, Y up+ (height - H0). Same convention as fetch_stage1.py.

Output:
  data/city/super_<sx>_<sz>.json  (sx,sz = floor(tile/5); 2.5 km square)
    {sx, sz, x0, z0, dem:{step_m:10, n:251, unit:"dm_rel_H0", b64:int16 LE},
     tiles:{"cx,cz":{f:[feature,...]}}}
    feature: {i:id, k:'h'|'r'|'w'|'b', t:{tags}, p:[dx,dz,...] (decimetres
    relative to tile origin x0=cx*500-250, z0=cz*500-250)}
    building relations: {i,k:'b',t, r:[[role,[dx,dz,...]],...]}
  data/city_manifest.json

Line features are clipped to each 500 m tile (no overlap, pieces meet at
tile edges). Buildings are stored whole in every tile their bbox touches
(runtime dedups by id). Tiles = city boundary tiles + 1-tile dilation.
Raw downloads are cached under data/raw/city/ (gitignored).
"""
import base64, gzip, hashlib, json, math, os, struct, sys, time
import urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "data/raw/city")
OUT = os.path.join(ROOT, "data/city")
ORIGIN_LAT, ORIGIN_LON = 35.0162453, 135.5823578
E0, N0, H0 = -38114.560, -109056.878, 90.460
TILE = 500.0
DEM_ZOOM = 15
DEM_STEP = 10.0

_a, _f = 6378137.0, 1 / 298.257222101
_e2 = _f * (2 - _f)
_lat0, _lon0, _k0 = math.radians(36), math.radians(136), 0.9999

def _merid(phi):
    e4, e6 = _e2 ** 2, _e2 ** 3
    return _a * ((1 - _e2/4 - 3*e4/64 - 5*e6/256) * phi
                 - (3*_e2/8 + 3*e4/32 + 45*e6/1024) * math.sin(2*phi)
                 + (15*e4/256 + 45*e6/1024) * math.sin(4*phi)
                 - (35*e6/3072) * math.sin(6*phi))

def fwd(lat, lon):
    phi, lam = math.radians(lat), math.radians(lon)
    ep2 = _e2 / (1 - _e2)
    N = _a / math.sqrt(1 - _e2 * math.sin(phi) ** 2)
    T, C = math.tan(phi) ** 2, ep2 * math.cos(phi) ** 2
    A = (lam - _lon0) * math.cos(phi)
    x = _k0 * N * (A + (1 - T + C) * A**3 / 6
                   + (5 - 18*T + T*T + 72*C - 58*ep2) * A**5 / 120)
    y = _k0 * (_merid(phi) - _merid(_lat0) + N * math.tan(phi) *
               (A*A/2 + (5 - T + 9*C + 4*C*C) * A**4 / 24
                + (61 - 58*T + T*T + 600*C - 330*ep2) * A**6 / 720))
    return x, y

def inv(x, y):
    lat, lon = ORIGIN_LAT, ORIGIN_LON
    for _ in range(8):
        ex, ny = fwd(lat, lon)
        dx, dy = x - ex, y - ny
        if abs(dx) < 1e-6 and abs(dy) < 1e-6:
            break
        lat += dy / 111000.0
        lon += dx / (111000.0 * math.cos(math.radians(lat)))
    return lat, lon

def to_xz(lat, lon):
    e, n = fwd(lat, lon)
    return e - E0, -(n - N0)

def get(url, data=None, timeout=240):
    req = urllib.request.Request(url, data=data, headers={
        "User-Agent": "kyoto-real-openworld-rebuild citymap (personal, free data)"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def overpass(query, cache_name):
    path = os.path.join(RAW, cache_name)
    if os.path.exists(path) and os.path.getsize(path) > 100:
        return json.load(open(path))
    for attempt in range(4):
        try:
            body = get("https://overpass-api.de/api/interpreter",
                       data=urllib.parse.urlencode({"data": query}).encode())
            d = json.loads(body)
            if "elements" not in d:
                raise ValueError(str(d)[:200])
            with open(path, "wb") as fh:
                fh.write(body)
            print(cache_name, len(body), "bytes", len(d["elements"]), "elements", flush=True)
            time.sleep(1)
            return d
        except Exception as e:
            print("retry", cache_name, attempt, e, flush=True)
            time.sleep(15 * (attempt + 1))
    raise RuntimeError(cache_name)

# ---------- boundary ----------
def boundary_rings(name="亀岡市", cache="boundary.json"):
    d = overpass('[out:json][timeout:120];'
                 f'relation["boundary"="administrative"]["admin_level"="7"]["name"="{name}"];'
                 'out geom;', cache)
    rel = d["elements"][0]
    segs = []
    for m in rel.get("members", []):
        if m.get("role") == "inner":
            continue
        g = m.get("geometry", [])
        if len(g) >= 2:
            segs.append([to_xz(p["lat"], p["lon"]) for p in g])
    # stitch segments into rings by endpoint matching
    rings = []
    while segs:
        ring = segs.pop()
        grew = True
        while grew:
            grew = False
            for i, s in enumerate(segs):
                if math.hypot(s[0][0]-ring[-1][0], s[0][1]-ring[-1][1]) < 1.0:
                    ring += s[1:]; segs.pop(i); grew = True; break
                if math.hypot(s[-1][0]-ring[-1][0], s[-1][1]-ring[-1][1]) < 1.0:
                    ring += list(reversed(s))[1:]; segs.pop(i); grew = True; break
                if math.hypot(s[-1][0]-ring[0][0], s[-1][1]-ring[0][1]) < 1.0:
                    ring = s[:-1] + ring; segs.pop(i); grew = True; break
                if math.hypot(s[0][0]-ring[0][0], s[0][1]-ring[0][1]) < 1.0:
                    ring = list(reversed(s))[:-1] + ring; segs.pop(i); grew = True; break
        rings.append(ring)
    print("boundary rings", [len(r) for r in rings], flush=True)
    return rings

_edge_buckets = None
def in_rings(x, z, rings):
    inside = False
    if _edge_buckets is not None:
        for xi, zi, xj, zj in _edge_buckets.get(math.floor(z / TILE), ()):
            if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
                inside = not inside
        return inside
    for ring in rings:
        for i in range(len(ring)):
            xi, zi = ring[i]
            xj, zj = ring[i - 1]
            if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
                inside = not inside
    return inside

def city_tiles(rings):
    xs = [p[0] for r in rings for p in r]; zs = [p[1] for r in rings for p in r]
    cx0 = math.floor((min(xs) + 250) / TILE); cx1 = math.floor((max(xs) + 250) / TILE)
    cz0 = math.floor((min(zs) + 250) / TILE); cz1 = math.floor((max(zs) + 250) / TILE)
    print("tile bbox cx", cx0, cx1, "cz", cz0, cz1, flush=True)
    global _edge_buckets
    _edge_buckets = {}
    for r in rings:
        for i in range(len(r)):
            xi, zi = r[i]; xj, zj = r[i - 1]
            for b in range(math.floor(min(zi, zj) / TILE), math.floor(max(zi, zj) / TILE) + 1):
                _edge_buckets.setdefault(b, []).append((xi, zi, xj, zj))
    verts = {}
    for r in rings:
        for x, z in r:
            verts.setdefault((math.floor((x+250)/TILE), math.floor((z+250)/TILE)), 0)
    core = set()
    for cz in range(cz0, cz1 + 1):
        for cx in range(cx0, cx1 + 1):
            x0, z0 = cx * TILE - 250, cz * TILE - 250
            pts = [(x0+250, z0+250), (x0+10, z0+10), (x0+490, z0+10),
                   (x0+10, z0+490), (x0+490, z0+490)]
            if (cx, cz) in verts or any(in_rings(x, z, rings) for x, z in pts):
                core.add((cx, cz))
    dilated = set(core)
    for cx, cz in core:
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                dilated.add((cx + dx, cz + dz))
    print("core tiles", len(core), "with dilation", len(dilated), flush=True)
    return core, dilated

# ---------- OSM features ----------
KEEP = ("highway", "building", "railway", "waterway", "bridge", "tunnel",
        "layer", "area", "building:levels", "height", "plateau_height")

def fetch_osm_blocks(tiles, prefix="osm", block_m=4500):
    xs = [cx * TILE for cx, _ in tiles]; zs = [cz * TILE for _, cz in tiles]
    # lat/lon bbox of tile area + 300 m margin
    corners = [inv(E0 + x, N0 - z) for x in (min(xs)-550, max(xs)+550)
               for z in (min(zs)-550, max(zs)+550)]
    s = min(c[0] for c in corners); n = max(c[0] for c in corners)
    w = min(c[1] for c in corners); e = max(c[1] for c in corners)
    print("osm bbox", s, w, n, e, flush=True)
    width_m = (e - w) * 91000; height_m = (n - s) * 111000
    COLS = max(1, math.ceil(width_m / block_m)); ROWS = max(1, math.ceil(height_m / block_m))
    print("osm blocks", COLS, "x", ROWS, flush=True)
    nodes, ways, relations = {}, {}, {}
    tile_set = set(tiles)
    for r in range(ROWS):
        for c in range(COLS):
            bs = s + (n - s) * r / ROWS; bn = s + (n - s) * (r + 1) / ROWS
            bw = w + (e - w) * c / COLS; be = w + (e - w) * (c + 1) / COLS
            # 対象区画に触れないブロックは取得しない（京都市のような細長い市域対策）
            bx0, bz1 = to_xz(bs, bw); bx1, bz0 = to_xz(bn, be)
            hit = any(bx0 - 600 <= cx * TILE <= bx1 + 600 and
                      bz0 - 600 <= cz * TILE <= bz1 + 600 for cx, cz in tile_set)
            if not hit:
                continue
            bbox = f"{bs:.7f},{bw:.7f},{bn:.7f},{be:.7f}"
            q = f"""[out:json][timeout:240];
(
  way["highway"]({bbox});
  way["building"]({bbox});
  way["railway"="rail"]({bbox});
  way["waterway"]({bbox});
  relation["building"]({bbox});
);
out body;
>;
out skel qt;"""
            d = overpass(q, f"{prefix}_block_{COLS}x{ROWS}_{c}_{r}.json")
            for el in d["elements"]:
                if el["type"] == "node":
                    nodes[el["id"]] = (el["lat"], el["lon"])
                elif el["type"] == "way":
                    if el.get("tags"):
                        ways[el["id"]] = el
                    elif el["id"] not in ways:
                        ways[el["id"]] = el  # member geometry for relations
                elif el["type"] == "relation":
                    relations[el["id"]] = el
    print("nodes", len(nodes), "ways", len(ways), "relations", len(relations), flush=True)
    return nodes, ways, relations

def clip_seg(ax, az, bx, bz, x0, z0, x1, z1):
    dx, dz = bx - ax, bz - az
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, ax - x0), (dx, x1 - ax), (-dz, az - z0), (dz, z1 - az)):
        if abs(p) < 1e-12:
            if q < 0:
                return None
        else:
            t = q / p
            if p < 0:
                t0 = max(t0, t)
            else:
                t1 = min(t1, t)
            if t0 > t1:
                return None
    return (ax + dx * t0, az + dz * t0, ax + dx * t1, az + dz * t1, t0, t1)

def assign_features(nodes, ways, relations, tiles):
    xz = {i: to_xz(lat, lon) for i, (lat, lon) in nodes.items()}
    per_tile = {t: [] for t in tiles}
    stats = {"h": 0, "r": 0, "w": 0, "b": 0, "pieces": 0}
    def tile_range(minx, minz, maxx, maxz):
        for cz in range(math.floor((minz+250)/TILE), math.floor((maxz+250)/TILE) + 1):
            for cx in range(math.floor((minx+250)/TILE), math.floor((maxx+250)/TILE) + 1):
                if (cx, cz) in per_tile:
                    yield cx, cz
    def enc(pts, cx, cz):
        ox, oz = cx * TILE - 250, cz * TILE - 250
        out = []
        for x, z in pts:
            out += [round((x - ox) * 10), round((z - oz) * 10)]
        return out
    for wid, el in ways.items():
        tags = el.get("tags") or {}
        if not tags:
            continue
        pts = [xz[i] for i in el.get("nodes", []) if i in xz]
        if len(pts) < 2:
            continue
        t = {k: tags[k] for k in KEEP if k in tags}
        xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
        if "building" in tags:
            for cx, cz in tile_range(min(xs), min(zs), max(xs), max(zs)):
                per_tile[(cx, cz)].append({"i": f"way/{wid}", "k": "b", "t": t,
                                           "p": enc(pts, cx, cz)})
                stats["b"] += 1
            continue
        kind = ("h" if "highway" in tags else
                "r" if tags.get("railway") == "rail" else
                "w" if "waterway" in tags else None)
        if not kind:
            continue
        for cx, cz in tile_range(min(xs), min(zs), max(xs), max(zs)):
            x0, z0 = cx * TILE - 250, cz * TILE - 250
            x1, z1 = x0 + TILE, z0 + TILE
            runs, run = [], []
            for k in range(1, len(pts)):
                c = clip_seg(*pts[k-1], *pts[k], x0, z0, x1, z1)
                if c is None:
                    if len(run) >= 2: runs.append(run)
                    run = []
                    continue
                a = (c[0], c[1]); b = (c[2], c[3])
                if run and math.hypot(a[0]-run[-1][0], a[1]-run[-1][1]) < 0.05:
                    if math.hypot(b[0]-run[-1][0], b[1]-run[-1][1]) >= 0.05:
                        run.append(b)
                else:
                    if len(run) >= 2: runs.append(run)
                    run = [a, b] if math.hypot(b[0]-a[0], b[1]-a[1]) >= 0.05 else [a]
            if len(run) >= 2:
                runs.append(run)
            for ri, run in enumerate(runs):
                per_tile[(cx, cz)].append(
                    {"i": f"way/{wid}#{cx},{cz}#{ri}", "k": kind, "t": t,
                     "p": enc(run, cx, cz)})
                stats[kind] += 1; stats["pieces"] += 1
    for rid, rel in relations.items():
        tags = rel.get("tags") or {}
        if "building" not in tags:
            continue
        rings = []
        allpts = []
        for m in rel.get("members", []):
            if m.get("type") != "way" or m.get("ref") not in ways:
                continue
            pts = [xz[i] for i in ways[m["ref"]].get("nodes", []) if i in xz]
            if len(pts) >= 2:
                rings.append((m.get("role", ""), pts)); allpts += pts
        if not rings:
            continue
        t = {k: tags[k] for k in KEEP if k in tags}
        xs = [p[0] for p in allpts]; zs = [p[1] for p in allpts]
        for cx, cz in tile_range(min(xs), min(zs), max(xs), max(zs)):
            per_tile[(cx, cz)].append(
                {"i": f"relation/{rid}", "k": "b", "t": t,
                 "r": [[role, enc(pts, cx, cz)] for role, pts in rings]})
            stats["b"] += 1
    print("feature stats", stats, flush=True)
    return per_tile

# ---------- DEM ----------
def slippy_f(lat, lon, z):
    n = 2 ** z
    fx = (lon + 180.0) / 360.0 * n
    fy = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return fx, fy

def fetch_dem_tiles(supers):
    needed = set()
    for sx, sz in supers:
        x0 = sx * 5 * TILE - 250; z0 = sz * 5 * TILE - 250
        for x in (x0, x0 + 2500):
            for z in (z0, z0 + 2500):
                lat, lon = inv(E0 + x, N0 - z)
                fx, fy = slippy_f(lat, lon, DEM_ZOOM)
                needed.add((int(fx), int(fy)))
    # expand by one tile ring to be safe at edges
    needed = {(x+dx, y+dy) for x, y in needed for dx in (-1, 0, 1) for dy in (-1, 0, 1)}
    print("dem z15 tiles needed", len(needed), flush=True)
    def dl(t):
        tx, ty = t
        path = os.path.join(RAW, f"dem_z{DEM_ZOOM}_{tx}_{ty}.webp")
        if os.path.exists(path) and os.path.getsize(path) > 1000:
            return t, path
        url = f"https://gbank.gsj.jp/seamless/elev2/kyoto/{DEM_ZOOM}/{tx}/{ty}.webp"
        try:
            body = get(url, timeout=60)
            with open(path, "wb") as fh:
                fh.write(body)
            return t, path
        except Exception as e:
            print("dem fail", t, e, flush=True)
            return t, None
    imgs = {}
    with ThreadPoolExecutor(8) as ex:
        for t, path in ex.map(dl, sorted(needed)):
            if path:
                imgs[t] = np.asarray(Image.open(path).convert("RGB")).astype(np.int32)
    print("dem tiles loaded", len(imgs), flush=True)
    return imgs

def fetch_gsi_tiles(supers):
    """GSJ kyoto DEMの欠測補完用: 国土地理院 標高タイル dem_png z14。
    出典明示で利用可（地理院タイル利用規約）。"""
    needed = set()
    for sx, sz in supers:
        x0 = sx * 5 * TILE - 250; z0 = sz * 5 * TILE - 250
        for x in (x0, x0 + 2500):
            for z in (z0, z0 + 2500):
                lat, lon = inv(E0 + x, N0 - z)
                fx, fy = slippy_f(lat, lon, 14)
                needed.add((int(fx), int(fy)))
    needed = {(x+dx, y+dy) for x, y in needed for dx in (-1, 0, 1) for dy in (-1, 0, 1)}
    print("gsi z14 tiles needed", len(needed), flush=True)
    def dl(t):
        tx, ty = t
        path = os.path.join(RAW, f"gsi_dem_z14_{tx}_{ty}.png")
        if os.path.exists(path) and os.path.getsize(path) > 1000:
            return t, path
        url = f"https://cyberjapandata.gsi.go.jp/xyz/dem_png/14/{tx}/{ty}.png"
        try:
            body = get(url, timeout=60)
            with open(path, "wb") as fh:
                fh.write(body)
            return t, path
        except Exception as e:
            print("gsi fail", t, e, flush=True)
            return t, None
    imgs = {}
    with ThreadPoolExecutor(8) as ex:
        for t, path in ex.map(dl, sorted(needed)):
            if path:
                imgs[t] = np.asarray(Image.open(path).convert("RGB")).astype(np.int32)
    print("gsi tiles loaded", len(imgs), flush=True)
    return imgs

def sample_numeric(imgs, lat, lon, zoom, px_size):
    nn = 2 ** zoom
    fx = (lon + 180.0) / 360.0 * nn
    fy = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * nn
    tx = fx.astype(int); ty = fy.astype(int)
    px = np.minimum(px_size - 1, ((fx - tx) * px_size).astype(int))
    py = np.minimum(px_size - 1, ((fy - ty) * px_size).astype(int))
    h = np.full(lat.shape, np.nan)
    for t, img in imgs.items():
        if t[0] < tx.min() or t[0] > tx.max() or t[1] < ty.min() or t[1] > ty.max():
            continue
        m = (tx == t[0]) & (ty == t[1])
        if not m.any():
            continue
        rgb = img[py[m], px[m]]
        v = rgb[:, 0] * 65536 + rgb[:, 1] * 256 + rgb[:, 2]
        vals = np.where(v < 2**23, v * 0.01, (v - 2**24) * 0.01)
        h[m] = np.where(v == 2**23, np.nan, vals)
    return h

def dem_grid(imgs, x0, z0, gsi_imgs=None):
    """251x251 grid, 10 m step, dm relative to H0, rows z ascending."""
    n = 251
    xs = x0 + np.arange(n) * DEM_STEP
    zs = z0 + np.arange(n) * DEM_STEP
    # lat/lon via local linear approx refined once (grid is only 2.5 km)
    lat0, lon0 = inv(E0 + x0, N0 - z0)
    lat1, lon1 = inv(E0 + x0 + 2500, N0 - z0)
    lat2, lon2 = inv(E0 + x0, N0 - z0 - 2500)
    # lat/lon per grid point: lat = lat0 + a*dx + b*dz etc.
    dlat_dx = (lat1 - lat0) / 2500; dlon_dx = (lon1 - lon0) / 2500
    # lat2/lon2 は南端(z0+2500)。zが増えるほど緯度は下がる
    dlat_dz = (lat2 - lat0) / 2500; dlon_dz = (lon2 - lon0) / 2500
    DX, DZ = np.meshgrid(xs - x0, zs - z0)
    lat = lat0 + dlat_dx * DX + dlat_dz * DZ
    lon = lon0 + dlon_dx * DX + dlon_dz * DZ
    h = sample_numeric(imgs, lat, lon, DEM_ZOOM, 512)
    if gsi_imgs and np.isnan(h).any():
        h2 = sample_numeric(gsi_imgs, lat, lon, 14, 256)
        h = np.where(np.isnan(h), h2, h)
    invalid = int(np.isnan(h).sum())
    # fill invalid by iterative neighbour average
    for _ in range(60):
        if not np.isnan(h).any():
            break
        pad = np.pad(h, 1, mode="edge")
        neigh = np.nanmean(np.stack([pad[:-2, 1:-1], pad[2:, 1:-1],
                                      pad[1:-1, :-2], pad[1:-1, 2:]]), axis=0)
        h = np.where(np.isnan(h), neigh, h)
    h = np.where(np.isnan(h), H0, h)
    dm = np.round((h - H0) * 10).astype(np.int16)
    return dm, invalid

def super_name(sx, sz):
    return f"super_{sx:+d}_{sz:+d}.json".replace("+", "p").replace("-", "m")

def add_city(name, cache, prefix, relation, cz_min=None, final=False):
    """既存manifest/supertileを保ったまま、隣接市をマージ追加する。
    既存区画は再生成しない。新規区画だけOSM/DEMを取得し、
    既存supertileと重なる場合はそのtilesへ追記する（DEMは既存を流用）。"""
    os.makedirs(RAW, exist_ok=True); os.makedirs(OUT, exist_ok=True)
    man_path = os.path.join(ROOT, "data/city_manifest.json")
    manifest = json.load(open(man_path))
    existing = {tuple(map(int, t.split(","))) for t in manifest["tiles"]}
    existing_core = {tuple(map(int, t.split(","))) for t in manifest["core_tiles"]}
    rings = boundary_rings(name, cache)
    core, dilated = city_tiles(rings)
    if cz_min is not None:  # 北部拡張の段階切り（タイル中心 z >= cz_min*500）
        core = {t for t in core if t[1] >= cz_min}
        dilated = {t for t in dilated if t[1] >= cz_min}
    new_tiles = dilated - existing
    print(name, "core", len(core), "new tiles", len(new_tiles), flush=True)
    if not new_tiles:
        print("nothing to add"); return
    nodes, ways, relations = fetch_osm_blocks(new_tiles, prefix=prefix, block_m=2500)
    per_tile = assign_features(nodes, ways, relations, new_tiles)
    del nodes, ways, relations
    import gc; gc.collect()
    supers = {}
    for cx, cz in new_tiles:
        supers.setdefault((math.floor(cx / 5), math.floor(cz / 5)), []).append((cx, cz))
    print("supertiles touched", len(supers), flush=True)
    # DEMは新規supertile分だけ（既存supertileはDEM流用）。
    # メモリ対策でsupertileを32件ずつ処理し、DEM画像は都度解放する
    super_meta = {(s_["sx"], s_["sz"]): s_ for s_ in manifest["supers"]}
    items = sorted(supers.items())
    for chunk_start in range(0, len(items), 32):
        chunk = items[chunk_start:chunk_start + 32]
        fresh = [k for k, _ in chunk
                 if not os.path.exists(os.path.join(OUT, super_name(*k)))]
        imgs = fetch_dem_tiles(fresh) if fresh else {}
        gsi_imgs = fetch_gsi_tiles(fresh) if fresh else {}
        for (sx, sz), members in chunk:
            fname = super_name(sx, sz)
            path = os.path.join(OUT, fname)
            if os.path.exists(path):
                sup = json.load(open(path)); invalid = super_meta.get((sx, sz), {}).get("dem_invalid_filled", 0)
            else:
                x0 = sx * 5 * TILE - 250; z0 = sz * 5 * TILE - 250
                dm, invalid = dem_grid(imgs, x0, z0, gsi_imgs)
                sup = {"sx": sx, "sz": sz, "x0": x0, "z0": z0,
                       "dem": {"step_m": DEM_STEP, "n": 251, "unit": "dm_rel_H0",
                               "b64": base64.b64encode(dm.tobytes()).decode()},
                       "tiles": {}}
            for cx, cz in sorted(members):
                sup["tiles"][f"{cx},{cz}"] = {"f": per_tile.pop((cx, cz))}
            blob = json.dumps(sup, ensure_ascii=False, separators=(",", ":")).encode()
            with open(path, "wb") as fh:
                fh.write(blob)
            super_meta[(sx, sz)] = {
                "file": fname, "sx": sx, "sz": sz,
                "tiles": sorted(sup["tiles"].keys(), key=lambda t: tuple(map(int, t.split(",")))),
                "bytes": len(blob), "gzip_bytes": len(gzip.compress(blob, 9)),
                "dem_invalid_filled": invalid,
                "sha256": hashlib.sha256(blob).hexdigest()}
            print(fname, len(blob), "tiles", len(sup["tiles"]), flush=True)
    all_tiles = existing | dilated
    all_core = existing_core | core
    manifest["generated"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    if final:  # 北部拡張最終段階: cz_min=None で市町全域
        manifest["spec"] = ("Kameoka + Kyoto city + Nantan/Kyotanba full area (north final) 500m tiles (+1 dilation), packed 5x5 supertiles, "
                            "EPSG:6674, X east+, Z south+, Y = height - H0, DEM 10m grid")
    else:
        phase = { -24: "phase1", -35: "phase2", -40: "phase3", -56: "phase4" }.get(cz_min, "phase?")
        manifest["spec"] = (f"Kameoka + Kyoto city + Nantan/Kyotanba (north {phase}, cz>={cz_min}) 500m tiles (+1 dilation), packed 5x5 supertiles, "
                            "EPSG:6674, X east+, Z south+, Y = height - H0, DEM 10m grid")
    manifest["boundary_relations"] = sorted(set(
        manifest.get("boundary_relations", [manifest.get("boundary_relation", "relation/357785")]) + [relation]))
    manifest["core_tiles"] = sorted((f"{cx},{cz}" for cx, cz in all_core),
                                     key=lambda t: tuple(map(int, t.split(","))))
    manifest["tiles"] = sorted((f"{cx},{cz}" for cx, cz in all_tiles),
                                key=lambda t: tuple(map(int, t.split(","))))
    manifest["supers"] = [super_meta[k] for k in sorted(super_meta)]
    manifest["total_bytes"] = sum(s_["bytes"] for s_ in manifest["supers"])
    manifest["total_gzip_bytes"] = sum(s_["gzip_bytes"] for s_ in manifest["supers"])
    with open(man_path, "w") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    print("TOTAL", manifest["total_bytes"], "gz", manifest["total_gzip_bytes"],
          "supers", len(manifest["supers"]), "tiles", len(all_tiles), "core", len(all_core))

def main():
    os.makedirs(RAW, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    rings = boundary_rings()
    core, tiles = city_tiles(rings)
    nodes, ways, relations = fetch_osm_blocks(tiles)
    per_tile = assign_features(nodes, ways, relations, tiles)
    supers = {}
    for cx, cz in tiles:
        supers.setdefault((math.floor(cx / 5), math.floor(cz / 5)), []).append((cx, cz))
    print("supertiles", len(supers), flush=True)
    imgs = fetch_dem_tiles(supers.keys())
    gsi_imgs = fetch_gsi_tiles(supers.keys())
    manifest_supers = []
    total = total_gz = 0
    for (sx, sz), members in sorted(supers.items()):
        x0 = sx * 5 * TILE - 250; z0 = sz * 5 * TILE - 250
        dm, invalid = dem_grid(imgs, x0, z0, gsi_imgs)
        sup = {
            "sx": sx, "sz": sz, "x0": x0, "z0": z0,
            "dem": {"step_m": DEM_STEP, "n": 251, "unit": "dm_rel_H0",
                    "b64": base64.b64encode(dm.tobytes()).decode()},
            "tiles": {f"{cx},{cz}": {"f": per_tile[(cx, cz)]}
                      for cx, cz in sorted(members)},
        }
        name = f"super_{sx:+d}_{sz:+d}.json".replace("+", "p").replace("-", "m")
        blob = json.dumps(sup, ensure_ascii=False, separators=(",", ":")).encode()
        with open(os.path.join(OUT, name), "wb") as fh:
            fh.write(blob)
        gz = len(gzip.compress(blob, 9))
        total += len(blob); total_gz += gz
        manifest_supers.append({"file": name, "sx": sx, "sz": sz,
                                "tiles": sorted(f"{cx},{cz}" for cx, cz in members),
                                "bytes": len(blob), "gzip_bytes": gz,
                                "dem_invalid_filled": invalid,
                                "sha256": hashlib.sha256(blob).hexdigest()})
        print(name, len(blob), "gz", gz, "tiles", len(members),
              "dem_invalid", invalid, flush=True)
    manifest = {
        "generated": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "spec": "Kameoka city 500m tiles (+1 dilation), packed 5x5 supertiles, "
                "EPSG:6674, X east+, Z south+, Y = height - H0, DEM 10m grid",
        "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON, "E0": E0, "N0": N0, "H0": H0},
        "boundary_relation": "relation/357785",
        "core_tiles": sorted(f"{cx},{cz}" for cx, cz in core),
        "tiles": sorted(f"{cx},{cz}" for cx, cz in tiles),
        "supers": manifest_supers,
        "total_bytes": total, "total_gzip_bytes": total_gz,
        "sources": [
            {"name": "OpenStreetMap (Overpass API)",
             "license": "ODbL 1.0, (c) OpenStreetMap contributors",
             "url": "https://www.openstreetmap.org/copyright"},
            {"name": "GSI elevation tiles dem_png z14 (fill for GSJ gaps)",
             "license": "Geospatial Information Authority of Japan tile terms; credit required",
             "url": "https://maps.gsi.go.jp/development/ichiran.html"},
            {"name": "GSJ seamless elevation tiles Ver.2 'kyoto' z15",
             "license": "CC BY (source data: Kyoto Prefecture / Forestry Agency, via GSJ/AIST)",
             "url": "https://tiles.gsj.jp/tiles/elev2/index.html"},
        ],
    }
    with open(os.path.join(ROOT, "data/city_manifest.json"), "w") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    print("TOTAL", total, "gz", total_gz, "supers", len(manifest_supers))

if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--add-kyoto", action="store_true",
                    help="既存マップへ京都市（relation/357794）をマージ追加")
    ap.add_argument("--add-north-phase1", action="store_true",
                    help="北部拡張Phase1: 南丹市+京丹波町 cz>=-24（園部まで）")
    ap.add_argument("--add-north-phase2", action="store_true",
                    help="北部拡張Phase2: 南丹市+京丹波町 cz>=-35（日吉まで）")
    ap.add_argument("--add-north-phase3", action="store_true",
                    help="北部拡張Phase3: 南丹市+京丹波町 cz>=-40（丹波IC/京丹波みずほICまで）")
    ap.add_argument("--add-north-phase4", action="store_true",
                    help="北部拡張Phase4: 南丹市+京丹波町 cz>=-56（和知まで）")
    ap.add_argument("--add-north-final", action="store_true",
                    help="北部拡張最終段階: 南丹市+京丹波町 全域（cz_min=None、美山・京丹波北部含む）")
    args = ap.parse_args()
    if args.add_north_final:
        add_city("南丹市", "boundary_nantan.json", "nantan", "relation/357246", cz_min=None, final=True)
        add_city("京丹波町", "boundary_kyotanba.json", "kyotanba", "relation/357247", cz_min=None, final=True)
    elif args.add_north_phase4:
        add_city("南丹市", "boundary_nantan.json", "nantan", "relation/357246", cz_min=-56)
        add_city("京丹波町", "boundary_kyotanba.json", "kyotanba", "relation/357247", cz_min=-56)
    elif args.add_north_phase3:
        add_city("南丹市", "boundary_nantan.json", "nantan", "relation/357246", cz_min=-40)
        add_city("京丹波町", "boundary_kyotanba.json", "kyotanba", "relation/357247", cz_min=-40)
    elif args.add_north_phase2:
        add_city("南丹市", "boundary_nantan.json", "nantan", "relation/357246", cz_min=-35)
        add_city("京丹波町", "boundary_kyotanba.json", "kyotanba", "relation/357247", cz_min=-35)
    elif args.add_north_phase1:
        add_city("南丹市", "boundary_nantan.json", "nantan", "relation/357246", cz_min=-24)
        add_city("京丹波町", "boundary_kyotanba.json", "kyotanba", "relation/357247", cz_min=-24)
    elif args.add_kyoto:
        add_city("京都市", "boundary_kyoto.json", "kyoto", "relation/357794")
    else:
        main()
