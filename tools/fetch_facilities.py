#!/usr/bin/env python3
"""Facility detail data from OpenStreetMap (ODbL): shops, chains, parking,
stations, schools, childcare, hospitals, banks, post offices, hotels etc.

Only explicitly tagged facilities are kept; name/brand are never inferred
beyond explicit name/brand/operator tags. Brand identification matches
explicit strings only (see BRANDS). Estimated facilities are not generated.

Output: data/facilities/super_<sx>_<sz>.json (2.5km supertiles, same grid as
data/details) + manifest.json with per-category counts.
  p: [cat, dx_dm, dz_dm, name_or_null, brand_code]   (representative point)
  a: [cat, name_or_null, brand_code, [dx,dz,...]dm]  (ground polygon:
     parking / school / kindergarten / university / hospital grounds)
Coordinates dm relative to supertile origin x0=sx*2500-250, z0=sz*2500-250.
Raw Overpass responses cached under data/raw/facilities/ (gitignored).
"""
import hashlib, json, math, os, re, sys, time
import urllib.parse, urllib.request
from collections import Counter

sys.path.insert(0, os.path.dirname(__file__))
from fetch_city import to_xz  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "data/raw/facilities")
OUT = os.path.join(ROOT, "data/facilities")
AREAS = [("kameoka", 357785), ("kyoto", 357794)]

# category codes (runtime src/facility.js mirrors this table)
CATS = [
    "convenience_store", "restaurant_chain", "retail_store", "supermarket",
    "shopping_center", "drugstore", "electronics_store", "parking",
    "station", "elementary_school", "junior_high_school", "high_school",
    "university", "nursery", "kindergarten", "certified_childcare",
    "hospital", "clinic", "bank", "post_office", "public_facility",
    "hotel", "office", "factory", "warehouse", "school_unknown",
]
CAT = {c: i for i, c in enumerate(CATS)}

# brand code -> explicit strings (matched against brand/name/operator)
BRANDS = [
    ("7-eleven", ["セブン-イレブン", "セブンイレブン", "7-Eleven"]),
    ("lawson", ["ローソン", "Lawson"]),
    ("familymart", ["ファミリーマート", "FamilyMart"]),
    ("ministop", ["ミニストップ", "Ministop"]),
    ("daily", ["デイリーヤマザキ", "Daily Yamazaki"]),
    ("aeon", ["イオン", "AEON", "イオンモール", "イオンスタイル"]),
    ("gyomu-super", ["業務スーパー"]),
    ("matsumoto", ["マツモト"]),
    ("life", ["ライフ"]),
    ("izumiya", ["イズミヤ"]),
    ("hankyu-oasis", ["阪急オアシス"]),
    ("fresh-bazaar", ["フレッシュバザール"]),
    ("matsumotokiyoshi", ["マツモトキヨシ"]),
    ("sugi", ["スギ薬局", "スギドラッグ"]),
    ("welcia", ["ウエルシア"]),
    ("kokumin", ["コクミン"]),
    ("daikoku", ["ダイコクドラッグ"]),
    ("kirindo", ["キリン堂"]),
    ("joshin", ["ジョーシン", "Joshin"]),
    ("edion", ["エディオン", "EDION"]),
    ("yamada", ["ヤマダデンキ", "ヤマダ電機"]),
    ("biccamera", ["ビックカメラ"]),
    ("yodobashi", ["ヨドバシカメラ"]),
    ("cainz", ["カインズ", "CAINZ"]),
    ("komeri", ["コメリ"]),
    ("konan", ["コーナン"]),
    ("mcdonalds", ["マクドナルド", "McDonald's"]),
    ("kfc", ["ケンタッキー", "KFC"]),
    ("mos", ["モスバーガー"]),
    ("lotteria", ["ロッテリア"]),
    ("yoshinoya", ["吉野家"]),
    ("sukiya", ["すき家"]),
    ("matsuya", ["松屋"]),
    ("nakau", ["なか卯"]),
    ("starbucks", ["スターバックス", "Starbucks"]),
    ("doutor", ["ドトール"]),
    ("misterdonut", ["ミスタードーナツ"]),
    ("saizeriya", ["サイゼリヤ"]),
    ("gusto", ["ガスト"]),
    ("bamiyan", ["バーミヤン"]),
    ("joyfull", ["ジョイフル"]),
    ("kurasushi", ["くら寿司"]),
    ("sushiro", ["スシロー"]),
    ("hama-sushi", ["はま寿司"]),
    ("tenkaippin", ["天下一品"]),
    ("ohsho", ["餃子の王将"]),
    ("uniqlo", ["ユニクロ", "UNIQLO"]),
    ("gu", ["ジーユー", "GU"]),
    ("shimamura", ["しまむら"]),
    ("nitori", ["ニトリ"]),
    ("daiso", ["ダイソー", "DAISO"]),
    ("seria", ["セリア"]),
    ("tsutaya", ["TSUTAYA", "ツタヤ"]),
    ("geo", ["ゲオ", "GEO"]),
    ("bookoff", ["ブックオフ"]),
    ("hardoff", ["ハードオフ"]),
    ("autobacs", ["オートバックス"]),
    ("yellowhat", ["イエローハット"]),
    ("eneos", ["ENEOS", "エネオス"]),
    ("idemitsu", ["出光"]),
    ("cosmo", ["コスモ石油"]),
]
BRAND_CODE = {b: i + 1 for i, (b, _) in enumerate(BRANDS)}


def brand_of(tags):
    # Longest explicit match wins (e.g. マツモトキヨシ over マツモト).
    cands = [tags.get(k) for k in ("brand", "brand:ja", "name", "operator")]
    for cand in cands:  # brand tag first, then name, then operator
        if not cand:
            continue
        best, best_len = 0, -1
        for bid, names in BRANDS:
            for n in names:
                if (cand == n or cand.startswith(n)) and len(n) > best_len:
                    best, best_len = BRAND_CODE[bid], len(n)
        if best:
            return best
    return 0


def school_cat(tags):
    name = tags.get("name") or ""
    lvl = " ".join(str(tags.get(k) or "") for k in
                   ("isced:level", "school", "education")).lower()
    if "大学" in name or "university" in lvl or "college" in lvl:
        return "university"
    if "高等学校" in name or name.endswith("高校") or "high" in lvl:
        return "high_school"
    if "中学校" in name or "junior" in lvl or "middle" in lvl:
        return "junior_high_school"
    if "小学校" in name or "primary" in lvl or "elementary" in lvl:
        return "elementary_school"
    if "認定こども園" in name or "こども園" in name:
        return "certified_childcare"
    if "幼稚園" in name:
        return "kindergarten"
    if "保育園" in name or "保育所" in name:
        return "nursery"
    return "school_unknown"


def classify(tags):
    amenity, shop = tags.get("amenity"), tags.get("shop")
    if tags.get("railway") == "station" or tags.get("public_transport") == "station":
        return "station"
    if amenity == "parking":
        return "parking"
    if amenity in ("school", "college"):
        return school_cat(tags)
    if amenity == "university":
        return "university"
    if amenity == "kindergarten":
        n = tags.get("name") or ""
        if "認定こども園" in n or "こども園" in n:
            return "certified_childcare"
        if "保育" in n:
            return "nursery"
        return "kindergarten"
    if amenity in ("childcare", "nursery"):
        return "nursery"
    if amenity == "hospital":
        return "hospital"
    if amenity in ("clinic", "doctors", "dentist"):
        return "clinic"
    if amenity == "bank":
        return "bank"
    if amenity == "post_office":
        return "post_office"
    if amenity in ("townhall", "library", "community_centre", "police",
                   "fire_station", "courthouse", "public_building"):
        return "public_facility"
    if amenity in ("restaurant", "fast_food", "cafe", "food_court", "bar",
                   "pub", "ice_cream"):
        return "restaurant_chain"
    if amenity == "fuel":
        return "retail_store"
    if tags.get("tourism") in ("hotel", "guest_house", "hostel", "motel"):
        return "hotel"
    if shop:
        return {"convenience": "convenience_store",
                "supermarket": "supermarket",
                "mall": "shopping_center",
                "department_store": "shopping_center",
                "chemist": "drugstore", "drugstore": "drugstore",
                "electronics": "electronics_store",
                "doityourself": "retail_store"}.get(shop, "retail_store")
    if tags.get("office"):
        return "office"
    b = tags.get("building")
    if b in ("school",):
        return school_cat(tags)
    if b == "university":
        return "university"
    if b == "kindergarten":
        return "kindergarten"
    if b == "hospital":
        return "hospital"
    if b == "train_station":
        return "station"
    if b in ("retail", "commercial"):
        return "retail_store"
    if b == "hotel":
        return "hotel"
    if b == "office":
        return "office"
    if b in ("industrial", "manufacture"):
        return "factory"
    if b == "warehouse":
        return "warehouse"
    if b == "parking":
        return "parking"
    if b in ("civic", "public"):
        return "public_facility"
    return None


POINT_Q = """[out:json][timeout:300];
rel({rel});map_to_area->.a;
(
 nwr["shop"](area.a);
 nwr["amenity"~"^(restaurant|fast_food|cafe|food_court|bar|pub|ice_cream|fuel|parking|school|college|university|kindergarten|childcare|nursery|hospital|clinic|doctors|dentist|bank|post_office|townhall|library|community_centre|police|fire_station|courthouse)$"](area.a);
 nwr["tourism"~"^(hotel|guest_house|hostel|motel)$"](area.a);
 nwr["railway"="station"](area.a);
 nwr["office"](area.a);
 way["building"~"^(school|university|kindergarten|hospital|train_station|retail|commercial|hotel|office|industrial|manufacture|warehouse|parking|civic|public)$"](area.a);
 relation["building"~"^(school|university|kindergarten|hospital|train_station|retail|commercial|hotel|office|industrial|manufacture|warehouse|parking|civic|public)$"](area.a);
);
out center tags;"""

AREA_Q = """[out:json][timeout:300];
rel({rel});map_to_area->.a;
(
 way["amenity"~"^(parking|school|kindergarten|university|hospital|college)$"](area.a);
 relation["amenity"~"^(parking|school|kindergarten|university|hospital|college)$"](area.a);
);
out geom tags;"""


def fetch(name, rel, suffix, query):
    path = os.path.join(RAW, f"{name}_{suffix}.json")
    if os.path.exists(path) and os.path.getsize(path) > 100:
        return json.load(open(path))
    q = query.format(rel=rel)
    req = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": q}).encode(),
        headers={"User-Agent": "kyoto-real-openworld facilities (personal, free data)"})
    with urllib.request.urlopen(req, timeout=320) as r:
        body = r.read()
    os.makedirs(RAW, exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(body)
    print(name, suffix, len(body), "bytes", flush=True)
    time.sleep(2)
    return json.loads(body)


def super_of(x, z):
    return math.floor((x + 250) / 2500), math.floor((z + 250) / 2500)


def main():
    os.makedirs(OUT, exist_ok=True)
    manifest = json.load(open(os.path.join(ROOT, "data/city_manifest.json")))
    tile_set = {tuple(map(int, t.split(","))) for t in manifest["tiles"]}

    def in_map(x, z):
        cx, cz = math.floor((x + 250) / 500), math.floor((z + 250) / 500)
        return any((cx + dx, cz + dz) in tile_set
                   for dx in (-1, 0, 1) for dz in (-1, 0, 1))

    supers = {}
    counts, brand_counts = Counter(), Counter()
    seen = set()

    def bucket(sx, sz):
        return supers.setdefault((sx, sz), {"p": [], "a": []})

    for name, rel in AREAS:
        d = fetch(name, rel, "points", POINT_Q)
        for el in d["elements"]:
            key = (el["type"], el["id"])
            if key in seen:
                continue
            seen.add(key)
            tags = el.get("tags") or {}
            cat = classify(tags)
            if not cat:
                continue
            if el["type"] == "node":
                lat, lon = el.get("lat"), el.get("lon")
            else:
                c = el.get("center") or {}
                lat, lon = c.get("lat"), c.get("lon")
            if lat is None:
                continue
            x, z = to_xz(lat, lon)
            if not in_map(x, z):
                continue
            sx, sz = super_of(x, z)
            x0, z0 = sx * 2500 - 250, sz * 2500 - 250
            brand = brand_of(tags)
            bucket(sx, sz)["p"].append(
                [CAT[cat], round((x - x0) * 10), round((z - z0) * 10),
                 tags.get("name") or None, brand])
            counts[cat] += 1
            if brand:
                brand_counts[BRANDS[brand - 1][0]] += 1
        d = fetch(name, rel, "areas", AREA_Q)
        for el in d["elements"]:
            key = ("area", el["type"], el["id"])
            if key in seen:
                continue
            seen.add(key)
            tags = el.get("tags") or {}
            cat = classify(tags)
            if not cat:
                continue
            rings = []
            if el["type"] == "way" and el.get("geometry"):
                rings = [[to_xz(p["lat"], p["lon"]) for p in el["geometry"]]]
            elif el["type"] == "relation":
                for m in el.get("members", []):
                    if m.get("role") in ("outer", "") and m.get("geometry"):
                        rings.append([to_xz(p["lat"], p["lon"])
                                      for p in m["geometry"]])
            for ring in rings:
                if len(ring) < 4:
                    continue
                cx = sum(p[0] for p in ring) / len(ring)
                cz = sum(p[1] for p in ring) / len(ring)
                if not in_map(cx, cz):
                    continue
                # simplify: drop points closer than 1.5m to previous kept
                simp = [ring[0]]
                for p in ring[1:]:
                    if math.hypot(p[0] - simp[-1][0], p[1] - simp[-1][1]) >= 1.5:
                        simp.append(p)
                if len(simp) < 4 or len(simp) > 400:
                    continue
                sx, sz = super_of(cx, cz)
                x0, z0 = sx * 2500 - 250, sz * 2500 - 250
                enc = []
                for x, z in simp:
                    enc += [round((x - x0) * 10), round((z - z0) * 10)]
                bucket(sx, sz)["a"].append(
                    [CAT[cat], tags.get("name") or None, brand_of(tags), enc])
                counts[cat + "_area"] += 1

    out_supers = []
    for (sx, sz), data in sorted(supers.items()):
        if not data["p"] and not data["a"]:
            continue
        fn = f"super_{'m' if sx < 0 else 'p'}{abs(sx)}_{'m' if sz < 0 else 'p'}{abs(sz)}.json"
        payload = {"sx": sx, "sz": sz, "x0": sx * 2500 - 250,
                   "z0": sz * 2500 - 250, "p": data["p"], "a": data["a"]}
        raw = json.dumps(payload, ensure_ascii=False,
                         separators=(",", ":")).encode()
        with open(os.path.join(OUT, fn), "wb") as fh:
            fh.write(raw)
        out_supers.append({"file": fn, "sx": sx, "sz": sz,
                           "points": len(data["p"]), "areas": len(data["a"]),
                           "bytes": len(raw),
                           "sha256": hashlib.sha256(raw).hexdigest()})
    man = {
        "generated": time.strftime("%Y-%m-%dT%H:%M:%S+0000", time.gmtime()),
        "spec": "OSM explicit-tag facilities per 2.5km supertile; "
                "categories/brands in tools/fetch_facilities.py",
        "sources": [{"name": "OpenStreetMap (Overpass API)",
                     "license": "ODbL 1.0, (c) OpenStreetMap contributors",
                     "url": "https://www.openstreetmap.org/copyright"}],
        "categories": CATS,
        "brands": [b for b, _ in BRANDS],
        "stats": {"counts": dict(counts), "brands": dict(brand_counts)},
        "supers": out_supers,
    }
    with open(os.path.join(OUT, "manifest.json"), "w") as fh:
        json.dump(man, fh, ensure_ascii=False, indent=1)
    print(json.dumps(man["stats"], ensure_ascii=False, indent=1))
    print("supers", len(out_supers),
          "bytes", sum(s["bytes"] for s in out_supers))


if __name__ == "__main__":
    main()
