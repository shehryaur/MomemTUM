"""Measure placement (PR #3 follow-up): place each switched-on infra.json measure by its "place"
rule, and compute residents "covered" per hazard.

Honesty rules (docs/UTOPIA.md):
- Measures never change a PangeAI exposure number. "Covered" is a separate, computed figure.
- A tile's residents count as covered by measure X for hazard h only if
  (i) the tile is in h's zone (receipt: in_zone[h].residents > 0) and is kept in place, and
  (ii) X is placed on that tile, or the tile is within X's reach (reach_km in constants), and
  (iii) for shelters_and_routes: within walking distance AND shelter capacity not exceeded.
- Reach and capacity values are cited constants passed in (constants dict); none are invented here.
  A measure without a reach covers only its own tile.
"""
from __future__ import annotations

from typing import Any

from engine import MOVABLE_HAZARDS
from engine.io import haversine_km
from engine.solver import _safe, place_shelters, val

PLACE_RULES = {
    "in-zone source tiles kept in place": "kept_in_zone",
    "in-zone source tiles": "kept_in_zone",
    "vacated or green tiles between homes and wildland": "buffer",
    "safe tiles with view of wildfire zones": "safe_near_zone",
    "tiles in river-flood and landslide paths": "kept_in_zone",
    "safe tiles next to flood zones": "safe_near_zone",
    "coastal tiles in the flood_coast zone": "kept_in_zone",
    "all tiles with residents": "populated",
    "safe tiles": "system",
    "tiles with residents": "populated",
    "safe tiles within walking distance": "shelters",
}


def _kept(plan: dict[str, Any], tiles: dict[str, dict[str, Any]]) -> dict[str, int]:
    """Residents per tile after the move (kept source residents + placed residents)."""
    vacated = set(plan.get("vacated", []))
    out = {tid: round(t.get("residents", 0)) for tid, t in tiles.items()
           if t["kind"] == "source" and tid not in vacated and round(t.get("residents", 0)) > 0}
    for p in plan.get("placed", []):
        out[p["tile"]] = out.get(p["tile"], 0) + p["residents"]
    return out


def _in_zone(tile: dict[str, Any], h: str) -> float:
    return float(tile.get("in_zone", {}).get(h, {}).get("residents", 0) or 0)


def place_measures(plan: dict[str, Any], tiles_doc: dict[str, Any], infra: dict[str, Any],
                   measure_ids: list[str], constants: dict[str, Any] | None = None,
                   shelter_walk_m: float = 500.0) -> list[dict[str, Any]]:
    constants = constants or {}
    tiles = {t["id"]: t for t in tiles_doc["tiles"] if t["kind"] == "source" or not t.get("outside_boundary")}
    kept = _kept(plan, tiles)
    vacated = set(plan.get("vacated", []))
    out: list[dict[str, Any]] = []
    for mid in sorted(measure_ids):
        spec = infra["measures"].get(mid)
        if spec is None:
            raise ValueError(f"unknown measure {mid}")
        rule = PLACE_RULES.get(spec["place"])
        hz = [h for h in spec["hazards"] if h in MOVABLE_HAZARDS]
        if rule == "kept_in_zone":
            ids = sorted(tid for tid in kept if tid in tiles and any(_in_zone(tiles[tid], h) > 0 for h in hz))
        elif rule == "buffer":
            zone_kept = [tid for tid in kept if any(_in_zone(tiles[tid], h) > 0 for h in hz)]
            reach = float(constants.get(mid, {}).get("reach_km", 1.0))
            cand = sorted(vacated | {tid for tid, t in tiles.items() if (val(t.get("green_ha")) or 0) > 0})
            ids = [c for c in cand if c in tiles and val(tiles[c].get("centroid")) and any(
                haversine_km(val(tiles[c]["centroid"]), val(tiles[z]["centroid"])) <= reach for z in zone_kept)]
        elif rule == "safe_near_zone":
            zone_tiles = [tid for tid, t in tiles.items() if any(_in_zone(t, h) > 0 for h in hz)]
            safe = sorted((t for t in tiles.values() if t["kind"] == "destination" and _safe(t)), key=lambda t: t["id"])
            ids = []
            for z in sorted(zone_tiles):
                zc = val(tiles[z].get("centroid"))
                if not zc or not safe:
                    continue
                best = min(safe, key=lambda t: (haversine_km(zc, val(t["centroid"])), t["id"]))
                if best["id"] not in ids:
                    ids.append(best["id"])
        elif rule == "populated":
            ids = sorted(kept)
        elif rule == "system":
            safe = sorted(t["id"] for t in tiles.values() if t["kind"] == "destination" and _safe(t))
            ids = safe[:1]  # one system-level hub; no per-tile coverage claimed
        elif rule == "shelters":
            for s in place_shelters(plan, tiles_doc, max_walk_m=shelter_walk_m):
                out.append({**s, "type": mid})
            continue
        else:
            raise ValueError(f"no placement rule for '{spec['place']}' ({mid})")
        for tid in ids:
            out.append({"type": mid, "tile": tid, "capacity": 0, "mw": 0.0, "rule": rule})
    return out


def covered_residents(plan: dict[str, Any], tiles_doc: dict[str, Any], infra: dict[str, Any],
                      assets: list[dict[str, Any]], constants: dict[str, Any] | None = None,
                      shelter_walk_m: float = 500.0) -> dict[str, Any]:
    """Residents in each movable hazard's zone, kept in place, covered by a placed measure.
    Returns {hazard: {"value", "source": "computed", "by_measure": {...}}}."""
    constants = constants or {}
    tiles = {t["id"]: t for t in tiles_doc["tiles"] if t["kind"] == "source" or not t.get("outside_boundary")}
    kept = _kept(plan, tiles)
    result: dict[str, Any] = {}
    for h in MOVABLE_HAZARDS:
        by_measure: dict[str, float] = {}
        covered_tiles: set[str] = set()
        for a in assets:
            spec = infra["measures"].get(a["type"])
            if not spec or h not in spec["hazards"] or a.get("rule") == "system":
                continue
            ac = val(tiles.get(a["tile"], {}).get("centroid"))
            if a["type"] == "shelters_and_routes":
                reach, cap = shelter_walk_m / 1000.0, a.get("capacity") or 0  # no cited capacity → covers nobody
            else:
                reach, cap = float(constants.get(a["type"], {}).get("reach_km", 0.0)), None
            hits = []
            for tid in kept:
                if tid not in tiles or _in_zone(tiles[tid], h) <= 0 or tid in covered_tiles:
                    continue
                tc = val(tiles[tid].get("centroid"))
                if tid == a["tile"] or (ac and tc and reach > 0 and haversine_km(ac, tc) <= reach):
                    hits.append(tid)
            used = 0.0
            for tid in sorted(hits):
                r = _in_zone(tiles[tid], h)
                if cap is not None and used + r > cap:
                    continue
                used += r
                covered_tiles.add(tid)
                by_measure[a["type"]] = by_measure.get(a["type"], 0.0) + r
        result[h] = {
            "value": sum(by_measure.values()), "source": "computed", "by_measure": by_measure,
            "label": "within reach of a measure",
            "caveat": "design assumption, not measured protection; without a cited reach a measure covers only "
                      "its own tile, and shelters count only with a cited capacity",
        }
    return result
