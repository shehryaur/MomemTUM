"""Score a plan against today from receipted tiles.

after(h) = today(h) - sum(vacated tile in_zone(h)) + sum(placed x zone_share(h))
for residents and built_m2. in_zone values are read_sites polygon totals; zone_share is an
area share, so placed people count in a zone by the share of the tile inside it. Every
number comes from tiles.json (read_sites call_ids) or the check_city baseline.

Usage: python scoring/score.py tiles.json plan.json data/raw/replies/533b3725f338e2f4.json
"""

import json
import sys

MOVABLE = ("landslide", "wildfire", "flood_river", "flood_coast")
HAZARDS = MOVABLE  # tiles.json carries only these (engine/locks.py). The quake zone is the
# whole city, so moving people inside it never changes quake exposure; it is reported, not scored.
KEYS = ("residents", "built_m2")


class LockError(ValueError):
    """A plan breaks a hackathon lock; the plan would score 0."""


def check_locks(tiles: dict, plan: dict) -> None:
    vacated = plan.get("vacated", [])
    placed = plan.get("placed", [])
    if len(set(vacated)) != len(vacated):
        raise LockError("a tile is vacated twice")
    for tid in vacated:
        if tid not in tiles:
            raise LockError(f"vacated tile {tid} is not in tiles.json")
    for p in placed:
        t = tiles.get(p["tile"])
        if t is None:
            raise LockError(f"placed tile {p['tile']} is not in tiles.json")
        if t.get("outside_boundary"):
            raise LockError(f"placed tile {p['tile']} is outside the boundary")
        if p["tile"] in vacated:
            raise LockError(f"placed tile {p['tile']} is also vacated")
        for h in MOVABLE:
            if t["in_zone"][h]["zone_share"] > 0:
                raise LockError(f"placed tile {p['tile']} is in the {h} zone")
        if (t.get("liquefaction") or {}).get("zone_share", 0) > 0:
            raise LockError(f"placed tile {p['tile']} is in the liquefaction zone (quake is scored through it)")
    # quake is scored through liquefaction: no measure, asset or land use on liquefaction ground either
    for a in plan.get("assets", []) + [{"type": "land_use", "tile": x["tile"]} for x in plan.get("land_use", [])]:
        if a.get("type") in ("rooftop_solar",):
            continue
        t = tiles.get(a["tile"])
        if t is not None and (t.get("liquefaction") or {}).get("zone_share", 0) > 0 and a.get("type") != "land_use":
            raise LockError(f"{a['type']} on {a['tile']} sits in the liquefaction zone")
    # same rounding as engine/locks.py: each vacated tile moves round(residents) whole people
    moved = sum(round(tiles[t]["residents"]) for t in vacated)
    housed = sum(p["residents"] for p in placed)
    if moved != housed:
        raise LockError(f"everyone stays: {moved} moved but {housed} housed")


def score(tiles: dict, plan: dict, today: dict) -> dict:
    """today: {"call_id", "residents": {h: n}, "built_m2": {h: n}} from check_city."""
    check_locks(tiles, plan)
    vac = [tiles[t] for t in plan.get("vacated", [])]
    placed = plan.get("placed", [])
    after = {}
    for key in KEYS:
        after[key] = {}
        for h in HAZARDS:
            out = sum(t["in_zone"][h][key] for t in vac)
            back = sum(p[key] * tiles[p["tile"]]["in_zone"][h]["zone_share"] for p in placed)
            after[key][h] = round(today[key][h] - out + back)
    # fifth scored line: liquefaction (today 0 per check_city); placed people count by the tile's share
    liq_today = round(today.get("liquefaction", {}).get("residents", 0))
    liq_out = sum((t.get("liquefaction") or {}).get("residents", 0) for t in vac)
    liq_back = sum(p["residents"] * (tiles[p["tile"]].get("liquefaction") or {}).get("zone_share", 0) for p in placed)
    after["residents"]["liquefaction"] = round(liq_today - liq_out + liq_back)
    receipts = sorted({today["call_id"], *(t["call_id"] for t in vac),
                       *(tiles[p["tile"]]["call_id"] for p in placed)})
    return {
        "phase": plan.get("phase"),
        "mayor": plan.get("mayor"),
        "today": {**{h: round(today["residents"][h]) for h in HAZARDS}, "liquefaction": liq_today},
        "after": after["residents"],
        "today_built": {h: round(today["built_m2"][h]) for h in HAZARDS},
        "after_built": after["built_m2"],
        "people_moved": sum(round(t["residents"]) for t in vac),
        "safe_ha_used": round(sum(tiles[p["tile"]]["area_ha"] for p in placed), 2),
        "locks_ok": True,
        "receipts": receipts,
    }


def load_tiles(path: str) -> dict:
    with open(path) as f:
        return {t["id"]: t for t in json.load(f)["tiles"]}


def today_from_check_city(path: str) -> dict:
    """today.json from a saved check_city reply (residents and built_m2 in zone per hazard)."""
    with open(path) as f:
        reply = json.load(f)
    hz = {h["layer"]: h for h in reply["payload"]["hazards"]}
    out = {"call_id": reply["call_id"],
           "residents": {h: hz[h]["residents_in_zone"] for h in HAZARDS},
           "built_m2": {h: hz[h]["built_m2_in_zone"] for h in HAZARDS}}
    if "liquefaction" in hz:
        out["liquefaction"] = {"residents": hz["liquefaction"]["residents_in_zone"],
                               "built_m2": hz["liquefaction"]["built_m2_in_zone"]}
    return out


def main(argv: list[str]) -> None:
    tiles = load_tiles(argv[1])
    with open(argv[2]) as f:
        plan = json.load(f)
    today = today_from_check_city(argv[3])
    json.dump(score(tiles, plan, today), sys.stdout, sort_keys=True, indent=1)
    print()


if __name__ == "__main__":
    main(sys.argv)
