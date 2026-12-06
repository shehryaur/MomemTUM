"""Plan metrics for the scoreboard (Sustainable + Smart): green land, biomass, shelter and transit
coverage. Every value says its source. Today's green and biomass are receipts (check_city); changes
are "computed" from tile fields (local-grid, with call_id) and the plan.

  green_ha_after  = today − green lost under new homes (placed built_m2 footprint, capped at the
                    tile's green) + green gained by rewilding vacated tiles (vacated tile area − its green;
                    design assumption, never shown as measured)
  biomass_t_after = today − biomass lost, pro rata to green lost on each destination tile.
                    No growth is claimed for rewilded land (no cited growth rate).
"""
from __future__ import annotations

from typing import Any

from engine.solver import coverage_share, val

# Land uses that count as regained green. A firebreak is cleared land, so it never counts.
REWILDED_USES = ("native_forest", "park")


def plan_metrics(plan: dict[str, Any], tiles_doc: dict[str, Any], today_green_ha: float, today_biomass_t: float,
                 shelter_walk_m: float, transit_walk_m: float) -> dict[str, Any]:
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    lost_ha = lost_t = 0.0
    for p in plan.get("placed", []):
        t = tiles[p["tile"]]
        green = float(val(t.get("green_ha")) or 0)
        lost = min(green, float(p.get("built_m2", 0) or 0) / 10_000.0)
        lost_ha += lost
        bio = float(val(t.get("biomass_t")) or 0)
        lost_t += bio * (lost / green) if green > 0 else 0.0
    rewilded = {x["tile"] for x in plan.get("land_use", []) if x.get("to") in REWILDED_USES}
    gained_ha = sum(max(0.0, float(tiles[tid].get("area_ha", 0) or 0) - float(val(tiles[tid].get("green_ha")) or 0))
                    for tid in rewilded if tid in tiles)
    assets = plan.get("assets", [])
    return {
        "green_ha": {"today": today_green_ha, "after": round(today_green_ha - lost_ha + gained_ha, 1),
                     "lost_under_homes": round(lost_ha, 1), "gained_by_rewilding": round(gained_ha, 1),
                     "source": "today: check_city receipt; changes: computed (rewilding is a design assumption)"},
        "biomass_t": {"today": today_biomass_t, "after": round(today_biomass_t - lost_t),
                      "lost": round(lost_t), "source": "today: check_city receipt; loss: computed pro rata; no growth claimed"},
        "shelter_coverage": coverage_share(plan, tiles_doc, "shelter", shelter_walk_m)
        if any(a["type"] == "shelter" for a in assets) else {"value": 0.0, "source": "computed", "formula": "no shelters"},
        "transit_coverage": coverage_share(plan, tiles_doc, "tram_stop", transit_walk_m)
        if any(a["type"] == "tram_stop" for a in assets) else {"value": 0.0, "source": "computed", "formula": "no tram stops"},
        "counts": {k: sum(1 for a in assets if a["type"] == k) for k in sorted({a["type"] for a in assets})},
    }
