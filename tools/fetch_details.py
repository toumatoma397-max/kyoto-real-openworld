#!/usr/bin/env python3
"""Real-position roadside details from OpenStreetMap (ODbL).

Retaining walls (barrier=retaining_wall ways) and point objects whose mapped
position is real: vending machines, bus stops, benches, bollards, cycle
barriers and gates. Positions are real data; orientation/height tags are
almost entirely absent, so runtime dimensions/orientation are documented
estimates (see src/roadside.js). No estimated placement is generated here.

Kept in data/details/ (same 2.5km supertile format as data/roadside) so the
existing roadside dataset incl. PLATEAU merge is never regenerated/clobbered.
Point codes: 7 vending (attr: 1 drinks 2 cigarettes 3 ice_cream 4 sake
5 other), 8 bus_stop (attr bits: 1 shelter=yes 2 shelter=no 4 bench=yes
8 bench=no), 9 bench, 10 bollard, 11 cycle_barrier, 12 gate.
Row: [code, dx_dm, dz_dm, height_dm, attr, direction_deg_or_-1].
Line codes: 4 retaining_wall. Row: [code, id, [dx,dz,...] dm].
Raw Overpass responses cached under data/raw/details/ (gitignored).
"""
import gzip, hashlib, json, math, os, sys, time
import urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from fetch_city import to_xz  # noqa: E402
from fetch_roadside import super_key  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "data/raw/details")
OUT = os.path.join(ROOT, "data/details")
AREAS = [("kameoka", 357785), ("kyoto", 357794)]
VENDING_ATTR = {"drinks": 1, "cigarettes": 2, "ice_cream": 3, "sake": 4}


def fetch_area(name, rel):
    path = os.path.join(RAW, f"{name}.json")
    if os.path.exists(path) and os.path.getsize(path) > 100:
        return json.load(open(path))
    q = f"""[out:json][timeout:300];
rel({rel});map_to_area->.a;
(
 node["amenity"="vending_machine"](area.a);
 node["highway"="bus_stop"](area.a);
 node["amenity"="bench"](area.a);
 node["barrier"~"^(bollard|cycle_barrier|gate)$"](area.a);
 way["barrier"="retaining_wall"](area.a);
);
out geom;"""
    req = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": q}).encode(),
        headers={"User-Agent": "kyoto-real-openworld details (personal, free data)"})
    with urllib.request.urlopen(req, timeout=320) as r:
        body = r.read()
    os.makedirs(RAW, exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(body)
    print(name, len(body), "bytes", flush=True)
    return json.loads(body)


def point_code_attr(tags):
    if tags.get("amenity") == "vending_machine":
        return 7, VENDING_ATTR.get(tags.get("vending"), 5 if tags.get("vending") else 0)
    if tags.get("highway") == "bus_stop":
        attr = 0
        if tags.get("shelter") == "yes": attr |= 1
        if tags.get("shelter") == "no": attr |= 2
        if tags.get("bench") == "yes": attr |= 4
        if tags.get("bench") == "no": attr |= 8
        return 8, attr
    if tags.get("amenity") == "bench":
        return 9, 0
    return {"bollard": (10, 0), "cycle_barrier": (11, 0),
            "gate": (12, 0)}.get(tags.get("barrier"), (None, 0))


def main():
    os.makedirs(OUT, exist_ok=True)
    manifest = json.load(open(os.path.join(ROOT, "data/city_manifest.json")))
    tile_set = {tuple(map(int, t.split(","))) for t in manifest["tiles"]}

    def near_map(x, z):
        cx, cz = math.floor((x + 250) / 500), math.floor((z + 250) / 500)
        return any((cx + dx, cz + dz) in tile_set
                   for dx in (-1, 0, 1) for dz in (-1, 0, 1))

    supers, seen_lines, seen_nodes = {}, set(), set()
    stats = {"points": {}, "lines": {}, "dropped_outside": 0,
             "directed": 0, "height_tagged": 0}
    for name, rel in AREAS:
        for el in fetch_area(name, rel)["elements"]:
            tags = el.get("tags") or {}
            if el["type"] == "node":
                if el["id"] in seen_nodes:
                    continue
                seen_nodes.add(el["id"])
                code, attr = point_code_attr(tags)
                if code is None:
                    continue
                x, z = to_xz(el["lat"], el["lon"])
                if not near_map(x, z):
                    stats["dropped_outside"] += 1
                    continue
                try:
                    direction = int(round(float(tags["direction"]))) % 360
                    stats["directed"] += 1
                except (KeyError, TypeError, ValueError):
                    direction = -1
                try:
                    height_dm = int(round(float(tags["height"]) * 10))
                    stats["height_tagged"] += 1
                except (KeyError, TypeError, ValueError):
                    height_dm = 0
                sx, sz = super_key(x, z)
                x0, z0 = sx * 2500 - 250, sz * 2500 - 250
                supers.setdefault((sx, sz), {"p": [], "l": []})["p"].append(
                    [code, round((x - x0) * 10), round((z - z0) * 10),
                     height_dm, attr, direction])
                stats["points"][code] = stats["points"].get(code, 0) + 1
            elif el["type"] == "way" and tags.get("barrier") == "retaining_wall":
                lid = f"way/{el['id']}"
                if lid in seen_lines:
                    continue
                pts = [to_xz(p["lat"], p["lon"]) for p in el.get("geometry", [])]
                if len(pts) < 2 or not any(near_map(x, z) for x, z in pts):
                    stats["dropped_outside"] += 1
                    continue
                seen_lines.add(lid)
                xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
                for sz in range(super_key(min(xs), min(zs))[1],
                                super_key(max(xs), max(zs))[1] + 1):
                    for sx in range(super_key(min(xs), min(zs))[0],
                                    super_key(max(xs), max(zs))[0] + 1):
                        x0, z0 = sx * 2500 - 250, sz * 2500 - 250
                        enc = []
                        for x, z in pts:
                            enc += [round((x - x0) * 10), round((z - z0) * 10)]
                        supers.setdefault((sx, sz), {"p": [], "l": []})["l"].append(
                            [4, lid, enc])
                stats["lines"][4] = stats["lines"].get(4, 0) + 1

    meta, total, total_gz = [], 0, 0
    for (sx, sz), sup in sorted(supers.items()):
        if not sup["p"] and not sup["l"]:
            continue
        fname = f"super_{sx:+d}_{sz:+d}.json".replace("+", "p").replace("-", "m")
        blob = json.dumps({"sx": sx, "sz": sz, "x0": sx * 2500 - 250,
                           "z0": sz * 2500 - 250, "p": sup["p"], "l": sup["l"]},
                          separators=(",", ":")).encode()
        with open(os.path.join(OUT, fname), "wb") as fh:
            fh.write(blob)
        total += len(blob); total_gz += len(gzip.compress(blob, 9))
        meta.append({"file": fname, "sx": sx, "sz": sz, "points": len(sup["p"]),
                     "lines": len(sup["l"]), "bytes": len(blob),
                     "sha256": hashlib.sha256(blob).hexdigest()})
    out = {"generated": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
           "spec": "OSM real-position details per 2.5km supertile; codes in tools/fetch_details.py",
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
