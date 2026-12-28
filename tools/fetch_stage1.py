#!/usr/bin/env python3
"""Stage 1: re-fetch OSM + GSJ DEM for Kameoka station 3x3 tiles (500 m each).

Fresh implementation for the rebuild. Old project code/data is not reused.
Free sources only, no API key:
  - OpenStreetMap via Overpass API (ODbL, (c) OpenStreetMap contributors)
  - GSJ seamless elevation tiles 'kyoto' z16 (CC BY; source: Kyoto Pref. /
    Forestry Agency via GSJ/AIST)
Coordinates: EPSG:6674 (JGD2011 Japan Plane Rectangular CS VI),
origin = Kameoka station south-exit T-junction.
X east+, Z south+, Y up+ (height - H0).
"""
import gzip, hashlib, io, json, math, os, sys, time, urllib.parse, urllib.request
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW_OSM = os.path.join(ROOT, "data/raw/osm")
RAW_DEM = os.path.join(ROOT, "data/raw/dem")
TILES = os.path.join(ROOT, "data/tiles")

ORIGIN_LAT, ORIGIN_LON = 35.0162453, 135.5823578
E0, N0, H0 = -38114.560, -109056.878, 90.460
TILE = 500.0
FETCH_HALF = 850.0          # fetch wider than 750 so boundary ways are whole
DEM_ZOOM = 16
DEM_STEP = 5.0              # m, grid spacing in converted tiles

# --- EPSG:6674 transverse Mercator (GRS80, lat0=36, lon0=136, k0=0.9999) ---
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
    # Newton iteration on fwd(); area is tiny so this converges immediately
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

# --- fetch helpers ---
def get(url, data=None, timeout=180):
    req = urllib.request.Request(url, data=data, headers={
        "User-Agent": "kyoto-real-openworld-rebuild stage1 (personal, free data)"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def fetch_osm():
    # lat/lon bbox covering +/-FETCH_HALF metres around origin
    corners = [inv(E0 + dx, N0 + dy) for dx in (-FETCH_HALF, FETCH_HALF)
               for dy in (-FETCH_HALF, FETCH_HALF)]
    s = min(c[0] for c in corners); n = max(c[0] for c in corners)
    w = min(c[1] for c in corners); e = max(c[1] for c in corners)
    bbox = f"{s:.7f},{w:.7f},{n:.7f},{e:.7f}"
    query = f"""[out:json][timeout:120];
(
  way["highway"]({bbox});
  way["building"]({bbox});
  way["railway"]({bbox});
  way["waterway"]({bbox});
  way["natural"]({bbox});
  way["landuse"]({bbox});
  way["leisure"]({bbox});
  relation["building"]({bbox});
  relation["natural"]({bbox});
  relation["landuse"]({bbox});
  relation["waterway"]({bbox});
);
out body;
>;
out skel qt;"""
    path = os.path.join(RAW_OSM, "overpass_9tiles.json")
    meta_path = os.path.join(RAW_OSM, "overpass_query.txt")
    with open(meta_path, "w") as fh:
        fh.write(query + "\n")
    body = get("https://overpass-api.de/api/interpreter",
               data=urllib.parse.urlencode({"data": query}).encode())
    with open(path, "wb") as fh:
        fh.write(body)
    return path, bbox

def slippy(lat, lon, z):
    n = 2 ** z
    x = int((lon + 180.0) / 360.0 * n)
    latr = math.radians(lat)
    y = int((1 - math.asinh(math.tan(latr)) / math.pi) / 2 * n)
    return x, y

def fetch_dem():
    corners = [inv(E0 + dx, N0 + dy) for dx in (-800, 800) for dy in (-800, 800)]
    xs, ys = [], []
    for lat, lon in corners:
        x, y = slippy(lat, lon, DEM_ZOOM)
        xs.append(x); ys.append(y)
    tiles = {}
    for tx in range(min(xs), max(xs) + 1):
        for ty in range(min(ys), max(ys) + 1):
            name = f"gsj_kyoto_z{DEM_ZOOM}_{tx}_{ty}.webp"
            path = os.path.join(RAW_DEM, name)
            if not os.path.exists(path):
                url = f"https://gbank.gsj.jp/seamless/elev2/kyoto/{DEM_ZOOM}/{tx}/{ty}.webp"
                body = get(url)
                with open(path, "wb") as fh:
                    fh.write(body)
                time.sleep(0.3)
            tiles[(tx, ty)] = path
    return tiles

# --- DEM sampling ---
class Dem:
    """GSJ numeric tiles: v=R*65536+G*256+B; h=v*0.01 (v<2^23),
    invalid v=2^23, h=(v-2^24)*0.01 (v>2^23). 512px tiles."""
    def __init__(self, tiles):
        self.imgs = {k: Image.open(v).convert("RGB") for k, v in tiles.items()}
        self.invalid = 0
        self.sampled = 0

    def height_at_latlon(self, lat, lon):
        n = 2 ** DEM_ZOOM
        fx = (lon + 180.0) / 360.0 * n
        fy = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
        tx, ty = int(fx), int(fy)
        img = self.imgs.get((tx, ty))
        if img is None:
            self.invalid += 1
            return None
        px = min(511, int((fx - tx) * 512))
        py = min(511, int((fy - ty) * 512))
        r, g, b = img.getpixel((px, py))
        v = r * 65536 + g * 256 + b
        self.sampled += 1
        if v == 2 ** 23:
            self.invalid += 1
            return None
        return v * 0.01 if v < 2 ** 23 else (v - 2 ** 24) * 0.01

    def height_at_xz(self, x, z):
        lat, lon = inv(E0 + x, N0 - z)
        return self.height_at_latlon(lat, lon)

# --- OSM conversion ---
KEEP_TAGS = ("highway", "building", "railway", "waterway", "natural",
             "landuse", "leisure", "name", "ref", "lanes", "width",
             "maxspeed", "oneway", "bridge", "tunnel", "layer",
             "building:levels", "height", "surface", "access", "foot",
             "bicycle", "service", "area")

def classify(tags):
    for k in ("highway", "building", "railway", "waterway", "natural",
              "landuse", "leisure"):
        if k in tags:
            return k
    return "other"

def convert(osm_path, dem):
    with open(osm_path) as fh:
        raw = json.load(fh)
    nodes, ways, relations = {}, {}, []
    for el in raw["elements"]:
        if el["type"] == "node":
            nodes[el["id"]] = to_xz(el["lat"], el["lon"])
        elif el["type"] == "way":
            ways[el["id"]] = el
        elif el["type"] == "relation":
            relations.append(el)

    features = []
    used_ways = set()
    for wid, el in ways.items():
        tags = el.get("tags", {})
        if not tags:
            continue
        pts = [nodes[i] for i in el.get("nodes", []) if i in nodes]
        if len(pts) < 2:
            continue
        used_ways.add(wid)
        features.append({
            "id": f"way/{wid}", "kind": classify(tags),
            "tags": {k: tags[k] for k in KEEP_TAGS if k in tags},
            "pts": [[round(x, 2), round(z, 2)] for x, z in pts],
            "closed": len(pts) > 2 and pts[0] == pts[-1],
        })
    # relations: keep member way rings (outer/inner) as polygons
    rel_count = 0
    for rel in relations:
        tags = rel.get("tags", {})
        rings = []
        for m in rel.get("members", []):
            if m.get("type") != "way" or m.get("ref") not in ways:
                continue
            pts = [nodes[i] for i in ways[m["ref"]].get("nodes", []) if i in nodes]
            if len(pts) >= 2:
                rings.append({"role": m.get("role", ""),
                              "pts": [[round(x, 2), round(z, 2)] for x, z in pts]})
        if rings:
            rel_count += 1
            features.append({
                "id": f"relation/{rel['id']}", "kind": classify(tags),
                "tags": {k: tags[k] for k in KEEP_TAGS if k in tags},
                "rings": rings, "closed": True,
            })

    manifest_tiles = []
    total_bytes = total_gz = 0
    for dz in (-1, 0, 1):
        for dx in (-1, 0, 1):
            x0, x1 = dx * TILE - TILE / 2, dx * TILE + TILE / 2
            z0, z1 = dz * TILE - TILE / 2, dz * TILE + TILE / 2
            in_tile = []
            for f in features:
                allpts = f["pts"] if "pts" in f else \
                    [p for r in f["rings"] for p in r["pts"]]
                xs = [p[0] for p in allpts]; zs = [p[1] for p in allpts]
                # include whole feature in every tile its bbox intersects,
                # so roads are never cut at tile boundaries (dedup by id)
                if max(xs) >= x0 and min(xs) <= x1 and max(zs) >= z0 and min(zs) <= z1:
                    in_tile.append(f)
            # DEM grid, rows z ascending (north to south)
            grid, gmin, gmax = [], None, None
            steps = int(TILE / DEM_STEP)
            for iz in range(steps + 1):
                row = []
                for ix in range(steps + 1):
                    h = dem.height_at_xz(x0 + ix * DEM_STEP, z0 + iz * DEM_STEP)
                    if h is None:
                        row.append(None)
                    else:
                        v = round(h - H0, 2)
                        row.append(v)
                        gmin = v if gmin is None else min(gmin, v)
                        gmax = v if gmax is None else max(gmax, v)
                grid.append(row)
            tile = {
                "tile": [dx, dz], "bounds_xz": [x0, z0, x1, z1],
                "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON,
                           "E0": E0, "N0": N0, "H0": H0, "crs": "EPSG:6674"},
                "dem": {"step_m": DEM_STEP, "rows_z_asc": grid,
                        "min_rel_m": gmin, "max_rel_m": gmax,
                        "source": "GSJ seamless elev2 kyoto z16"},
                "features": in_tile,
            }
            name = f"tile_{dx:+d}_{dz:+d}.json".replace("+", "p").replace("-", "m")
            blob = json.dumps(tile, ensure_ascii=False,
                              separators=(",", ":")).encode()
            with open(os.path.join(TILES, name), "wb") as fh:
                fh.write(blob)
            gz = len(gzip.compress(blob, 9))
            kinds = {}
            for f in in_tile:
                kinds[f["kind"]] = kinds.get(f["kind"], 0) + 1
            manifest_tiles.append({
                "file": name, "tile": [dx, dz], "bounds_xz": [x0, z0, x1, z1],
                "bytes": len(blob), "gzip_bytes": gz,
                "sha256": hashlib.sha256(blob).hexdigest(),
                "feature_counts": kinds,
                "dem_min_rel_m": gmin, "dem_max_rel_m": gmax,
            })
            total_bytes += len(blob); total_gz += gz
    return {
        "osm_nodes": len(nodes), "osm_ways_tagged": len(used_ways),
        "osm_relations_kept": rel_count, "features_total_unique": len(features),
        "tiles": manifest_tiles, "tiles_bytes": total_bytes,
        "tiles_gzip_bytes": total_gz,
    }

def main():
    for d in (RAW_OSM, RAW_DEM, TILES):
        os.makedirs(d, exist_ok=True)
    e, n = fwd(ORIGIN_LAT, ORIGIN_LON)
    print(f"origin check: E={e:.3f} (E0 {E0}) N={n:.3f} (N0 {N0}) "
          f"err={math.hypot(e-E0, n-N0):.4f} m")
    osm_path, bbox = fetch_osm()
    print("OSM bbox", bbox, os.path.getsize(osm_path), "bytes")
    dem_tiles = fetch_dem()
    print("DEM tiles", len(dem_tiles),
          sum(os.path.getsize(p) for p in dem_tiles.values()), "bytes")
    dem = Dem(dem_tiles)
    h_origin = dem.height_at_latlon(ORIGIN_LAT, ORIGIN_LON)
    print("DEM height at origin:", h_origin, "H0:", H0)
    result = convert(osm_path, dem)
    manifest = {
        "stage": 1, "generated": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "spec": "500m tiles, 3x3 around Kameoka station, EPSG:6674, "
                "X east+, Z south+, Y = height - H0",
        "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON,
                   "E0": E0, "N0": N0, "H0": H0},
        "osm_bbox_latlon": bbox,
        "dem_height_at_origin_m": h_origin,
        "dem_sampled": dem.sampled, "dem_invalid": dem.invalid,
        "sources": [
            {"name": "OpenStreetMap (Overpass API)",
             "license": "ODbL 1.0, (c) OpenStreetMap contributors",
             "url": "https://www.openstreetmap.org/copyright"},
            {"name": "GSJ seamless elevation tiles Ver.2 'kyoto' z16",
             "license": "CC BY (source data: Kyoto Prefecture / Forestry Agency, via GSJ/AIST)",
             "url": "https://tiles.gsj.jp/tiles/elev2/index.html"},
        ],
        **result,
    }
    with open(os.path.join(ROOT, "data/manifest_stage1.json"), "w") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    print(json.dumps({k: manifest[k] for k in
                      ("osm_nodes", "features_total_unique", "tiles_bytes",
                       "tiles_gzip_bytes", "dem_invalid")}, indent=1))
    for t in manifest["tiles"]:
        print(t["file"], t["bytes"], "gz", t["gzip_bytes"], t["feature_counts"],
              "dem", t["dem_min_rel_m"], "..", t["dem_max_rel_m"])

if __name__ == "__main__":
    main()
