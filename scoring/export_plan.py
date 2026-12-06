"""Export the adopted final plan as one whole-city shape set for save_shapes.

The organisers re-score a plan from its saved shapes: every place people live, with
`residents` (people placed) and `built_m2` (building footprint, the GHSL measure), and
Geoffrey counts a hazard as residents x the share of each shape inside the zone.
So the export has to make that area-share count equal the real in-zone count:

- Kept source tiles (not vacated) carry today's residents and footprint.
- Each placed destination is its own shape (its today residents plus the people placed),
  cut out of the source tile around it, so no land or person is counted twice.
- A source piece that touches the coastal flood zone (flood.geojson, receipt 2888399a123baed0)
  is split at the zone line: the inside part carries the tile's in-zone residents and
  footprint from read_sites, the outside part the rest. Without the split a coast tile's
  sea and beach share would put most of its people "in the zone".
- New homes: floor space per resident = today's footprint per resident (47.17 m2) x today's
  mean storeys (GHSL building height mean / 3 m). Floors = at least 4, more where needed to
  keep footprint at or under half of the free land. footprint = floor space / floors.

    uv run --with shapely python -m scoring.export_plan
    # writes runs/final/plan_city.geojson
"""

from __future__ import annotations

import json
import math
import statistics
from pathlib import Path

from shapely.geometry import mapping, shape
from shapely.ops import unary_union

from engine import BUILT_M2_PER_RESIDENT

ROOT = Path(__file__).resolve().parent.parent
PLAN = ROOT / "runs/final/p5_hybrid_plan.json"
OUT = ROOT / "runs/final/plan_city.geojson"
TODAY_RESIDENTS = 264210  # check_city 533b3725f338e2f4
STOREY_M = 3.0
MIN_FLOORS = 4
MAX_COVER = 0.5
SIMPLIFY_DEG = 0.00005  # about 5 m


def storeys_today() -> float:
    h = [v for v in json.loads((ROOT / "data/derived/heights.json").read_text())["heights_m"].values() if v]
    return statistics.mean(h) / STOREY_M


def _clean(g, min_area: float = 1e-8):
    """Valid polygons only, dropping slivers under about 100 m2 left by the cuts."""
    from shapely.geometry import MultiPolygon, Polygon
    from shapely.validation import make_valid
    g = make_valid(g)
    parts = [p for p in getattr(g, "geoms", [g]) if isinstance(p, Polygon) and p.area > min_area]
    if not parts:
        return Polygon()
    return parts[0] if len(parts) == 1 else MultiPolygon(parts)


def _rounded(values: list[float], total: int) -> list[int]:
    """Largest-remainder rounding so the integers add up to `total`."""
    base = [math.floor(v) for v in values]
    order = sorted(range(len(values)), key=lambda i: values[i] - base[i], reverse=True)
    for i in order[: total - sum(base)]:
        base[i] += 1
    return base


def build() -> dict:
    tiles = json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]
    by_id = {t["id"]: t for t in tiles}
    plan = json.loads(PLAN.read_text())
    vacated = set(plan["vacated"])
    coast = unary_union([shape(f["geometry"]) for f in
                         json.loads((ROOT / "data/derived/flood.geojson").read_text())["features"]
                         if f["properties"].get("hazard") == "flood_coast"]).buffer(0)
    storeys = storeys_today()
    per_res_floor = BUILT_M2_PER_RESIDENT * storeys

    placed = {p["tile"]: p for p in plan["placed"]}
    dest_geoms = {tid: shape(by_id[tid]["geometry"]).buffer(0) for tid in placed}
    rows = []  # (id, geom, residents_float, built_float, props)

    for t in tiles:
        if t["kind"] != "source" or t["id"] in vacated:
            continue
        g = shape(t["geometry"]).buffer(0)
        res, built = float(t["residents"]), float(t["built_m2"])
        for tid, dg in dest_geoms.items():  # cut placed destinations out, with their today residents
            if g.intersects(dg) and g.intersection(dg).area > 0:
                share = g.intersection(dg).area / dg.area
                res -= float(by_id[tid]["residents"]) * share
                built -= float(by_id[tid]["built_m2"]) * share
                g = g.difference(dg)
        res, built = max(res, 0.0), max(built, 0.0)
        if g.is_empty:
            continue
        z = t["in_zone"]["flood_coast"]
        if z["zone_share"] > 0 and g.intersects(coast):
            inside, outside = g.intersection(coast), g.difference(coast)
            r_in, b_in = min(float(z["residents"]), res), min(float(z["built_m2"]), built)
            src = {"source_tile": t["id"], "receipt": t["call_id"], "split": "flood_coast"}
            if not inside.is_empty:
                rows.append((f"{t['id']}-coast", inside, r_in, b_in, {**src, "part": "in_zone"}))
            if not outside.is_empty:
                rows.append((f"{t['id']}-land", outside, res - r_in, built - b_in, {**src, "part": "outside_zone"}))
            continue
        rows.append((t["id"], g, res, built, {"source_tile": t["id"], "receipt": t["call_id"]}))

    for tid, p in placed.items():
        d = by_id[tid]
        g = dest_geoms[tid]
        src_vacated = not any(s["id"] not in vacated and shape(s["geometry"]).intersection(g).area > 0
                              for s in tiles if s["kind"] == "source")
        today_res = 0.0 if src_vacated else float(d["residents"])
        today_built = 0.0 if src_vacated else float(d["built_m2"])
        floor_space = p["residents"] * per_res_floor
        free = d["area_ha"] * 10_000 - today_built
        floors = max(MIN_FLOORS, math.ceil(floor_space / (MAX_COVER * free))) if free > 0 else MIN_FLOORS
        footprint = floor_space / floors
        rows.append((tid, g, today_res + p["residents"], today_built + footprint,
                     {"source_tile": tid, "receipt": d["call_id"], "new_homes": True,
                      "residents_placed": p["residents"], "floors": floors,
                      "floor_space_m2": round(floor_space), "new_footprint_m2": round(footprint)}))

    rows = [(fid, g if props.get("new_homes") else _clean(g.simplify(SIMPLIFY_DEG, preserve_topology=True)),
             r, b, props) for fid, g, r, b, props in rows]  # new-home shapes keep their exact tile
    rows = [row for row in rows if not row[1].is_empty and (row[2] > 0 or row[3] > 0)]
    residents = _rounded([r[2] for r in rows], TODAY_RESIDENTS)
    feats = []
    for (fid, g, _, built, props), res in zip(rows, residents):
        feats.append({"type": "Feature", "id": fid, "geometry": mapping(g),
                      "properties": {"residents": res, "built_m2": round(built), **props}})
    meta = {"plan": "runs/final/p5_hybrid_plan.json", "residents_total": sum(f["properties"]["residents"] for f in feats),
            "today_residents": TODAY_RESIDENTS, "today_residents_receipt": "533b3725f338e2f4",
            "storeys_today": round(storeys, 2), "storey_m": STOREY_M, "min_floors": MIN_FLOORS, "max_cover": MAX_COVER,
            "floor_m2_per_resident": round(per_res_floor, 1), "coast_zone_receipt": "2888399a123baed0"}
    return {"type": "FeatureCollection", "meta": meta, "features": feats}


def main() -> None:
    fc = build()
    OUT.write_text(json.dumps(fc) + "\n")
    m = fc["meta"]
    print(f"{len(fc['features'])} shapes, residents {m['residents_total']:,} (today {m['today_residents']:,})")


if __name__ == "__main__":
    main()
