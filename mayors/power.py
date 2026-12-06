"""Clean power and asset receipts for a final hybrid plan (deterministic, no LLM, no MCP).

Solar and wind go on safe destination tiles left unused by housing (engine.solver), at the cited
densities in data/derived/power_inputs.json, each targeting demand_mw of capacity. Rooftop solar
(engine.power) then fills the energy gap left after wind and uses no land; the scoreboard fields
come from engine.power.power_summary (energy: clean_mwh_per_year vs demand_mwh_per_year).
Receipts: engine.receipts.apply_receipt against the saved read_sites replies listed in
mayors/asset_receipts.json (plus power's own); a failing asset is listed, never hidden.
"""

from __future__ import annotations

from pathlib import Path

from engine.io import read_json
from engine.power import add_rooftop_solar, power_summary
from engine.receipts import apply_receipt
from engine.solver import place_solar, place_wind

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
    fields: engine.power.power_summary, land_split, asset_receipts."""
    pin = read_json(root / "data/derived/power_inputs.json")
    demand = pin["demand_mw"]["value"]
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    solar = place_solar(plan, tiles_doc, demand, pin["solar_density"]["mw_per_ha"])
    plan["assets"] += solar
    wind = place_wind(plan, tiles_doc, demand, pin["wind_density"]["mw_per_ha"])
    plan["assets"] += wind
    add_rooftop_solar(plan, tiles_doc)

    def ha(ids: set[str]) -> float:
        return round(sum(float(tiles[t]["area_ha"]) for t in ids), 2)

    housing = {p["tile"] for p in plan["placed"]}
    replies = [read_json(root / f"data/raw/replies/{c}.json") for c in receipt_ids(root)]
    failures = apply_receipt(plan, replies)
    return {
        **power_summary(plan, tiles_doc),
        "land_split": {"housing_ha": ha(housing), "solar_ha": ha({a["tile"] for a in solar}),
                       "wind_ha": ha({a["tile"] for a in wind}), "safe_land_ha": SAFE_HA,
                       "source": "computed", "formula": "sum of tile area_ha by use"},
        "asset_receipts": {"read_sites": receipt_ids(root), "failures": failures,
                           "receipted": sum(1 for a in plan["assets"] if a.get("call_id")),
                           "assets": len(plan["assets"])},
    }
