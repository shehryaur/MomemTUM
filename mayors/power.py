"""Clean power and asset receipts for a final hybrid plan (deterministic, no LLM, no MCP).

Solar and wind go on safe destination tiles left unused by housing (engine.solver), at the cited
densities in data/derived/power_inputs.json, each targeting demand_mw of capacity. Delivered
output: solar = capacity x the tile's solar_pvout (kWh/kWp/day) / 24; wind has no cited power
curve or capacity factor, so its delivered output is not computed and the gap says so.
Receipts: engine.receipts.apply_receipt against the saved read_sites replies listed in
mayors/asset_receipts.json (plus power's own); a failing asset is listed, never hidden.
"""

from __future__ import annotations

from pathlib import Path

from engine.io import read_json
from engine.receipts import apply_receipt
from engine.solver import place_solar, place_wind, val

ROOT = Path(__file__).resolve().parent.parent
SAFE_HA = 3561


def receipt_ids(root: Path) -> list[str]:
    ids = list(read_json(root / "data/derived/power_inputs.json")["asset_receipts"]["read_sites"])
    extra = root / "mayors/asset_receipts.json"
    if extra.exists():
        ids += read_json(extra)["read_sites"]
    return ids


def power_up(plan: dict, tiles_doc: dict, root: Path = ROOT) -> dict:
    """Adds solar and wind assets to plan in place, receipts every asset, returns scoreboard
    fields: demand_mw, clean_mw, land_split, asset_receipts."""
    pin = read_json(root / "data/derived/power_inputs.json")
    demand = pin["demand_mw"]["value"]
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    solar = place_solar(plan, tiles_doc, demand, pin["solar_density"]["mw_per_ha"])
    plan["assets"] += solar
    wind = place_wind(plan, tiles_doc, demand, pin["wind_density"]["mw_per_ha"])
    plan["assets"] += wind
    solar_cap = sum(a["mw"] for a in solar)
    solar_avg = sum(a["mw"] * float(val(tiles[a["tile"]]["solar_pvout"])) / 24 for a in solar)
    wind_cap = sum(a["mw"] for a in wind)

    def ha(ids: set[str]) -> float:
        return round(sum(float(tiles[t]["area_ha"]) for t in ids), 2)

    housing = {p["tile"] for p in plan["placed"]}
    replies = [read_json(root / f"data/raw/replies/{c}.json") for c in receipt_ids(root)]
    failures = apply_receipt(plan, replies)
    return {
        "demand_mw": pin["demand_mw"],
        "clean_mw": {
            "solar_capacity_mw": round(solar_cap, 2),
            "solar_avg_mw": round(solar_avg, 2),
            "wind_capacity_mw": round(wind_cap, 2),
            "wind_avg_mw": None,
            "delivered_known_mw": round(solar_avg, 2),
            "gap_vs_demand_mw": round(demand - solar_avg, 2),
            "source": "computed",
            "formula": "solar: capacity x solar_pvout / 24; wind: capacity only",
            "note": "wind delivered output not computed: no cited power curve or capacity "
                    "factor, so the gap counts solar only",
        },
        "land_split": {"housing_ha": ha(housing), "solar_ha": ha({a["tile"] for a in solar}),
                       "wind_ha": ha({a["tile"] for a in wind}), "safe_land_ha": SAFE_HA,
                       "source": "computed", "formula": "sum of tile area_ha by use"},
        "asset_receipts": {"read_sites": receipt_ids(root), "failures": failures,
                           "receipted": sum(1 for a in plan["assets"] if a.get("call_id")),
                           "assets": len(plan["assets"])},
    }
