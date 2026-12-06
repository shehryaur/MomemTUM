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
- Every shape is clipped to the city boundary (data/boundary/valparaiso_mainland.geojson); new-home
  shapes also lose any part inside a flood zone, and after simplification each shape is cut by the
  ones before it, so no two shapes overlap and no sliver is left. A piece with no people and
  no buildings is an emptied area and is left out (reported in meta.left_out_*); a piece with
  buildings or people stays.
- Kept shapes carry floors = today's mean storeys (2 dp); new homes carry their computed floors.
- New homes: floor space per resident = today's built_m2 / residents (check_city
  533b3725f338e2f4), the same shared function as the scoreboard and metrics. Floors = at least 4,
  more where needed to keep the tile's built share at or under the largest share observed today.
  footprint = floor space / floors.

    uv run --with shapely python -m scoring.export_plan
    # writes runs/final/plan_city.geojson and export_summary.json
"""

from __future__ import annotations

import json
import math
import statistics
from pathlib import Path

from shapely.geometry import Polygon, mapping, shape
from shapely.ops import unary_union

from engine.limits import MIN_FLOORS, coverage_cap, floor_m2_per_resident, new_home_footprint

ROOT = Path(__file__).resolve().parent.parent
PLAN = ROOT / "runs/final/adopted_plan.json"
OUT = ROOT / "runs/final/plan_city.geojson"
SUMMARY = ROOT / "runs/final/export_summary.json"
BOUNDARY = ROOT / "data/boundary/valparaiso_mainland.geojson"
TODAY_RESIDENTS = 264210  # check_city 533b3725f338e2f4
STOREY_M = 3.0
MAX_COVER = coverage_cap(json.loads((ROOT / "data/derived/tiles.json").read_text()))
SIMPLIFY_DEG = 0.00005  # about 5 m
MIN_RESIDENTS = 0.5  # under half a person rounds to nobody
MIN_BUILT_M2 = 1.0  # under 1 m2 of buildings is nothing
MIN_SHAPE_DEG2 = 1e-8  # about 100 m2: smaller leftovers are slivers
EMPTY_PLAN = {"phase": 1, "mayor": "none", "vacated": [], "placed": [], "flows": []}  # today's city


def storeys_today() -> float:
    h = [v for v in json.loads((ROOT / "data/derived/heights.json").read_text())["heights_m"].values() if v]
    return statistics.mean(h) / STOREY_M


def _clean(g, min_area: float = MIN_SHAPE_DEG2):
    """Valid polygons only, dropping slivers under about 100 m2 left by the cuts."""
    from shapely.geometry import MultiPolygon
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


def _zones(name: str) -> list:
    feats = json.loads((ROOT / "data/derived/flood.geojson").read_text())["features"]
    return [shape(f["geometry"]) for f in feats if f["properties"].get("hazard") == name]


def _house(rows: list) -> list[int]:
    """Whole residents per shape that add up to TODAY_RESIDENTS.

    Kept shapes are rounded down (inside a zone) or to nearest, so no in-zone shape is ever
    raised; the remainder goes to the new-home shapes by largest remainder.
    """
    res = [r[2] for r in rows]
    new = [i for i, r in enumerate(rows) if r[4].get("new_homes")]
    ints = [math.floor(v) if rows[i][4].get("part") == "in_zone" else round(v) for i, v in enumerate(res)]
    new_total = TODAY_RESIDENTS - sum(v for i, v in enumerate(ints) if i not in new)
    for i, v in zip(new, _rounded([res[i] for i in new], new_total)):
        ints[i] = v
    return ints


def _non_overlapping(rows: list, boundary) -> tuple[list, list]:
    """New homes keep their exact shape; kept shapes are simplified, then cut by every shape before them.

    A piece with no people and no buildings is an emptied area and is left out (and reported).
    A piece with buildings or people stays, even when it rounds to zero residents.
    """
    rows = sorted(rows, key=lambda r: not r[4].get("new_homes"))
    taken, out, left_out = Polygon(), [], []
    for fid, g, r, b, props in rows:
        if not props.get("new_homes"):
            g = _clean(g.simplify(SIMPLIFY_DEG, preserve_topology=True).intersection(boundary).difference(taken))
        if g.is_empty or (r < MIN_RESIDENTS and b < MIN_BUILT_M2):
            left_out.append((fid, r, b))
            continue
        taken = taken.union(g)
        out.append((fid, g, r, b, props))
    return out, left_out


def build(plan: dict | None = None) -> dict:
    """The exported shape set. plan defaults to the adopted plan on disk; pass one (an empty
    plan is today's city) to count any plan with the same method."""
    tiles = json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]
    by_id = {t["id"]: t for t in tiles}
    if plan is None:
        plan = json.loads(PLAN.read_text())
    vacated = set(plan["vacated"])
    boundary = unary_union([shape(f["geometry"]) for f in json.loads(BOUNDARY.read_text())["features"]]).buffer(0)
    coast = unary_union(_zones("flood_coast")).buffer(0)
    flood = unary_union(_zones("flood_coast") + _zones("flood_river")).buffer(0)
    storeys = storeys_today()
    per_res_floor = floor_m2_per_resident()["value"]

    placed = {p["tile"]: p for p in plan["placed"]}
    dest_geoms = {tid: shape(by_id[tid]["geometry"]).buffer(0).intersection(boundary) for tid in placed}
    rows = []  # (id, geom, residents_float, built_float, props)

    for t in tiles:
        if t["kind"] != "source" or t["id"] in vacated:
            continue
        g = shape(t["geometry"]).buffer(0).intersection(boundary)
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
        g = dest_geoms[tid].difference(flood)
        src_vacated = not any(s["id"] not in vacated and shape(s["geometry"]).intersection(g).area > 0
                              for s in tiles if s["kind"] == "source")
        today_res = 0.0 if src_vacated else float(d["residents"])
        today_built = 0.0 if src_vacated else float(d["built_m2"])
        shaped = new_home_footprint(p["residents"], d, MAX_COVER, per_res_floor)
        floor_space, floors, footprint = shaped["floor_space_m2"], shaped["floors"], shaped["built_m2"]
        rows.append((tid, g, today_res + p["residents"], today_built + footprint,
                     {"source_tile": tid, "receipt": d["call_id"], "new_homes": True,
                      "residents_placed": p["residents"], "floors": floors,
                      "floor_space_m2": round(floor_space, 2), "new_footprint_m2": round(footprint, 2)}))

    rows, left_out = _non_overlapping(rows, boundary)
    residents = _house(rows)
    feats = []
    for (fid, g, _, built, props), res in zip(rows, residents):
        floors = {} if props.get("new_homes") else {"floors": round(storeys, 2)}
        feats.append({"type": "Feature", "id": fid, "geometry": mapping(g),
                      "properties": {"residents": res, "built_m2": round(built), **floors, **props}})
    meta = {"plan": "runs/final/adopted_plan.json", "residents_total": sum(f["properties"]["residents"] for f in feats),
            "today_residents": TODAY_RESIDENTS, "today_residents_receipt": "533b3725f338e2f4",
            "storeys_today": round(storeys, 2), "storey_m": STOREY_M, "min_floors": MIN_FLOORS, "max_cover": MAX_COVER,
            "floor_m2_per_resident": round(per_res_floor, 1), "coast_zone_receipt": "2888399a123baed0",
            "left_out_pieces": len(left_out), "left_out_residents": round(sum(d[1] for d in left_out), 2),
            "left_out_built_m2": round(sum(d[2] for d in left_out))}
    return {"type": "FeatureCollection", "meta": meta, "features": feats}


def area_share_counts(fc: dict) -> dict:
    """The area-share count: residents (and built_m2) x the share of each shape inside the zone.

    Floods use flood.geojson. Landslide and wildfire have no polygons in the repo, so a tile's
    zone_share is spread evenly over the shapes cut from that tile (capped at 1): our assumption.
    Returns {hazard: {"people": n, "buildings_m2": n}}.
    """
    tiles = {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}
    zones = {h: unary_union(_zones(h)).buffer(0) for h in ("flood_river", "flood_coast")}
    pieces: dict[str, list] = {}
    for f in fc["features"]:
        pieces.setdefault(f["properties"]["source_tile"], []).append(f)
    out = {h: {"people": 0.0, "buildings_m2": 0.0} for h in ("landslide", "wildfire", *zones)}
    for tid, feats in pieces.items():
        tile_area = shape(tiles[tid]["geometry"]).area
        total = sum(shape(f["geometry"]).area for f in feats)
        for f in feats:
            g, p = shape(f["geometry"]).buffer(0), f["properties"]
            for h in out:
                share = (g.intersection(zones[h]).area / g.area if h in zones
                         else min(1.0, tiles[tid]["in_zone"][h]["zone_share"] * tile_area / total))
                out[h]["people"] += p["residents"] * share
                out[h]["buildings_m2"] += p["built_m2"] * share
    return out


def moved_not_in_zone(plan: dict) -> dict:
    """People moved, and the range of them who lived in none of the four movable zones.

    A tile reports residents per zone, not per person, and zones may overlap: the sum over
    zones bounds the people in a zone from above, the largest zone from below.
    """
    tiles = {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}
    moved = in_any_max = in_any_min = 0.0
    for tid in plan["vacated"]:
        t = tiles[tid]
        zone = [t["in_zone"][h]["residents"] for h in ("landslide", "wildfire", "flood_river", "flood_coast")]
        moved += t["residents"]
        in_any_min += max(zone)
        in_any_max += min(t["residents"], sum(zone))
    return {"vacated_residents": round(moved), "outside_all_zones_min": round(moved - in_any_max),
            "outside_all_zones_max": round(moved - in_any_min)}


def summary(fc: dict) -> dict:
    """Computed numbers the README quotes; the ids name the receipted inputs."""
    m = fc["meta"]
    return {"computed_by": "scoring/export_plan.py on check_city 533b3725f338e2f4, flood zones 2888399a123baed0 and tiles.json",
            "area_share_counts": area_share_counts(fc),
            # today's shapes counted the same way, so a change compares like with like
            "area_share_today": area_share_counts(build(plan=EMPTY_PLAN)),
            "moved_not_in_zone": moved_not_in_zone(json.loads(PLAN.read_text())),
            "left_out": {k: m[k] for k in ("left_out_pieces", "left_out_residents", "left_out_built_m2")}}


def main() -> None:
    fc = build()
    OUT.write_text(json.dumps(fc) + "\n")
    SUMMARY.write_text(json.dumps(summary(fc), indent=1) + "\n")
    m = fc["meta"]
    print(f"{len(fc['features'])} shapes, residents {m['residents_total']:,} (today {m['today_residents']:,})")


if __name__ == "__main__":
    main()
