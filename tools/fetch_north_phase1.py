#!/usr/bin/env python3
"""北部拡張Phase1 付随データ統合。

施設・道路脇・詳細・土地利用は、南丹市/京丹波町をAREASへ足して
一時出力へ生成し、既存supertileへ和集合マージする（既存要素は消さない。
道路脇のPLATEAU統合分も保持）。各ツールの in_map/near_map が
city_manifest のタイル範囲で絞るため、Phase1範囲外は入らない。
トンネル・踏切は各ツール自体が北部対応済みなので直接実行する。
土地利用はセル単位で既存優先マージ。遠景(horizon)は再生成。
"""
import gzip, hashlib, importlib, json, os, shutil, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
NORTH = [("nantan", 357246), ("kyotanba", 357247)]
TMP = "/tmp/north1_ancillary"


def canon(v):
    return json.dumps(v, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def merge_list_dataset(name, module_name, list_keys):
    mod = importlib.import_module(module_name)
    out_real = mod.OUT
    tmp = os.path.join(TMP, name)
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    mod.AREAS = list(mod.AREAS) + NORTH
    mod.OUT = tmp
    mod.main()
    mod.OUT = out_real
    tmp_man = json.load(open(os.path.join(tmp, "manifest.json")))
    real_man = json.load(open(os.path.join(out_real, "manifest.json")))
    added = {}
    for fn in sorted(os.listdir(tmp)):
        if not fn.startswith("super_"):
            continue
        new = json.load(open(os.path.join(tmp, fn)))
        path = os.path.join(out_real, fn)
        if not os.path.exists(path):
            shutil.copyfile(os.path.join(tmp, fn), path)
            added[fn] = {k: len(new.get(k, [])) for k in list_keys}
            continue
        old = json.load(open(path))
        changed = {}
        for k in list_keys:
            seen = {canon(v) for v in old.get(k, [])}
            extra = [v for v in new.get(k, []) if canon(v) not in seen]
            if extra:
                old[k] = old.get(k, []) + extra
                changed[k] = len(extra)
        if changed:
            blob = json.dumps(old, ensure_ascii=False,
                              separators=(",", ":")).encode()
            with open(path, "wb") as fh:
                fh.write(blob)
            added[fn] = changed
    # manifest再構築（supersは実ファイルから、statsは一時生成分を採用し
    # 道路脇はPLATEAU分を含む実ファイルから点/線を数え直す）
    supers = []
    for fn in sorted(os.listdir(out_real)):
        if not fn.startswith("super_"):
            continue
        d = json.load(open(os.path.join(out_real, fn)))
        raw = open(os.path.join(out_real, fn), "rb").read()
        entry = {"file": fn, "sx": d["sx"], "sz": d["sz"], "bytes": len(raw),
                 "sha256": hashlib.sha256(raw).hexdigest()}
        if "p" in d:
            entry["points"] = len(d["p"])
        if "l" in d:
            entry["lines"] = len(d["l"])
        if "a" in d:
            entry["areas"] = len(d["a"])
        supers.append(entry)
    supers.sort(key=lambda s: (s["sx"], s["sz"]))
    man = dict(real_man)
    man["generated"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    man["supers"] = supers
    if "stats" in tmp_man:
        man["stats"] = tmp_man["stats"]
    if name == "roadside":
        pts, lines = {}, {}
        for fn in os.listdir(out_real):
            if not fn.startswith("super_"):
                continue
            d = json.load(open(os.path.join(out_real, fn)))
            for row in d.get("p", []):
                pts[str(row[0])] = pts.get(str(row[0]), 0) + 1
            for row in d.get("l", []):
                lines[str(row[0])] = lines.get(str(row[0]), 0) + 1
        man["stats"]["points"] = pts
        man["stats"]["lines"] = lines
    if "total_bytes" in man or name in ("roadside", "details"):
        man["total_bytes"] = sum(s["bytes"] for s in supers)
        man["total_gzip_bytes"] = sum(
            len(gzip.compress(open(os.path.join(out_real, s["file"]), "rb").read(), 9))
            for s in supers)
    with open(os.path.join(out_real, "manifest.json"), "w") as fh:
        json.dump(man, fh, ensure_ascii=False, indent=1)
    print(name, "supers", len(supers), "changed/new", added, flush=True)
    return added


def decode_rows(rows, n=250):
    grid = bytearray(n * n)
    for j, runs in enumerate(rows):
        i = 0
        for k in range(0, len(runs), 2):
            code, cnt = runs[k], runs[k + 1]
            for _ in range(cnt):
                if i < n:
                    grid[j * n + i] = code
                i += 1
    return grid


def encode_rows(grid, n=250):
    rows = []
    for j in range(n):
        row = grid[j * n:(j + 1) * n]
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
    return rows


def merge_landuse():
    mod = importlib.import_module("fetch_landscape")
    out_real = mod.OUT
    tmp = os.path.join(TMP, "landuse")
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    mod.AREAS = list(mod.AREAS) + NORTH
    mod.OUT = tmp
    manifest = json.load(open(os.path.join(ROOT, "data/city_manifest.json")))
    tile_set = {tuple(map(int, t.split(","))) for t in manifest["tiles"]}
    mod.build_landuse(tile_set)   # 一時出力へ
    mod.OUT = out_real
    mod.build_horizon(tile_set)   # data/horizon.json 再生成（北側へ拡張）
    added = {}
    for fn in sorted(os.listdir(tmp)):
        if not fn.startswith("super_"):
            continue
        new = json.load(open(os.path.join(tmp, fn)))
        path = os.path.join(out_real, fn)
        if not os.path.exists(path):
            if any(decode_rows(new["rows"])):
                shutil.copyfile(os.path.join(tmp, fn), path)
                added[fn] = "new"
            continue
        old = json.load(open(path))
        g_old, g_new = decode_rows(old["rows"]), decode_rows(new["rows"])
        filled = 0
        for i in range(len(g_old)):
            if g_old[i] == 0 and g_new[i] != 0:
                g_old[i] = g_new[i]
                filled += 1
        if filled:
            old["rows"] = encode_rows(g_old)
            blob = json.dumps(old, separators=(",", ":")).encode()
            with open(path, "wb") as fh:
                fh.write(blob)
            added[fn] = filled
    supers = []
    for fn in sorted(os.listdir(out_real)):
        if not fn.startswith("super_"):
            continue
        d = json.load(open(os.path.join(out_real, fn)))
        raw = open(os.path.join(out_real, fn), "rb").read()
        supers.append({"file": fn, "sx": d["sx"], "sz": d["sz"],
                       "cells": sum(1 for v in decode_rows(d["rows"]) if v),
                       "bytes": len(raw),
                       "sha256": hashlib.sha256(raw).hexdigest()})
    supers.sort(key=lambda s: (s["sx"], s["sz"]))
    man = json.load(open(os.path.join(out_real, "manifest.json")))
    man["generated"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    man["supers"] = supers
    with open(os.path.join(out_real, "manifest.json"), "w") as fh:
        json.dump(man, fh, separators=(",", ":"))
    print("landuse supers", len(supers), "changed/new", added, flush=True)


if __name__ == "__main__":
    which = sys.argv[1:] or ["facilities", "roadside", "details",
                              "landuse", "tunnels", "crossings"]
    if "facilities" in which:
        merge_list_dataset("facilities", "fetch_facilities", ["p", "a"])
    if "roadside" in which:
        merge_list_dataset("roadside", "fetch_roadside", ["p", "l"])
    if "details" in which:
        merge_list_dataset("details", "fetch_details", ["p", "l"])
    if "landuse" in which:
        merge_landuse()
    if "tunnels" in which:
        importlib.import_module("fetch_tunnels").main()
    if "crossings" in which:
        importlib.import_module("fetch_crossings").main()
