"""Build data/derived/tiles.json from receipted read_sites replies (CONTRIBUTING.md A1).

Per tile: residents, built_m2 and in_zone (4 movable hazards) come from the tile's own
read_sites reply (data/raw/replies/<call_id>.json). green_ha, biomass_t, slope, solar and wind
are local-grid sums or means of export_grid 1e4073596ff3191e over cell centres in the tile.
Usage: python data/build_tiles.py <tiles_manifest.json> > data/derived/tiles.json
The manifest lists, per kind, the geometry file and the read_sites call_ids that read it.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import geometry_mask
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parent.parent
REPLIES = ROOT / "data/raw/replies"
GRID_CALL = "1e4073596ff3191e"
GRID = ROOT / "data/raw/grid_solar_wind_landcover_terrain_green_biomass_cdd_pop.tif"
PLACES = ROOT / "data/raw/osm/places_valparaiso.json"
NEAREST_KM = 1.5
MOVABLE = ("landslide", "wildfire", "flood_river", "flood_coast")
GREEN = ("land_cover:tree cover", "land_cover:shrubland", "land_cover:grassland")


def _grid():
    with rasterio.open(GRID) as src:
        bands = {d: src.read(i + 1) for i, d in enumerate(src.descriptions)}
        t, shp = src.transform, src.shape
    rows = np.arange(shp[0])
    lat = t.f + (rows + 0.5) * t.e
    cell_ha = (abs(t.a) * 111_320 * np.cos(np.radians(lat)) * abs(t.e) * 110_574) / 1e4
    return bands, t, shp, np.repeat(cell_ha[:, None], shp[1], axis=1)


def _mean(a):
    a = a[~np.isnan(a)]
    return float(a.mean()) if a.size else math.nan


def _local(geom: dict, grid) -> dict:
    bands, t, shp, cell_ha = grid
    m = ~geometry_mask([geom], out_shape=shp, transform=t)
    if not m.any():
        return {k: None for k in ("green_ha", "biomass_t", "slope_mean_deg", "solar_pvout",
                                  "wind_power_100m")}
    green = np.nansum(sum(bands[b][m] * cell_ha[m] for b in GREEN))

    def f(v, nd):
        if math.isnan(v):
            return None
        return {"value": round(float(v), nd), "source": "local-grid", "call_id": GRID_CALL}

    return {
        "green_ha": f(green, 2),
        "biomass_t": f(np.nansum(bands["biomass"][m]), 1),
        "slope_mean_deg": f(_mean(bands["slope"][m]), 2),
        "solar_pvout": f(_mean(bands["solar_pvout"][m]), 3),
        "wind_power_100m": f(_mean(bands["wind_power_100m"][m]), 1),
    }


def _places() -> list[dict]:
    els = json.loads(PLACES.read_text())["elements"]
    return sorted(({"name": e["tags"]["name"], "osm_id": f"{e['type']}/{e['id']}",
                    "lon": e.get("lon", e.get("center", {}).get("lon")),
                    "lat": e.get("lat", e.get("center", {}).get("lat"))}
                   for e in els if e.get("tags", {}).get("name")), key=lambda p: p["osm_id"])


def _nearest(lon: float, lat: float, places: list[dict]) -> dict | None:
    """Nearest named OSM place node within NEAREST_KM of the tile centroid (a label only)."""
    best, best_km = None, NEAREST_KM
    for p in places:
        dx = (p["lon"] - lon) * 111.32 * math.cos(math.radians(lat))
        km = math.hypot(dx, (p["lat"] - lat) * 110.574)
        if km < best_km:
            best, best_km = p, km
    return {"name": best["name"], "osm_id": best["osm_id"]} if best else None


def _sites(call_ids: list[str]) -> list[tuple[str, dict]]:
    out = []
    for c in call_ids:
        reply = json.loads((REPLIES / f"{c}.json").read_text())
        out += [(c, s) for s in reply["payload"]["sites"]]
    return out


def build(manifest: dict) -> dict:
    grid = _grid()
    places = _places()
    tiles, excluded = [], []
    for kind, spec in manifest["kinds"].items():
        geoms = {f["id"]: f["geometry"]
                 for ch in json.loads((ROOT / spec["geometry"]).read_text())["chunks"] for f in ch}
        seen = set()
        for call_id, s in _sites(spec["read_sites"]):
            if s["id"] in seen:
                raise ValueError(f"tile {s['id']} read twice")
            seen.add(s["id"])
            g = shape(geoms[s["id"]])
            ex = s["exposure"]
            tile = {
                "id": s["id"], "kind": kind, "call_id": call_id,
                "geometry": geoms[s["id"]],
                "area_ha": round(s["area_m2"] / 1e4, 2),
                "centroid": {"value": [round(g.centroid.x, 6), round(g.centroid.y, 6)],
                             "source": "computed"},
                "residents": round(s["values"]["population"]["mean"] or 0, 2),
                "built_m2": round(s["values"]["built_surface"]["mean"] or 0, 1),
                "outside_boundary": bool(s["outside_boundary"]),
                "neighbourhood": _nearest(g.centroid.x, g.centroid.y, places),
                "in_zone": {h: {"residents": round(ex[h]["residents_in_zone"], 2),
                                "built_m2": round(ex[h]["built_m2_in_zone"], 1),
                                "zone_share": round(ex[h]["zone_share"], 6)} for h in MOVABLE},
                "liquefaction": {"residents": round(ex["liquefaction"]["residents_in_zone"] or 0, 2),
                                 "zone_share": round(ex["liquefaction"]["zone_share"] or 0, 6),
                                 "modelled": ex["liquefaction"]["zone_share"] is not None},
                **_local(geoms[s["id"]], grid),
            }
            if kind == "destination" and tile["liquefaction"]["zone_share"] > 0:
                # Quake is scored through liquefaction (PangeAI, Discord 2026-12-05): no new homes
                # or assets on a liquefaction tile, so it is not a destination.
                excluded.append({"id": s["id"], "call_id": call_id, "reason": "liquefaction",
                                 "zone_share": tile["liquefaction"]["zone_share"]})
                continue
            tiles.append(tile)
        missing = set(geoms) - seen
        if missing:
            raise ValueError(f"{kind}: {len(missing)} tiles have no read_sites reply")
    tiles.sort(key=lambda t: t["id"])
    return {"grid_call_id": manifest["grid_call_id"], "boundary_ref": manifest["boundary_ref"],
            "shapes": {k: v["save_shapes"] for k, v in manifest["kinds"].items()},
            "excluded_destinations": sorted(excluded, key=lambda e: e["id"]), "tiles": tiles}


if __name__ == "__main__":
    doc = build(json.loads(Path(sys.argv[1]).read_text()))
    print(json.dumps(doc, sort_keys=True, ensure_ascii=False, separators=(",", ":")))
