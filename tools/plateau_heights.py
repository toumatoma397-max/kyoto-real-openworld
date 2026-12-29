#!/usr/bin/env python3
"""PLATEAU（国土交通省）京都市 建築物モデル LOD1 から建物実測高さを抽出し、
既存supertile内のOSM建物へ plateau_height タグとして付与する。

- 配信: PLATEAU配信サービス データカタログAPI (api.plateauview.mlit.go.jp)
  京都市 2025年度 bldg LOD1 3D Tiles（11区）
- b3dmのBatch TableだけをHTTP Rangeで取得（glTF本体は落とさない）。
  _x/_y（建物中心の経緯度）と bldg:measuredHeight を使う。
- マッチング: PLATEAU中心点がOSM建物ポリゴン内に入るものへ高さを付与。
  複数入る場合は最大高さ。OSM側にheightがある建物は上書きしない。
- 利用条件: Project PLATEAUサイトポリシー（出典表記で自由利用・商用可）
  https://www.mlit.go.jp/plateau/site-policy/
Raw cache: data/raw/city/plateau_points.json
"""
import array, gzip, hashlib, json, math, os, struct, sys, time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
from fetch_city import to_xz, ROOT, RAW, OUT

CATALOG = "https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets"
POINTS_CACHE = os.path.join(RAW, "plateau_points.json")

def get(url, headers=None, timeout=120):
    req = urllib.request.Request(url, headers={
        "User-Agent": "kyoto-real-openworld-rebuild plateau heights (personal)",
        **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def leaf_tiles(tileset_url):
    d = json.loads(get(tileset_url))
    base = tileset_url.rsplit("/", 1)[0] + "/"
    out = []
    def walk(t):
        uri = (t.get("content") or {}).get("uri") or (t.get("content") or {}).get("url")
        if uri and not t.get("children"):
            out.append(base + uri)
        for ch in t.get("children", []):
            walk(ch)
    walk(d["root"])
    return out

def batch_points(url):
    head = get(url, {"Range": "bytes=0-27"})
    if len(head) < 28 or head[:4] != b"b3dm":
        return []
    _m, _v, _bl, ftj, ftb, btj, btb = struct.unpack("<4sIIIIII", head[:28])
    off = 28 + ftj + ftb
    blob = get(url, {"Range": f"bytes={off}-{off + btj + btb - 1}"})
    bt = json.loads(blob[:btj]); binary = blob[btj:btj + btb]
    heights = bt.get("bldg:measuredHeight") or []
    if isinstance(heights, dict):  # バイナリ格納のタイル
        fmt = {"BYTE": "b", "UNSIGNED_BYTE": "B", "SHORT": "h",
               "UNSIGNED_SHORT": "H", "INT": "i", "UNSIGNED_INT": "I",
               "FLOAT": "f", "DOUBLE": "d"}[heights["componentType"]]
        cnt = (btb - heights["byteOffset"]) // struct.calcsize(fmt)
        heights = list(struct.unpack_from(f"<{cnt}{fmt}", binary, heights["byteOffset"]))
    n = len(heights)
    def doubles(key):
        o = bt[key]["byteOffset"]
        a = array.array("d"); a.frombytes(binary[o:o + 8 * n]); return a
    if isinstance(bt.get("_y"), dict) and isinstance(bt.get("_x"), dict):
        n = min(n, (bt["_y"]["byteOffset"] - bt["_x"]["byteOffset"]) // 8)
        heights = heights[:n]
    xs, ys = doubles("_x"), doubles("_y")
    return [[round(xs[i], 7), round(ys[i], 7), heights[i]]
            for i in range(n) if heights[i]]

def fetch_points():
    if os.path.exists(POINTS_CACHE):
        pts = json.load(open(POINTS_CACHE))
        print("plateau points (cache)", len(pts), flush=True)
        return pts
    catalog = json.loads(get(CATALOG, timeout=180))
    tilesets = [d for d in catalog["datasets"]
                if d.get("city_code") == "26100" and d.get("type_en") == "bldg"
                and str(d.get("lod")) == "1" and d.get("format") == "3D Tiles"]
    print("plateau bldg lod1 tilesets", len(tilesets),
          [d["id"] for d in tilesets], flush=True)
    urls = []
    for d in tilesets:
        u = leaf_tiles(d["url"]); urls += u
        print(d["id"], "leaf tiles", len(u), flush=True)
    pts, done = [], 0
    def job(u):
        for attempt in range(3):
            try:
                return batch_points(u)
            except Exception as e:
                if attempt == 2:
                    print("fail", u, e, flush=True); return []
                time.sleep(3 * (attempt + 1))
    with ThreadPoolExecutor(6) as ex:
        for got in ex.map(job, urls):
            pts += got; done += 1
            if done % 50 == 0:
                print("b3dm", done, "/", len(urls), "points", len(pts), flush=True)
    os.makedirs(RAW, exist_ok=True)
    json.dump(pts, open(POINTS_CACHE, "w"))
    print("plateau points", len(pts), flush=True)
    return pts

def in_ring(x, z, ring):
    inside = False
    for i in range(len(ring)):
        xi, zi = ring[i]; xj, zj = ring[i - 1]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            inside = not inside
    return inside

def apply_heights(pts):
    # 50m空間ハッシュ: (x,z,height)
    grid = {}
    for lon, lat, h in pts:
        x, z = to_xz(lat, lon)
        grid.setdefault((math.floor(x / 50), math.floor(z / 50)), []).append((x, z, h))
    man_path = os.path.join(ROOT, "data/city_manifest.json")
    manifest = json.load(open(man_path))
    total_b = total_hit = 0
    for meta in manifest["supers"]:
        path = os.path.join(OUT, meta["file"])
        sup = json.load(open(path))
        changed = False
        for key, tile in sup["tiles"].items():
            cx, cz = map(int, key.split(","))
            ox, oz = cx * 500 - 250, cz * 500 - 250
            for f in tile["f"]:
                if f.get("k") != "b":
                    continue
                total_b += 1
                tags = f.setdefault("t", {})
                if "height" in tags or "plateau_height" in tags or "ph" in tags:
                    continue
                rings = []
                if f.get("r"):
                    rings = [[(ox + p[i] / 10, oz + p[i + 1] / 10)
                              for i in range(0, len(p), 2)]
                             for role, p in f["r"] if role != "inner"]
                elif f.get("p"):
                    p = f["p"]
                    rings = [[(ox + p[i] / 10, oz + p[i + 1] / 10)
                              for i in range(0, len(p), 2)]]
                best = None
                for ring in rings:
                    if len(ring) < 3:
                        continue
                    xs = [q[0] for q in ring]; zs = [q[1] for q in ring]
                    for gx in range(math.floor(min(xs) / 50), math.floor(max(xs) / 50) + 1):
                        for gz in range(math.floor(min(zs) / 50), math.floor(max(zs) / 50) + 1):
                            for x, z, h in grid.get((gx, gz), ()):
                                if in_ring(x, z, ring) and (best is None or h > best):
                                    best = h
                if best:
                    tags["ph"] = str(round(best, 1))  # city.jsでplateau_heightへ展開
                    total_hit += 1; changed = True
        if changed:
            blob = json.dumps(sup, ensure_ascii=False, separators=(",", ":")).encode()
            with open(path, "wb") as fh:
                fh.write(blob)
            meta["bytes"] = len(blob)
            meta["gzip_bytes"] = len(gzip.compress(blob, 9))
            meta["sha256"] = hashlib.sha256(blob).hexdigest()
            print(meta["file"], "updated", len(blob), flush=True)
    src = {"name": "Project PLATEAU 3D都市モデル 京都市 2025年度 建築物LOD1（国土交通省）",
           "license": "Project PLATEAU site policy: free use incl. commercial, credit required",
           "url": "https://www.mlit.go.jp/plateau/site-policy/"}
    if not any("PLATEAU" in s.get("name", "") for s in manifest.get("sources", [])):
        manifest.setdefault("sources", []).append(src)
    manifest["total_bytes"] = sum(s["bytes"] for s in manifest["supers"])
    manifest["total_gzip_bytes"] = sum(s["gzip_bytes"] for s in manifest["supers"])
    json.dump(manifest, open(man_path, "w"), ensure_ascii=False, indent=1)
    print(f"buildings scanned {total_b}, plateau_height applied {total_hit}")

if __name__ == "__main__":
    apply_heights(fetch_points())
