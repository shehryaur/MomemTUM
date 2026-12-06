"""Build data/derived/brief_inputs.json for engine/brief.py (CONTRIBUTING.md A8).

City figures are receipts (check_city 533b3725f338e2f4, read_sites fb3dff302f27c355).
Neighbourhood figures are sums of tile receipts in tiles.json (source "computed"), grouped by
the tile's nearest named OSM place. Names come from OSM and are labels, never numbers.
Usage: python data/build_brief_inputs.py > data/derived/brief_inputs.json
"""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPLIES = ROOT / "data/raw/replies"
CITY_CALL, CLIMATE_CALL = "533b3725f338e2f4", "fb3dff302f27c355"
MOVABLE = ("landslide", "wildfire", "flood_river", "flood_coast")


def _reply(call_id: str) -> dict:
    return json.loads((REPLIES / f"{call_id}.json").read_text())["payload"]


def _r(value: float, call_id: str, path: str) -> dict:
    return {"value": round(value), "source": "receipt", "call_id": call_id, "path": path}


def build(tiles: list[dict]) -> dict:
    city = _reply(CITY_CALL)
    hz = {h["layer"]: h for h in city["hazards"]}
    climate = _reply(CLIMATE_CALL)["sites"][0]["values"]
    dest = [t for t in tiles if t["kind"] == "destination"]
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for t in tiles:
        if t["kind"] == "source" and round(t["residents"]) > 0:
            n = t["neighbourhood"]
            key = (n["name"], n["osm_id"]) if n else (f"unnamed area ({t['id']})", None)
            groups[key].append(t)
    hoods = []
    for (name, osm_id), ts in groups.items():
        exp = {h: round(sum(t["in_zone"][h]["residents"] for t in ts)) for h in MOVABLE}
        hoods.append({
            "name": name, "osm_id": osm_id, "tiles": sorted(t["id"] for t in ts),
            "residents": round(sum(t["residents"] for t in ts)),
            "exposure": exp,
            "tiles_exposed_to_2plus": sum(
                sum(t["in_zone"][h]["zone_share"] > 0 for h in MOVABLE) >= 2 for t in ts),
            "source": "computed", "formula": "sum of tile read_sites receipts",
        })
    hoods.sort(key=lambda n: (-sum(n["exposure"].values()), n["name"]))
    return {
        "city": {
            "residents": _r(city["population_2025"], CITY_CALL, "payload.population_2025"),
            "green_ha": _r(city["land_today"]["green_ha"], CITY_CALL, "payload.land_today.green_ha"),
            "biomass_t": _r(city["land_today"]["biomass_carbon_t"], CITY_CALL,
                            "payload.land_today.biomass_carbon_t"),
            "safe_land_ha": {"value": round(sum(t["area_ha"] for t in dest)),
                             "source": "computed", "formula": "sum of destination tile area_ha"},
            "cooling_degree_days_p90": _r(climate["cooling_degree_days"]["p90"], CLIMATE_CALL,
                                          "payload.sites[0].values.cooling_degree_days.p90"),
            "hot_days_p90": {"value": round(climate["hot_days"]["p90"], 2), "source": "receipt",
                             "call_id": CLIMATE_CALL,
                             "path": "payload.sites[0].values.hot_days.p90"},
        },
        "exposure": {h: _r(hz[h]["residents_in_zone"], CITY_CALL, f"payload.hazards[{h}]")
                     for h in MOVABLE},
        "quake": (f"scored through liquefaction: {round(hz['liquefaction']['residents_in_zone']):,} "
                  "residents in liquefaction zones today; new homes and assets stay out of them"),
        "neighbourhoods": hoods,
        "names_source": "OpenStreetMap place nodes, data/raw/osm/places_valparaiso.manifest.json",
    }


if __name__ == "__main__":
    tiles = json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]
    print(json.dumps(build(tiles), sort_keys=True, ensure_ascii=False, indent=1))
