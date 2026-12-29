#!/usr/bin/env python3
"""PLATEAU（国土交通省）京都市 都市設備モデル LOD3 (frn) から実位置の
電柱・交通信号機・照明施設・標識を抽出し、data/roadside の supertile へ
マージする。

調査結果 (2026-12-29):
- 京都市 frn は LOD1=アーケード66件のみ、LOD3=985件だが整備範囲は
  先斗町周辺の3次メッシュ 52354601 (+52354602 の21件) 約1km四方だけ。
  内訳: 照明施設184・電柱14・交通信号機1・標識34・柵/壁275 ほか。
  京都市全域・亀岡市（PLATEAU未整備）の電柱/信号は含まれない。
- そのため実位置の主ソースは OSM（信号2,087・街灯1,377・電柱479・鉄塔930）
  のままで、本スクリプトは PLATEAU 分を重複回避して追加するだけ。

位置の取り方: b3dm の Batch Table には座標が無いため、glTF 頂点を
_BATCHID ごとに集計し、CESIUM_RTC 中心（ECEF→緯度経度）+ 頂点重心
オフセットで緯度経度化する。軸は glTF y-up 規約（x=東, y=上, z=南。
Cesium の ENU 変換で北=-z）。
高さは頂点 y の範囲。利用条件: Project PLATEAU サイトポリシー（出典表記）。
"""
import base64, gzip, hashlib, json, math, os, struct, subprocess, sys, tempfile, urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(__file__))
from fetch_city import to_xz, ROOT  # noqa: E402
from fetch_roadside import super_key  # noqa: E402

CATALOG = "https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets"
OUT = os.path.join(ROOT, "data/roadside")
# frn:function_code -> roadside point code (0 pole, 2 lamp, 4 signal, 5 sign)
FUNC_CODE = {"4840": 0, "4800": 0, "4900": 4, "4200": 2,
             "3110": 5, "3130": 5, "3150": 5, "4300": 5}
COMP = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2),
        5125: ("I", 4), 5126: ("f", 4)}


def get(url, timeout=120):
    req = urllib.request.Request(url, headers={
        "User-Agent": "kyoto-real-openworld-rebuild plateau frn (personal)"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def leaves(tileset_url):
    d = json.loads(get(tileset_url))
    base = tileset_url.rsplit("/", 1)[0] + "/"
    out = []

    def walk(t):
        c = t.get("content") or {}
        uri = c.get("uri") or c.get("url")
        if uri and not t.get("children"):
            out.append((base + uri, (c.get("boundingVolume") or {}).get("region")))
        for ch in t.get("children", []):
            walk(ch)
    walk(d["root"])
    return out


def accessor_values(gj, binb, idx):
    a = gj["accessors"][idx]
    bv = gj["bufferViews"][a["bufferView"]]
    fmt, size = COMP[a["componentType"]]
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    stride = bv.get("byteStride") or size * ncomp
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    vals = []
    for i in range(a["count"]):
        vals.append(struct.unpack_from("<" + fmt * ncomp, binb, off + i * stride))
    return vals


def feature_centroids(blob):
    """b3dm -> (batch attributes, {batchid: (cx, cy, cz, height)})"""
    _, _, _bl, ftj, ftb, btj, btb = struct.unpack("<4sIIIIII", blob[:28])
    bt = json.loads(blob[28 + ftj + ftb:28 + ftj + ftb + btj])
    glb = blob[28 + ftj + ftb + btj + btb:]
    ln, = struct.unpack("<I", glb[12:16])
    gj = json.loads(glb[20:20 + ln])
    binb = b""
    pos = 20 + ln
    if pos + 8 <= len(glb):
        blen, = struct.unpack("<I", glb[pos:pos + 4])
        binb = glb[pos + 8:pos + 8 + blen]
    agg = {}
    draco_jobs = []
    for mesh in gj.get("meshes", []):
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            if "POSITION" not in attrs or "_BATCHID" not in attrs:
                continue
            ext = (prim.get("extensions") or {}).get("KHR_draco_mesh_compression")
            if ext:  # Draco圧縮: 後でnode+d draco3dで復号する
                bv = gj["bufferViews"][ext["bufferView"]]
                off = bv.get("byteOffset", 0)
                draco_jobs.append({
                    "data": base64.b64encode(binb[off:off + bv["byteLength"]]).decode(),
                    "pos_id": ext["attributes"]["POSITION"],
                    "bid_id": ext["attributes"]["_BATCHID"]})
                continue
            positions = accessor_values(gj, binb, attrs["POSITION"])
            batchids = accessor_values(gj, binb, attrs["_BATCHID"])
            for (x, y, z), (bid,) in zip(positions, batchids):
                a = agg.setdefault(int(bid), [0.0, 0.0, 0.0, 0, y, y])
                a[0] += x; a[1] += y; a[2] += z; a[3] += 1
                a[4] = min(a[4], y); a[5] = max(a[5], y)
    cents = {bid: (a[0] / a[3], a[1] / a[3], a[2] / a[3], a[5] - a[4])
             for bid, a in agg.items() if a[3]}
    rtc = ((gj.get("extensions") or {}).get("CESIUM_RTC") or {}).get("center")
    return bt.get("attributes", []), cents, draco_jobs, rtc


def ecef_to_latlon(c):
    a, f = 6378137.0, 1 / 298.257223563
    e2 = f * (2 - f)
    lon = math.atan2(c[1], c[0])
    p = math.hypot(c[0], c[1])
    lat = math.atan2(c[2], p * (1 - e2))
    for _ in range(6):
        n = a / math.sqrt(1 - e2 * math.sin(lat) ** 2)
        h = p / math.cos(lat) - n
        lat = math.atan2(c[2], p * (1 - e2 * n / (n + h)))
    return math.degrees(lat), math.degrees(lon)


NODE_DECODE = r"""
const draco3d = require(process.env.DRACO3D_PATH || 'draco3d');
const fs = require('fs');
const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
draco3d.createDecoderModule({}).then((m) => {
  const out = jobs.map((job) => {
    const data = Buffer.from(job.data, 'base64');
    const buf = new m.DecoderBuffer();
    buf.Init(new Int8Array(data), data.length);
    const geom = new m.Mesh();
    const dec = new m.Decoder();
    const status = dec.DecodeBufferToMesh(buf, geom);
    if (!status.ok()) return null;
    const read = (uid, comps) => {
      const attr = dec.GetAttributeByUniqueId(geom, uid);
      const arr = new m.DracoFloat32Array();
      dec.GetAttributeFloatForAllPoints(geom, attr, arr);
      const vals = [];
      for (let i = 0; i < arr.size(); i++) vals.push(arr.GetValue(i));
      m.destroy(arr);
      return vals;
    };
    const pos = read(job.pos_id, 3), bid = read(job.bid_id, 1);
    const agg = {};
    for (let i = 0; i < bid.length; i++) {
      const id = Math.round(bid[i]);
      const a = agg[id] || (agg[id] = [0, 0, 0, 0, 1e9, -1e9]);
      a[0] += pos[i * 3]; a[1] += pos[i * 3 + 1]; a[2] += pos[i * 3 + 2]; a[3]++;
      a[4] = Math.min(a[4], pos[i * 3 + 1]); a[5] = Math.max(a[5], pos[i * 3 + 1]);
    }
    return agg;
  });
  fs.writeFileSync(process.argv[3], JSON.stringify(out));
});
"""


def decode_draco(jobs):
    """Draco圧縮プリミティブ群を node + draco3d で復号し重心を返す。
    draco3d は DRACO3D_PATH（モジュールパス）か通常のnode解決で探す。"""
    if not jobs:
        return []
    with tempfile.TemporaryDirectory() as td:
        inp, outp, script = (os.path.join(td, n) for n in ("in.json", "out.json", "d.js"))
        json.dump(jobs, open(inp, "w"))
        open(script, "w").write(NODE_DECODE)
        env = dict(os.environ)
        env.setdefault("DRACO3D_PATH", "/tmp/draco-test/node_modules/draco3d")
        r = subprocess.run(["node", script, inp, outp], env=env,
                           capture_output=True, text=True, timeout=300)
        if r.returncode:
            raise RuntimeError(f"draco decode failed: {r.stderr[-2000:]}")
        return json.load(open(outp))


def fetch_features():
    catalog = json.loads(get(CATALOG, timeout=180))
    ds = [d for d in catalog["datasets"] if d.get("city_code") == "26100"
          and d.get("type_en") == "frn" and str(d.get("lod")) == "3"
          and d.get("format") == "3D Tiles"]
    assert len(ds) == 1, ds
    tiles = leaves(ds[0]["url"])
    print("frn lod3 leaf tiles", len(tiles), flush=True)

    def job(item):
        url, region = item
        if not region:
            return [], []
        attrs, cents, draco, rtc = feature_centroids(get(url))
        if draco:
            return (attrs, cents, region, rtc), draco
        if rtc:
            lat_c, lon_c = ecef_to_latlon(rtc)
        else:
            lon_c = math.degrees((region[0] + region[2]) / 2)
            lat_c = math.degrees((region[1] + region[3]) / 2)
        return (attrs, cents, region, rtc), []

    feats, pending, draco_all = [], [], []
    with ThreadPoolExecutor(8) as ex:
        results = list(ex.map(job, tiles))
    for (attrs, cents, region, rtc), draco in results:
        if draco:
            pending.append((attrs, cents, region, rtc, (len(draco_all), len(draco))))
            draco_all += draco
        else:
            pending.append((attrs, cents, region, rtc, None))
    decoded = decode_draco(draco_all)
    print("draco primitives decoded", len(decoded), flush=True)
    for attrs, cents, region, rtc, draco_at in pending:
        if draco_at is not None:
            start, count = draco_at
            for agg in decoded[start:start + count]:
                if not agg:
                    continue
                for bid, a in agg.items():
                    cents[int(bid)] = (a[0] / a[3], a[1] / a[3], a[2] / a[3], a[5] - a[4])
        if rtc:
            lat_c, lon_c = ecef_to_latlon(rtc)
        else:
            lon_c = math.degrees((region[0] + region[2]) / 2)
            lat_c = math.degrees((region[1] + region[3]) / 2)
        for i, a in enumerate(attrs):
            code = FUNC_CODE.get(str(a.get("frn:function_code")))
            if code is None or i not in cents:
                continue
            cx, _cy, cz, h = cents[i]
            feats.append({"code": code, "func": a.get("frn:function"),
                          "lat_c": lat_c, "lon_c": lon_c, "dx": cx, "dz": cz,
                          "h": round(h, 2)})
    print("frn usable features", len(feats), flush=True)
    return feats


def load_supers():
    man = json.load(open(os.path.join(OUT, "manifest.json")))
    supers = {}
    for s in man["supers"]:
        d = json.load(open(os.path.join(OUT, s["file"])))
        supers[(s["sx"], s["sz"])] = d
    return man, supers


def main():
    man, supers = load_supers()
    if man.get("plateau_frn"):
        print("already merged", man["plateau_frn"]); return
    feats = fetch_features()

    # 既存OSM点（同コード近傍の重複回避＋z符号の検証用）
    existing = []  # (code, x, z)
    for (sx, sz), d in supers.items():
        for code, dx, dz, *_ in d["p"]:
            existing.append((code, d["x0"] + dx / 10, d["z0"] + dz / 10))

    def to_point(f, zsign=1):
        # glTF z=南 なので北方向オフセットは -dz
        lat = f["lat_c"] - f["dz"] / 110540.0
        lon = f["lon_c"] + f["dx"] / (111320.0 * math.cos(math.radians(f["lat_c"])))
        return to_xz(lat, lon)

    # z符号: PLATEAU照明が既存OSM街灯と5m以内で一致する数が多い方を採用
    lamps = [(x, z) for c, x, z in existing if c == 2]
    scores = {}
    for zsign in (1, -1):
        n = 0
        for f in feats:
            if f["code"] != 2:
                continue
            x, z = to_point(f, zsign)
            if any(math.hypot(x - lx, z - lz) < 5 for lx, lz in lamps):
                n += 1
        scores[zsign] = n
    print("lamp matches <5m by z sign (参考)", scores, flush=True)
    zsign = 1  # glTF規約 z=南 を採用

    added = {}
    skipped_dup = 0
    for f in feats:
        x, z = to_point(f, zsign)
        if any(c == f["code"] and math.hypot(x - ex, z - ez) < 4
               for c, ex, ez in existing):
            skipped_dup += 1
            continue
        sx, sz = super_key(x, z)
        x0, z0 = sx * 2500 - 250, sz * 2500 - 250
        sup = supers.setdefault((sx, sz),
                                {"sx": sx, "sz": sz, "x0": x0, "z0": z0, "p": [], "l": []})
        sup["p"].append([f["code"], round((x - x0) * 10), round((z - z0) * 10),
                         int(round(f["h"] * 10)), 0])
        existing.append((f["code"], x, z))
        added[f["func"]] = added.get(f["func"], 0) + 1
    print("added", added, "skipped dup vs OSM", skipped_dup, flush=True)

    meta, total, total_gz = [], 0, 0
    point_stats = {}
    for (sx, sz), sup in sorted(supers.items()):
        if not sup["p"] and not sup["l"]:
            continue
        name = f"super_{sx:+d}_{sz:+d}.json".replace("+", "p").replace("-", "m")
        blob = json.dumps(sup, separators=(",", ":")).encode()
        with open(os.path.join(OUT, name), "wb") as fh:
            fh.write(blob)
        total += len(blob); total_gz += len(gzip.compress(blob, 9))
        for p in sup["p"]:
            point_stats[str(p[0])] = point_stats.get(str(p[0]), 0) + 1
        meta.append({"file": name, "sx": sx, "sz": sz, "points": len(sup["p"]),
                     "lines": len(sup["l"]), "bytes": len(blob),
                     "sha256": hashlib.sha256(blob).hexdigest()})
    man["supers"] = meta
    man["total_bytes"] = total
    man["total_gzip_bytes"] = total_gz
    man["stats"]["points"] = point_stats
    man["plateau_frn"] = {
        "dataset": "26100_frn_lod3 (京都市 都市設備 LOD3, 先斗町周辺のみ)",
        "added": added, "skipped_dup_vs_osm": skipped_dup,
        "z_sign_lamp_matches": {str(k): v for k, v in scores.items()},
    }
    man["sources"].append({
        "name": "Project PLATEAU 京都市 都市設備モデル LOD3 (frn)",
        "license": "PLATEAU Site Policy (出典表記)",
        "url": "https://www.mlit.go.jp/plateau/site-policy/"})
    with open(os.path.join(OUT, "manifest.json"), "w") as fh:
        json.dump(man, fh, ensure_ascii=False, indent=1)
    print("supers", len(meta), "bytes", total, "gzip", total_gz)
    print("point stats", point_stats)


if __name__ == "__main__":
    main()
