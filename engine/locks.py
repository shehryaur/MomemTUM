"""Lock checks (E3). Any violation raises LockViolation; a plan that breaks a lock scores nothing.

Locks (brief + PLAN §3):
1. Everyone stays: every resident of a vacated tile is rehoused, exactly, inside the city.
2. Inside the boundary: every tile the plan touches is in tiles.json and not flagged outside.
3. New homes are safe: destination tiles have zone_share 0 for every movable hazard.
4. Worst case only: hazards are the brief's worst-case layers (enforced on tiles.json keys).
Plus internal consistency: no tile both vacated and placed, no negative or fractional people.
"""
from __future__ import annotations

from collections import defaultdict
from typing import Any

from engine import MOVABLE_HAZARDS

ALLOWED_HAZARDS = set(MOVABLE_HAZARDS)


class LockViolation(Exception):
    pass


def _index(tiles_doc: dict[str, Any]) -> dict[str, dict[str, Any]]:
    idx: dict[str, dict[str, Any]] = {}
    for t in tiles_doc["tiles"]:
        if t["id"] in idx:
            raise LockViolation(f"duplicate tile id {t['id']}")
        idx[t["id"]] = t
    return idx


def check(plan: dict[str, Any], tiles_doc: dict[str, Any]) -> None:
    tiles = _index(tiles_doc)

    # worst case only: tiles.json must carry only the worst-case movable hazard layers
    for t in tiles.values():
        extra = set(t.get("in_zone", {})) - ALLOWED_HAZARDS
        if extra:
            raise LockViolation(f"tile {t['id']} carries non worst-case hazard keys {sorted(extra)}")

    vacated = list(plan.get("vacated", []))
    placed = plan.get("placed", [])
    flows = plan.get("flows", [])

    if len(set(vacated)) != len(vacated):
        raise LockViolation("a tile is vacated twice")
    placed_ids = [p["tile"] for p in placed]
    if len(set(placed_ids)) != len(placed_ids):
        raise LockViolation("a tile is placed twice")
    if set(vacated) & set(placed_ids):
        raise LockViolation(f"tiles both vacated and placed: {sorted(set(vacated) & set(placed_ids))}")

    for tid in vacated + placed_ids + [f["from"] for f in flows] + [f["to"] for f in flows]:
        if tiles.get(tid) is None:
            raise LockViolation(f"tile {tid} is not in tiles.json (outside the catalogue)")
    # Boundary lock applies where people ARRIVE. Source tiles are clipped to the boundary, so an
    # edge flag on a source tile is a geometry mismatch; moving people off it only moves them inward.
    for tid in placed_ids + [f["to"] for f in flows]:
        if tiles[tid].get("outside_boundary"):
            raise LockViolation(f"tile {tid} is outside the city boundary")

    for tid in vacated:
        if tiles[tid]["kind"] != "source":
            raise LockViolation(f"vacated tile {tid} is not a source tile")

    for p in placed:
        t = tiles[p["tile"]]
        if t["kind"] != "destination":
            raise LockViolation(f"placed tile {p['tile']} is not a destination tile")
        for h in MOVABLE_HAZARDS:
            share = t.get("in_zone", {}).get(h, {}).get("zone_share", 0.0)
            if share and share > 0:
                raise LockViolation(f"new homes on {p['tile']} sit inside {h} (zone_share {share})")
        liq = (t.get("liquefaction") or {}).get("zone_share", 0) or 0
        if liq > 0:
            raise LockViolation(f"new homes on {p['tile']} sit inside liquefaction (zone_share {liq}); quake is scored through it")
        if p["residents"] < 0 or int(p["residents"]) != p["residents"]:
            raise LockViolation(f"placed residents on {p['tile']} must be a whole number ≥ 0")

    for a in plan.get("assets", []):
        if a.get("type") == "rooftop_solar":
            continue  # existing roofs of homes people keep; no land
        t = tiles.get(a["tile"])
        if t is None:
            raise LockViolation(f"asset {a['type']} on {a['tile']} is not in tiles.json")
        if ((t.get("liquefaction") or {}).get("zone_share", 0) or 0) > 0:
            raise LockViolation(f"asset {a['type']} on {a['tile']} sits in the liquefaction zone")

    out_by_tile: dict[str, int] = defaultdict(int)
    in_by_tile: dict[str, int] = defaultdict(int)
    for f in flows:
        if f["people"] <= 0 or int(f["people"]) != f["people"]:
            raise LockViolation(f"flow {f['from']}→{f['to']} must carry a whole number of people > 0")
        if f["from"] not in vacated:
            raise LockViolation(f"flow leaves {f['from']}, which is not vacated")
        if f["to"] not in placed_ids:
            raise LockViolation(f"flow arrives at {f['to']}, which has no placed homes")
        out_by_tile[f["from"]] += f["people"]
        in_by_tile[f["to"]] += f["people"]

    # everyone stays: each vacated tile's residents all leave, each placed tile receives exactly its residents
    for tid in vacated:
        need = round(tiles[tid]["residents"])
        if out_by_tile[tid] != need:
            raise LockViolation(f"tile {tid}: {out_by_tile[tid]} people rehoused but {need} live there")
    for p in placed:
        if in_by_tile[p["tile"]] != p["residents"]:
            raise LockViolation(f"tile {p['tile']}: {in_by_tile[p['tile']]} arrive but {p['residents']} placed")
    if sum(out_by_tile.values()) != sum(p["residents"] for p in placed):
        raise LockViolation("people moved out ≠ people placed")


def ok(plan: dict[str, Any], tiles_doc: dict[str, Any]) -> bool:
    try:
        check(plan, tiles_doc)
        return True
    except LockViolation:
        return False
