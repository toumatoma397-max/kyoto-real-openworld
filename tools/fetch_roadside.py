#!/usr/bin/env python3
"""Roadside objects from OpenStreetMap (ODbL, (c) OpenStreetMap contributors).

Real mapped positions only: power poles/towers, utility poles, street lamps,
trees, traffic signals (nodes) and guard rails / fences / hedges / walls
(ways). Note: utility poles along streets are barely mapped in Japan
(479 in Kameoka+Kyoto). Estimated poles were removed 2026-12-29 at the
user's request; only real positions are shown. PLATEAU city furniture
(Kyoto, Pontocho area only) is merged on top by tools/plateau_frn.py.

Output: data/roadside/super_<sx>_<sz>.json + data/roadside/manifest.json
  {sx, sz, x0, z0, p:[[code,dx,dz,height_dm,crown_dm],...],
   l:[[code,id,[dx,dz,...]],...]}
  dx/dz are decimetres relative to the supertile origin (x0=sx*2500-250),
  same EPSG:6674-derived X/Z convention as fetch_city.py.
  Point codes: 0 pole, 1 tower, 2 street lamp, 3 tree, 4 traffic signal, 5 sign (PLATEAU).
  Line codes: 0 guard_rail, 1 fence, 2 hedge, 3 wall.
Raw Overpass responses are cached under data/raw/roadside/ (gitignored).
"""
import gzip, hashlib, json, math, os, sys, time
import urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from fetch_city import to_xz  # noqa: E402  (coordinate conversion, shared)

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "data/raw/roadside")
OUT = os.path.join(ROOT, "data/roadside")
POINT_CODE = {}
LINE_CODE = {"guard_rail": 0, "fence": 1, "hedge": 2, "wall": 3}
AREAS = [("kameoka", 357785), ("kyoto", 357794)]


def fetch_area(name, rel):
    path = os.path.join(RAW, f"{name}.json")
    if os.path.exists(path) and os.path.getsize(path) > 100:
        return json.load(open(path))
    q = f"""[out:json][timeout:300];
rel({rel});map_to_area->.a;
(
 node["power"~"^(pole|tower)$"](area.a);
 node["man_made"="utility_pole"](area.a);
 node["highway"="street_lamp"](area.a);
 node["natural"="tree"](area.a);
 node["highway"="traffic_signals"](area.a);
 way["barrier"~"^(guard_rail|fence|hedge|wall)$"](area.a);
);
out geom;"""
    req = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": q}).encode(),
        headers={"User-Agent": "kyoto-real-openworld roadside (personal, free data)"})
    with urllib.request.urlopen(req, timeout=320) as r:
        body = r.read()
    with open(path, "wb") as fh:
        fh.write(body)
    print(name, len(body), "bytes", flush=True)
    return json.loads(body)


def point_code(tags):
    if tags.get("power") == "pole" or tags.get("man_made") == "utility_pole":
        return 0
    if tags.get("power") == "tower":
        return 1
    if tags.get("highway") == "street_lamp":
        return 2
    if tags.get("natural") == "tree":
        return 3
    if tags.get("highway") == "traffic_signals":
        return 4
    return None


def dm(value):
    try:
        return int(round(float(value) * 10))
    except (TypeError, ValueError):
        return 0


def super_key(x, z):
    # supertile sx covers tiles 5*sx..5*sx+4, i.e. x in [sx*2500-250, +2500)
    return math.floor((x + 250) / 2500), math.floor((z + 250) / 2500)


def main():
    os.makedirs(RAW, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    # only keep objects in/near the existing map tiles
    manifest = json.load(open(os.path.join(ROOT, "data/city_manifest.json")))
    tile_set = {tuple(map(int, t.split(","))) for t in manifest["tiles"]}

    def near_map(x, z):
        cx, cz = math.floor((x + 250) / 500), math.floor((z + 250) / 500)
        return any((cx + dx, cz + dz) in tile_set
                   for dx in (-1, 0, 1) for dz in (-1, 0, 1))

    supers = {}
    stats = {"points": {}, "lines": {}, "dropped_outside": 0}
    seen_lines = set()
    for name, rel in AREAS:
        data = fetch_area(name, rel)
        for el in data["elements"]:
            tags = el.get("tags") or {}
            if el["type"] == "node":
                code = point_code(tags)
                if code is None:
                    continue
                x, z = to_xz(el["lat"], el["lon"])
                if not near_map(x, z):
                    stats["dropped_outside"] += 1
                    continue
                sx, sz = super_key(x, z)
                x0, z0 = sx * 2500 - 250, sz * 2500 - 250
                sup = supers.setdefault((sx, sz), {"p": [], "l": []})
                sup["p"].append([code, round((x - x0) * 10), round((z - z0) * 10),
                                 dm(tags.get("height")), dm(tags.get("diameter_crown"))])
                stats["points"][code] = stats["points"].get(code, 0) + 1
            elif el["type"] == "way" and tags.get("barrier") in LINE_CODE:
                lid = f"way/{el['id']}"
                if lid in seen_lines:
                    continue
                pts = [to_xz(p["lat"], p["lon"]) for p in el.get("geometry", [])]
                if len(pts) < 2 or not any(near_map(x, z) for x, z in pts):
                    stats["dropped_outside"] += 1
                    continue
                seen_lines.add(lid)
                code = LINE_CODE[tags["barrier"]]
                xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
                # store in every supertile the bbox touches; runtime dedups by id
                for sz in range(super_key(min(xs), min(zs))[1],
                                super_key(max(xs), max(zs))[1] + 1):
                    for sx in range(super_key(min(xs), min(zs))[0],
                                    super_key(max(xs), max(zs))[0] + 1):
                        x0, z0 = sx * 2500 - 250, sz * 2500 - 250
                        enc = []
                        for x, z in pts:
                            enc += [round((x - x0) * 10), round((z - z0) * 10)]
                        supers.setdefault((sx, sz), {"p": [], "l": []})["l"].append(
                            [code, lid, enc])
                stats["lines"][code] = stats["lines"].get(code, 0) + 1

    meta = []
    total = total_gz = 0
    for (sx, sz), sup in sorted(supers.items()):
        if not sup["p"] and not sup["l"]:
            continue
        name = f"super_{sx:+d}_{sz:+d}.json".replace("+", "p").replace("-", "m")
        blob = json.dumps({"sx": sx, "sz": sz, "x0": sx * 2500 - 250,
                           "z0": sz * 2500 - 250, "p": sup["p"], "l": sup["l"]},
                          separators=(",", ":")).encode()
        with open(os.path.join(OUT, name), "wb") as fh:
            fh.write(blob)
        gz = len(gzip.compress(blob, 9))
        total += len(blob); total_gz += gz
        meta.append({"file": name, "sx": sx, "sz": sz, "points": len(sup["p"]),
                     "lines": len(sup["l"]), "bytes": len(blob),
                     "sha256": hashlib.sha256(blob).hexdigest()})
    out = {"generated": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
           "spec": "OSM roadside objects per 2.5km supertile; codes in tools/fetch_roadside.py",
           "sources": [{"name": "OpenStreetMap (Overpass API)",
                        "license": "ODbL 1.0, (c) OpenStreetMap contributors",
                        "url": "https://www.openstreetmap.org/copyright"}],
           "stats": stats, "supers": meta,
           "total_bytes": total, "total_gzip_bytes": total_gz}
    with open(os.path.join(OUT, "manifest.json"), "w") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print("stats", stats)
    print("supers", len(meta), "bytes", total, "gz", total_gz)


if __name__ == "__main__":
    main()
