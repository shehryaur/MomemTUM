"""Solver (E2): turns a mayor's strategy.json into a plan.json, deterministically.

Greedy first (CONTRIBUTING E2). CP-SAT comes later behind the same interface.
The solver never scores: score.py (machine A) computes every number from tile receipts.

Greedy rule:
1. Candidate source tiles = source tiles not in protect_in_place, with residents > 0.
   Priority = weighted exposure  Σ_h w_h · in_zone[h].residents  (ties: more hazards, then id).
2. Destinations = destination tiles not in reserved_green, zone_share 0 for every movable hazard.
   Capacity = floor(density_cap · area_ha).
3. Take sources in priority order while the relocation cap (if one is given) allows the whole
   tile (a tile is vacated whole or not at all). Fill its people into the nearest destinations
   with spare capacity within distance_cap_km, opening new destinations only while the
   land cap (Σ unbuilt area of opened destinations) allows. If a tile can't be fully housed,
   skip it (never a partial move). Spare capacity counts the residents already on a
   destination tile, and new-home built_m2 is the shared footprint (engine/limits.py).
4. Optional: rewild vacated tiles (land_use), place shelters and solar (assets).
"""
from __future__ import annotations

import math
from typing import Any

from engine import MOVABLE_HAZARDS
from engine.io import haversine_km
from engine.limits import coverage_cap, floor_m2_per_resident, new_home_footprint


def val(field: Any) -> Any:
    """Read a value that may be wrapped as {"value", "source", ...}."""
    if isinstance(field, dict) and "value" in field:
        return field["value"]
    return field


def _exposure(tile: dict[str, Any], weights: dict[str, float]) -> float:
    z = tile.get("in_zone", {})
    return sum(weights.get(h, 0.0) * float(z.get(h, {}).get("residents", 0) or 0) for h in MOVABLE_HAZARDS)


def _hazard_count(tile: dict[str, Any]) -> int:
    z = tile.get("in_zone", {})
    return sum(1 for h in MOVABLE_HAZARDS if (z.get(h, {}).get("residents", 0) or 0) > 0)


def _safe(tile: dict[str, Any]) -> bool:
    z = tile.get("in_zone", {})
    liq = (tile.get("liquefaction") or {}).get("zone_share", 0) or 0
    return liq == 0 and all(not (z.get(h, {}).get("zone_share", 0.0) or 0) for h in MOVABLE_HAZARDS)


def solve_greedy(strategy: dict[str, Any], tiles_doc: dict[str, Any], seed: int | None = None) -> dict[str, Any]:
    tiles = {t["id"]: t for t in tiles_doc["tiles"] if t["kind"] == "source" or not t.get("outside_boundary")}
    weights = {h: float(strategy.get("weights", {}).get(h, 1.0)) for h in MOVABLE_HAZARDS}
    protect = set(strategy.get("protect_in_place", []))
    reserved = set(strategy.get("reserved_green", []))
    density_cap = float(strategy.get("density_cap") or 0)
    distance_cap = float(strategy.get("distance_cap_km") or math.inf) or math.inf
    cap = strategy.get("relocation_cap")
    relocation_cap = int(cap) if cap is not None else math.inf  # None: no people cap
    land_cap = float(strategy.get("land_cap_ha") or 0)

    sources = [
        t for t in tiles.values()
        if t["kind"] == "source" and t["id"] not in protect and round(t.get("residents", 0)) > 0
        and _exposure(t, weights) > 0
    ]
    sources.sort(key=lambda t: (-_exposure(t, weights), -_hazard_count(t), t["id"]))

    dests = [t for t in tiles.values() if t["kind"] == "destination" and t["id"] not in reserved and _safe(t)]
    dests.sort(key=lambda t: t["id"])
    cover_cap = coverage_cap(tiles_doc)
    per = floor_m2_per_resident()["value"]
    capacity = {}
    for t in dests:
        area = float(t.get("area_ha", 0))
        spare = int(math.floor(density_cap * area)) - round(float(val(t.get("residents")) or 0))
        room = cover_cap * area * 10_000 - float(val(t.get("built_m2")) or 0)
        # coverage does not bound people: enough storeys always fit in any positive room
        capacity[t["id"]] = max(0, spare) if room > 0 else 0
    used: dict[str, int] = {}
    opened_ha = 0.0
    moved_total = 0

    vacated: list[str] = []
    flows: list[dict[str, Any]] = []

    for s in sources:
        people = int(round(s["residents"]))
        if moved_total + people > relocation_cap:
            continue
        sc = val(s.get("centroid"))
        near = sorted(
            (d for d in dests if sc is None or haversine_km(sc, val(d["centroid"])) <= distance_cap),
            key=lambda d: (haversine_km(sc, val(d["centroid"])) if sc else 0.0, d["id"]),
        )
        tentative: list[tuple[str, int, float]] = []
        left = people
        extra_ha = 0.0
        tentative_used: dict[str, int] = {}
        for d in near:
            if left == 0:
                break
            did = d["id"]
            already = used.get(did, 0) + tentative_used.get(did, 0)
            spare = capacity[did] - already
            if spare <= 0:
                continue
            is_new = did not in used and did not in tentative_used
            free_ha = float(d.get("area_ha", 0)) - float(val(d.get("built_m2")) or 0) / 10_000
            if is_new and opened_ha + extra_ha + free_ha > land_cap:
                continue
            take = min(spare, left)
            if is_new:
                extra_ha += free_ha
            tentative_used[did] = tentative_used.get(did, 0) + take
            km = haversine_km(sc, val(d["centroid"])) if sc else 0.0
            tentative.append((did, take, km))
            left -= take
        if left > 0:
            continue  # never a partial move
        for did, take in tentative_used.items():
            used[did] = used.get(did, 0) + take
        opened_ha += extra_ha
        moved_total += people
        vacated.append(s["id"])
        for did, take, km in tentative:
            flows.append({"from": s["id"], "to": did, "people": take, "km": km})

    by_id = {t["id"]: t for t in dests}
    placed = [
        {"tile": did, "residents": n,
         "built_m2": new_home_footprint(n, by_id[did], cover_cap, per)["built_m2"]}
        for did, n in sorted(used.items())
    ]
    plan: dict[str, Any] = {
        "phase": strategy.get("phase"),
        "mayor": strategy.get("mayor"),
        "solver": {"name": "greedy", "seed": seed if seed is not None else strategy.get("seed", 0), "time_limit_s": 0},
        "vacated": vacated,
        "placed": placed,
        "flows": flows,
        "land_use": [],
        "assets": [],
    }
    if strategy.get("rewild_vacated"):
        plan["land_use"] = [{"tile": tid, "to": "native_forest"} for tid in vacated]
    return plan


def place_shelters(plan: dict[str, Any], tiles_doc: dict[str, Any], max_walk_m: float = 500.0,
                   capacity_per_shelter: float | None = None) -> list[dict[str, Any]]:
    """Greedy set cover: shelters on safe destination tiles until every populated tile after the move
    has a shelter within max_walk_m (straight-line, 'computed'). Deterministic by id."""
    tiles = {t["id"]: t for t in tiles_doc["tiles"] if t["kind"] == "source" or not t.get("outside_boundary")}
    vacated = set(plan.get("vacated", []))
    placed = {p["tile"]: p["residents"] for p in plan.get("placed", [])}
    populated = {
        tid: (placed.get(tid, 0) + (0 if tid in vacated else round(t.get("residents", 0))))
        for tid, t in tiles.items()
    }
    populated = {k: v for k, v in populated.items() if v > 0 and val(tiles[k].get("centroid"))}
    candidates = sorted((t for t in tiles.values() if t["kind"] == "destination" and _safe(t)), key=lambda t: t["id"])
    reach = max_walk_m / 1000.0
    uncovered = set(populated)
    shelters: list[dict[str, Any]] = []
    while uncovered and candidates:
        best = None
        best_gain = 0
        for c in candidates:
            cc = val(c["centroid"])
            gain = sum(populated[u] for u in uncovered if haversine_km(cc, val(tiles[u]["centroid"])) <= reach)
            if gain > best_gain:
                best, best_gain = c, gain
        if best is None:
            break
        bc = val(best["centroid"])
        covered = {u for u in uncovered if haversine_km(bc, val(tiles[u]["centroid"])) <= reach}
        # capacity is a cited design constant when given; otherwise it is NOT claimed (0), and the
        # residents within walking distance are reported separately as "within_reach"
        cap = min(best_gain, capacity_per_shelter) if capacity_per_shelter else 0
        shelters.append({"type": "shelter", "tile": best["id"], "capacity": cap, "within_reach": best_gain, "mw": 0.0})
        uncovered -= covered
        candidates = [c for c in candidates if c["id"] != best["id"]]
    return shelters


def place_solar(plan: dict[str, Any], tiles_doc: dict[str, Any], target_mw: float, mw_per_ha: float,
                max_green_share: float = 0.25) -> list[dict[str, Any]]:
    """Solar on safe, unused destination tiles with the best solar_pvout until target_mw, skipping tiles
    whose green cover exceeds max_green_share of their area (keeps land green; Sustainable).
    mw_per_ha is a cited design density; MW is 'computed' (design capacity), yield uses solar_pvout."""
    tiles = {t["id"]: t for t in tiles_doc["tiles"] if t["kind"] == "source" or not t.get("outside_boundary")}
    used = {p["tile"] for p in plan.get("placed", [])}
    used |= {a["tile"] for a in plan.get("assets", [])}
    cands = [
        t for t in tiles.values()
        if t["kind"] == "destination" and t["id"] not in used and _safe(t)
        and (val(t.get("green_ha")) or 0) <= max_green_share * float(t.get("area_ha", 0) or 0)
        and val(t.get("solar_pvout")) is not None
    ]
    cands.sort(key=lambda t: (-float(val(t["solar_pvout"])), t["id"]))
    out: list[dict[str, Any]] = []
    total = 0.0
    for t in cands:
        if total >= target_mw:
            break
        mw = min(mw_per_ha * float(t.get("area_ha", 0)), target_mw - total)
        if mw <= 0:
            continue
        out.append({"type": "solar", "tile": t["id"], "capacity": 0, "mw": mw})
        total += mw
    return out


def place_wind(plan: dict[str, Any], tiles_doc: dict[str, Any], target_mw: float, mw_per_ha: float,
               min_power_w_m2: float = 0.0) -> list[dict[str, Any]]:
    """Wind on safe, unused destination tiles with the highest wind_power_100m (W/m², receipted grid)
    until target_mw. mw_per_ha and min_power_w_m2 are cited design constants; MW is 'computed'."""
    tiles = {t["id"]: t for t in tiles_doc["tiles"] if t["kind"] == "source" or not t.get("outside_boundary")}
    used = {p["tile"] for p in plan.get("placed", [])} | {a["tile"] for a in plan.get("assets", [])}
    cands = [
        t for t in tiles.values()
        if t["kind"] == "destination" and t["id"] not in used and _safe(t)
        and val(t.get("wind_power_100m")) is not None and float(val(t["wind_power_100m"])) >= min_power_w_m2
    ]
    cands.sort(key=lambda t: (-float(val(t["wind_power_100m"])), t["id"]))
    out: list[dict[str, Any]] = []
    total = 0.0
    for t in cands:
        if total >= target_mw:
            break
        mw = min(mw_per_ha * float(t.get("area_ha", 0)), target_mw - total)
        if mw > 0:
            out.append({"type": "wind", "tile": t["id"], "capacity": 0, "mw": mw})
            total += mw
    return out


def residents_after(plan: dict[str, Any], tiles_doc: dict[str, Any]) -> dict[str, int]:
    """Residents per tile after the move: kept source residents + placed residents. Destination tiles'
    existing residents are already inside the source tiles, so they are not added again."""
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    vacated = set(plan.get("vacated", []))
    out = {tid: round(t.get("residents", 0)) for tid, t in tiles.items()
           if t["kind"] == "source" and tid not in vacated and round(t.get("residents", 0)) > 0}
    for p in plan.get("placed", []):
        out[p["tile"]] = out.get(p["tile"], 0) + p["residents"]
    return out


def place_transit(plan: dict[str, Any], tiles_doc: dict[str, Any], walk_m: float) -> list[dict[str, Any]]:
    """Tram stops where people live after the move (brief: "transit and roads where people actually live").
    Greedy cover: stops on populated tiles until every populated tile is within walk_m of a stop.
    walk_m is a cited constant. Stops on safe tiles are preferred at equal gain."""
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    pop = {k: v for k, v in residents_after(plan, tiles_doc).items() if val(tiles[k].get("centroid"))}
    reach = walk_m / 1000.0
    uncovered = set(pop)
    stops: list[dict[str, Any]] = []
    cands = sorted(pop)
    while uncovered:
        best, best_gain = None, 0
        for c in cands:
            cc = val(tiles[c]["centroid"])
            gain = sum(pop[u] for u in uncovered if haversine_km(cc, val(tiles[u]["centroid"])) <= reach)
            if gain > best_gain or (gain == best_gain and best is not None and _safe(tiles[c]) and not _safe(tiles[best])):
                best, best_gain = c, gain
        if best is None or best_gain == 0:
            break
        bc = val(tiles[best]["centroid"])
        uncovered -= {u for u in uncovered if haversine_km(bc, val(tiles[u]["centroid"])) <= reach}
        stops.append({"type": "tram_stop", "tile": best, "capacity": best_gain, "mw": 0.0})
        cands.remove(best)
    return stops


def coverage_share(plan: dict[str, Any], tiles_doc: dict[str, Any], asset_type: str, walk_m: float) -> dict[str, Any]:
    """Share of residents (after the move) within walk_m of an asset of asset_type. Source 'computed'."""
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    pop = {k: v for k, v in residents_after(plan, tiles_doc).items() if val(tiles[k].get("centroid"))}
    sites = [val(tiles[a["tile"]]["centroid"]) for a in plan.get("assets", []) if a["type"] == asset_type
             and val(tiles.get(a["tile"], {}).get("centroid"))]
    reach = walk_m / 1000.0
    total = sum(pop.values())
    near = sum(v for k, v in pop.items() if any(haversine_km(val(tiles[k]["centroid"]), s) <= reach for s in sites))
    return {"value": (near / total) if total else 0.0, "source": "computed",
            "formula": f"residents within {walk_m:g} m of a {asset_type} / residents after the move"}


def place_rooftop_solar(plan: dict[str, Any], tiles_doc: dict[str, Any], roof_share: float, kwp_per_m2: float,
                        target_mwh_per_year: float | None = None) -> list[dict[str, Any]]:
    """Rooftop solar on buildings where people live after the move (no land taken; keeps tiles green).
    Capacity per tile = built_m2 (read_sites receipt for kept source tiles; placed built_m2 for new blocks)
    × roof_share × kwp_per_m2 / 1000. roof_share and kwp_per_m2 are cited design constants; MW is 'computed'.
    Yield uses the tile's solar_pvout (receipted grid)."""
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    vacated = set(plan.get("vacated", []))
    built: dict[str, float] = {
        tid: float(t.get("built_m2", 0) or 0) for tid, t in tiles.items()
        if t["kind"] == "source" and tid not in vacated and float(t.get("built_m2", 0) or 0) > 0
    }
    for p in plan.get("placed", []):
        built[p["tile"]] = built.get(p["tile"], 0.0) + float(p.get("built_m2", 0) or 0)
    # Best yield first; stop once the yearly energy target is met (energy = MW·1000·pvout·365 / 1000 MWh).
    order = sorted(built, key=lambda tid: (-(val(tiles[tid].get("solar_pvout")) or 0), tid))
    out, energy = [], 0.0
    for tid in order:
        if target_mwh_per_year is not None and energy >= target_mwh_per_year:
            break
        pv = val(tiles[tid].get("solar_pvout"))
        mw = built[tid] * roof_share * kwp_per_m2 / 1000.0
        if mw <= 0 or pv is None:
            continue
        mwh = mw * float(pv) * 365.0
        if target_mwh_per_year is not None and energy + mwh > target_mwh_per_year:
            frac = (target_mwh_per_year - energy) / mwh
            mw, mwh = mw * frac, mwh * frac
        out.append({"type": "rooftop_solar", "tile": tid, "capacity": 0, "mw": mw, "mwh_per_year": mwh,
                    "pvout": pv})
        energy += mwh
    return out
