#!/usr/bin/env python3
"""
Sightline - prepare web data.

Copies the compact aggregate JSON files into web/public/data/ and splits the
12.7 MB utility_heatmaps.json into one chunk per map (web/public/data/heatmaps/<map>.json)
plus a small shared heatmaps/index.json, so the browser only downloads the active map.

Raw GRID .zst/.jsonl files are never read or copied by this script.

Usage: python pipeline/prepare_web_data.py
"""
from __future__ import annotations

import gzip
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "aggregates"
DST = ROOT / "web" / "public" / "data"
COPY = ["meta.json", "teams.json", "operator_profiles.json", "scouting_insights.json"]


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


def gz(path: Path) -> int:
    return len(gzip.compress(path.read_bytes(), compresslevel=9))


def main() -> None:
    DST.mkdir(parents=True, exist_ok=True)
    for name in COPY:
        shutil.copyfile(SRC / name, DST / name)

    heat = json.loads((SRC / "utility_heatmaps.json").read_text(encoding="utf-8"))
    cols = heat["columns"]
    mi = cols.index("map")
    by_map: dict[str, list] = {}
    for row in heat["groups"]:
        by_map.setdefault(row[mi], []).append(row)

    hdir = DST / "heatmaps"
    if hdir.exists():
        shutil.rmtree(hdir)
    hdir.mkdir(parents=True)

    maps = []
    for mp in sorted(by_map, key=lambda m: -len(by_map[m])):
        path = hdir / f"{mp}.json"
        write_json(path, {"map": mp, "columns": cols, "groups": by_map[mp]})
        maps.append({
            "map": mp,
            "file": f"/data/heatmaps/{mp}.json",
            "groups": len(by_map[mp]),
            "casts": sum(r[cols.index("casts")] for r in by_map[mp]),
            "bytes": path.stat().st_size,
            "gzip_bytes": gz(path),
        })

    index = {k: heat[k] for k in heat if k != "groups"}
    index["maps"] = maps
    index["total_groups"] = len(heat["groups"])
    write_json(hdir / "index.json", index)

    print(f"{'file':40s} {'bytes':>10s} {'gzip':>9s}")
    for p in sorted(DST.rglob("*.json")):
        print(f"{str(p.relative_to(DST)):40s} {p.stat().st_size:>10d} {gz(p):>9d}")
    total = sum(m["groups"] for m in maps)
    assert total == len(heat["groups"]), (total, len(heat["groups"]))
    print(f"ok: {total} heatmap groups across {len(maps)} map chunks")


if __name__ == "__main__":
    main()
