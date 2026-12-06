"""Build the twin's compact layers from committed, receipted data (T1). No synthetic data.

    python3 twin/scripts/build_layers.py

Inputs (all receipted, see data/derived/*manifest*.json and data/ledger/):
  data/derived/tiles.json        445 source + 180 destination tiles, in_zone per hazard (read_sites)
  data/derived/buildings.geojson 117,235 Overture footprints (export_features 7524f3d5d05c0fcc)
  data/derived/heights.json      GHSL 100 m cell-mean height per footprint (b16d0be7390a5ecb)
  data/derived/flood.geojson     363 water surfaces, surface_m on EGM2008
  data/boundary/valparaiso_mainland_osm.geojson

Outputs (twin/public/layers/):
  buildings.json  {"origin": [lon, lat], "scale": 1e5, "min_height_m": 3, "h": [...], "rings": [[dx, dy, ...]]}
                  coordinates as integer offsets from origin (1e-5 deg ≈ 1 m); outer ring only.
  tiles.json      tile polygons + residents + in_zone (people and hazard shares; source tiles only for people)
  people.json     one dot per DOT_RESIDENTS residents of each source tile, placed on a seeded jitter
                  inside the tile (visual only; counts come from the tile receipt)
  flood.json      flood polygons with surface_m and hazard
  meta.json       receipts and captions for every layer
"""
from __future__ import annotations

import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "twin" / "public" / "layers"
DOT_RESIDENTS = 50
MIN_HEIGHT_M = 3.0
SCALE = 1e5


def load(p: str):
    return json.loads((ROOT / p).read_text(encoding="utf-8"))


def outer_ring(geom: dict) -> list:
    if geom["type"] == "Polygon":
        return geom["coordinates"][0]
    if geom["type"] == "MultiPolygon":
        return max((poly[0] for poly in geom["coordinates"]), key=len)
    return []


def point_in_ring(x: float, y: float, ring: list) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def build_buildings(meta: dict) -> None:
    b = load("data/derived/buildings.geojson")
    hdoc = load("data/derived/heights.json")
    heights = hdoc["heights_m"]
    feats = b["features"]
    lons = [c[0] for f in feats for c in outer_ring(f["geometry"])]
    lats = [c[1] for f in feats for c in outer_ring(f["geometry"])]
    origin = [round(min(lons), 5), round(min(lats), 5)]
    hs, rings = [], []
    for i, f in enumerate(feats):
        ring = outer_ring(f["geometry"])
        if len(ring) < 4:
            continue
        fid = f["properties"].get("id")
        h = heights.get(fid) if isinstance(heights, dict) else heights[i]
        hs.append(round(max(MIN_HEIGHT_M, float(h or 0)), 1))
        flat = []
        for lon, lat in ring[:-1]:
            flat += [round((lon - origin[0]) * SCALE), round((lat - origin[1]) * SCALE)]
        rings.append(flat)
    (OUT / "buildings.json").write_text(json.dumps(
        {"origin": origin, "scale": SCALE, "min_height_m": MIN_HEIGHT_M, "h": hs, "rings": rings},
        separators=(",", ":")), encoding="utf-8")
    meta["buildings"] = {
        "count": len(rings),
        "receipts": ["7524f3d5d05c0fcc", hdoc["receipt"]["call_id"]],
        "caption": f"Overture footprints; height = GHSL 100 m cell mean at the footprint (measured, not per building); "
                   f"{MIN_HEIGHT_M:g} m minimum shown for cells reading 0",
    }


def build_tiles_and_people(meta: dict) -> None:
    t = load("data/derived/tiles.json")
    rng = random.Random(0)
    tiles_out, people = [], []
    total = 0
    for tile in t["tiles"]:
        ring = outer_ring(tile["geometry"])
        if not ring:
            continue
        entry = {
            "id": tile["id"], "kind": tile["kind"], "ring": [[round(x, 6), round(y, 6)] for x, y in ring],
            "residents": round(tile.get("residents", 0)),
            "in_zone": {h: {"residents": round(z.get("residents", 0) or 0), "share": round(z.get("zone_share", 0) or 0, 3)}
                        for h, z in tile.get("in_zone", {}).items()},
            "neighbourhood": (tile.get("neighbourhood") or {}).get("name") if isinstance(tile.get("neighbourhood"), dict)
            else tile.get("neighbourhood"),
            "call_id": tile.get("call_id"),
        }
        tiles_out.append(entry)
        if tile["kind"] != "source":
            continue  # destination residents are already inside source tiles: never draw them twice
        n = round(tile.get("residents", 0) / DOT_RESIDENTS)
        total += round(tile.get("residents", 0))
        xs, ys = [c[0] for c in ring], [c[1] for c in ring]
        placed, tries = 0, 0
        while placed < n and tries < n * 50:
            tries += 1
            x, y = rng.uniform(min(xs), max(xs)), rng.uniform(min(ys), max(ys))
            if point_in_ring(x, y, ring):
                people.append([round(x, 5), round(y, 5), tile["id"]])
                placed += 1
    (OUT / "tiles.json").write_text(json.dumps({"tiles": tiles_out}, separators=(",", ":")), encoding="utf-8")
    (OUT / "people.json").write_text(json.dumps({"dot_residents": DOT_RESIDENTS, "dots": people},
                                                separators=(",", ":")), encoding="utf-8")
    meta["tiles"] = {"count": len(tiles_out), "receipt": "per-tile read_sites call_id", "boundary_ref": t.get("boundary_ref")}
    meta["people"] = {"dots": len(people), "residents": total, "dot_residents": DOT_RESIDENTS,
                      "caption": f"1 dot ≈ {DOT_RESIDENTS} residents of its tile (PangeAI 2025 population, tile receipt); "
                                 "dot position inside the tile is visual only"}


def build_flood(meta: dict) -> None:
    f = load("data/derived/flood.geojson")
    out = [{"ring": [[round(x, 6), round(y, 6)] for x, y in outer_ring(x["geometry"])],
            "hazard": x["properties"].get("hazard"), "surface_m": x["properties"].get("surface_m")}
           for x in f["features"]]
    (OUT / "flood.json").write_text(json.dumps({"datum": f.get("datum"), "polygons": out}, separators=(",", ":")),
                                    encoding="utf-8")
    meta["flood"] = {"count": len(out), "receipts": f.get("receipts"),
                     "caption": "Worst-case water surface: river 1-in-500 depth; coast 1-in-1000 storm tide on 2100 sea level "
                                "(upper bound, no defences)"}


def build_runs(meta: dict) -> None:
    """Pack every recorded run (runs/<run>/p<k>_<mayor>_{plan,scoreboard,strategy}.json) into one file.
    Smoke tests are excluded: only mayor runs are shown."""
    runs: dict = {}
    for d in sorted((ROOT / "runs").glob("*")):
        if not d.is_dir() or d.name == "smoke":
            continue
        for sb_path in sorted(d.glob("p*_*_scoreboard.json")):
            stem = sb_path.name[: -len("_scoreboard.json")]
            phase_s, mayor = stem.split("_", 1)
            phase = int(phase_s[1:])
            sb = json.loads(sb_path.read_text())
            plan_p, strat_p = d / f"{stem}_plan.json", d / f"{stem}_strategy.json"
            plan = json.loads(plan_p.read_text()) if plan_p.exists() else {}
            strat = json.loads(strat_p.read_text()) if strat_p.exists() else {}
            runs.setdefault(d.name, {}).setdefault(str(phase), {})[mayor] = {
                "scoreboard": sb,
                "vacated": plan.get("vacated", []),
                "flows": [[f["from"], f["to"], f["people"]] for f in plan.get("flows", [])],
                "assets": [[a["type"], a["tile"]] for a in plan.get("assets", [])],
                "land_use": [[x["tile"], x["to"]] for x in plan.get("land_use", [])],
                "ideas": strat.get("ideas", []),
                "reasons": strat.get("reasons", {}),
                "weights": strat.get("weights", {}),
                "caps": {k: strat.get(k) for k in ("relocation_cap", "distance_cap_km", "density_cap", "land_cap_ha")},
            }
        for eth in sorted(d.glob("p*_hybrid_ethics.json")):
            k = eth.name.split("_")[0][1:]
            runs.setdefault(d.name, {}).setdefault("ethics", {})[k] = json.loads(eth.read_text())
        fr = d / "frontier.json"
        if fr.exists():
            runs.setdefault(d.name, {})["frontier"] = json.loads(fr.read_text())
        for extra in ("bulletin_p*.md",):
            for b in sorted(d.glob(extra)):
                runs.setdefault(d.name, {}).setdefault("bulletins", {})[b.stem.split("_p")[-1]] = b.read_text()
    (OUT / "runs.json").write_text(json.dumps(runs, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    meta["runs"] = {k: sorted(x for x in v if x not in ("bulletins", "ethics", "frontier")) for k, v in runs.items()}



def build_finds(meta: dict) -> None:
    """Bonus model (+10): what the model sees in hazard zones, from bonus/finds*.geojson (copied as-is)."""
    import shutil
    src, top = ROOT / "bonus" / "finds.geojson", ROOT / "bonus" / "finds_top10.geojson"
    if not src.exists():
        return
    feats = []
    for f in json.loads(src.read_text())["features"]:
        pr = f["properties"]
        feats.append({"ring": [[round(x, 6), round(y, 6)] for x, y in outer_ring(f["geometry"])],
                      "class": pr.get("class"), "confidence": pr.get("confidence"), "hazard": pr.get("hazard"),
                      "zone_share": pr.get("zone_share"), "area_m2": pr.get("area_m2")})
    picks = []
    if top.exists():
        for i, f in enumerate(json.loads(top.read_text())["features"]):
            pr = f["properties"]
            chip = pr.get("chip")
            if chip and (ROOT / chip).exists():
                (OUT / "chips").mkdir(exist_ok=True)
                shutil.copy(ROOT / chip, OUT / "chips" / Path(chip).name)
            picks.append({"ring": [[round(x, 6), round(y, 6)] for x, y in outer_ring(f["geometry"])],
                          "n": i + 1, "class": pr.get("class"), "confidence": pr.get("confidence"),
                          "hazard": pr.get("hazard"), "zone_share": pr.get("zone_share"),
                          "chip": f"chips/{Path(chip).name}" if chip else None, "receipts": pr.get("receipts", [])})
    (OUT / "finds.json").write_text(json.dumps({"finds": feats, "picks": picks}, separators=(",", ":")), encoding="utf-8")
    m = ROOT / "bonus" / "metrics.json"
    meta["finds"] = {"count": len(feats), "picks": len(picks),
                     "metrics": json.loads(m.read_text()) if m.exists() else None,
                     "caption": "Bonus model: Sentinel-2 RGB only (2026 + 2019 scenes) → buildings, building sites, parks in worst-case zones"}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    meta: dict = {}
    build_buildings(meta)
    build_tiles_and_people(meta)
    build_flood(meta)
    build_runs(meta)
    build_finds(meta)
    b = load("data/boundary/valparaiso_mainland_osm.geojson")
    (OUT / "boundary.json").write_text(json.dumps(b, separators=(",", ":")), encoding="utf-8")
    meta["boundary"] = {"source": "OSM relation 110808, islands dropped"}
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False), encoding="utf-8")
    for p in sorted(OUT.iterdir()):
        print(f"{p.name:16} {p.stat().st_size / 1e6:6.2f} MB")
    print(json.dumps({k: {kk: vv for kk, vv in v.items() if kk in ('count', 'dots', 'residents')} for k, v in meta.items()}))


if __name__ == "__main__":
    main()
