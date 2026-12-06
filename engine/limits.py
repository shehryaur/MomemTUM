"""City limits computed from receipted data. No cap here is a literal (FIX-SPEC 5a-5d, 6).

- density: the densest tile that exists today, residents / area_ha over every tile in tiles.json.
- coverage: the largest built share of a tile today, built_m2 / (area_ha * 10_000).
- floor space per resident: check_city 533b3725f338e2f4 quake_pga built_m2_in_zone / residents_in_zone
  (city-wide, so it is today's floor space per resident).
- land per step: (destination area - today's built footprint) / steps, a labelled assumption.

Every function takes the tiles document it reads, so tests can hand it a small one. Values are
computed, never rounded into a constant: rounding happens only where a document prints them.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
TILES = ROOT / "data/derived/tiles.json"
BRIEF_INPUTS = ROOT / "data/derived/brief_inputs.json"
CHECK_CITY = ROOT / "data/raw/replies/533b3725f338e2f4.json"

MIN_FLOORS = 4  # export_plan's long-standing rule: new homes are at least four storeys

DENSITY_SOURCE = ("computed: engine/limits.py, max residents/area over data/derived/tiles.json "
                  "(receipted per tile)")
COVERAGE_SOURCE = ("computed: engine/limits.py, max built_m2/(area_ha*10000) over "
                   "data/derived/tiles.json (receipted per tile)")
FLOOR_SOURCE = ("computed: engine/limits.py, check_city quake_pga built_m2_in_zone / residents_in_zone "
                "(reply 533b3725f338e2f4)")
LAND_SOURCE = ("computed: engine/limits.py, (sum destination area_ha - built_m2/10000) / steps "
               "over data/derived/tiles.json; the /steps is the assumption 'land the city can "
               "prepare in one term'")


def val(field: Any) -> Any:
    """Read a value that may be wrapped as {"value", "source", ...}."""
    if isinstance(field, dict) and "value" in field:
        return field["value"]
    return field


def tiles_of(tiles_doc: dict[str, Any]) -> list[dict[str, Any]]:
    return tiles_doc["tiles"]


def densest_tile(tiles_doc: dict[str, Any]) -> dict[str, Any]:
    best = None
    for t in tiles_of(tiles_doc):
        area = float(t.get("area_ha", 0) or 0)
        people = float(val(t.get("residents")) or 0)
        if area <= 0 or people <= 0:
            continue
        per_ha = people / area
        if best is None or per_ha > best["people_per_ha"]:
            best = {"tile": t["id"], "people_per_ha": per_ha, "residents": people, "area_ha": area}
    if best is None:
        return {"tile": None, "people_per_ha": 0.0, "residents": 0.0, "area_ha": 0.0}
    best["source"] = DENSITY_SOURCE
    return best


def density_cap(tiles_doc: dict[str, Any]) -> float:
    return densest_tile(tiles_doc)["people_per_ha"]


def highest_coverage_tile(tiles_doc: dict[str, Any]) -> dict[str, Any]:
    best = None
    for t in tiles_of(tiles_doc):
        area_m2 = float(t.get("area_ha", 0) or 0) * 10_000
        built = float(val(t.get("built_m2")) or 0)
        if area_m2 <= 0 or built <= 0:
            continue
        share = built / area_m2
        if best is None or share > best["coverage"]:
            best = {"tile": t["id"], "coverage": share, "built_m2": built, "area_m2": area_m2}
    if best is None:  # a tile set with nothing built has no coverage to copy: do not invent one
        return {"tile": None, "coverage": 1.0, "built_m2": 0.0, "area_m2": 0.0}
    best["source"] = COVERAGE_SOURCE
    return best


def coverage_cap(tiles_doc: dict[str, Any]) -> float:
    return highest_coverage_tile(tiles_doc)["coverage"]


def floor_m2_per_resident() -> dict[str, Any]:
    reply = json.loads(CHECK_CITY.read_text())
    quake = next(h for h in reply["payload"]["hazards"] if h.get("layer") == "quake_pga")
    value = float(quake["built_m2_in_zone"]) / float(quake["residents_in_zone"])
    return {"value": value, "source": FLOOR_SOURCE, "call_id": "533b3725f338e2f4"}


def today_green_biomass() -> dict[str, Any]:
    """Today's green and biomass, from brief_inputs.json (itself receipted)."""
    city = json.loads(BRIEF_INPUTS.read_text())["city"]
    return {"green_ha": float(city["green_ha"]["value"]),
            "biomass_t": float(city["biomass_t"]["value"]),
            "source": "data/derived/brief_inputs.json (call 533b3725f338e2f4)"}


def free_safe_ha(tiles_doc: dict[str, Any]) -> float:
    """Unbuilt safe land in destinations: area - today's built footprint."""
    total = 0.0
    for t in tiles_of(tiles_doc):
        if t["kind"] != "destination" or t.get("outside_boundary"):
            continue
        total += float(t.get("area_ha", 0) or 0) - float(val(t.get("built_m2")) or 0) / 10_000
    return total


def land_per_step(tiles_doc: dict[str, Any], steps: int) -> dict[str, Any]:
    free = free_safe_ha(tiles_doc)
    return {"value": free / steps, "free_ha": free, "steps": steps, "source": LAND_SOURCE}


def new_home_footprint(residents: int | float, tile: dict[str, Any], cover_cap: float,
                       floor_per_resident: float, today_built_m2: float | None = None,
                       min_floors: int = MIN_FLOORS) -> dict[str, Any]:
    """One meaning of new-home built_m2 for solver, scoreboard, metrics and export.

    Floor space = residents * floor space per resident. It is spread over at least MIN_FLOORS
    storeys, with enough storeys that the new footprint keeps the tile's total built share
    (today's footprint + new) at or below the largest share observed today.
    """
    area_m2 = float(tile.get("area_ha", 0) or 0) * 10_000
    built = float(val(tile.get("built_m2")) or 0) if today_built_m2 is None else float(today_built_m2)
    allowance = max(0.0, cover_cap * area_m2 - built)  # free room under the coverage cap
    floor_space = float(residents) * floor_per_resident
    if allowance <= 0 or floor_space <= 0:
        floors = min_floors
    else:
        floors = max(min_floors, math.ceil(floor_space / allowance))
    footprint = floor_space / floors
    return {"floors": floors, "built_m2": round(footprint, 2), "floor_space_m2": round(floor_space, 2),
            "coverage_allowance_m2": round(allowance, 2)}
