"""Power demand and clean supply for Valparaíso (committed script step; no LLM numbers).

demand_mw = residents x per-capita electricity (kWh/yr) / 8760 h. Cooling degree-days come from
read_sites fb3dff302f27c355 and are recorded; no cooling uplift is applied because the per-capita figure
is the national average, which already includes cooling load.
Supply: engine.solver.place_solar then place_wind with cited MW-per-ha densities, on a plan.
Usage: python data/build_power_inputs.py [PLAN]  (adds solar/wind assets to PLAN if given)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from engine.solver import place_solar, place_wind, val

TILES = "data/derived/tiles.json"
OUT = "data/derived/power_inputs.json"
CDD_REPLY = "data/raw/replies/fb3dff302f27c355.json"
ACRE_HA = 0.404686

PER_CAPITA = {
    "value": 4322.993, "unit": "kWh per person per year", "year": 2023,
    "source": "World Bank WDI EG.USE.ELEC.KH.PC (IEA statistics), Chile",
    "url": "https://www.ceicdata.com/en/chile/environmental-energy-production-and-consumption",
    "quote": "Electric Power Consumption per capita was reported at 4,322.993 kWh in 2023",
}
SOLAR_DENSITY = {
    "acres_per_mwac": 8.9, "source": "NREL/TP-6A20-56290 (Ong et al. 2013), total-area capacity-weighted avg",
    "url": "https://www.osti.gov/biblio/1086349",
}
WIND_DENSITY = {
    "mw_per_km2": 3.0, "source": "NREL/TP-6A2-45834 (Denholm et al. 2009), Conclusions",
    "url": "https://www.osti.gov/biblio/964608",
    "quote": "average value for the total project area was about 34 ± 22 hectares/MW",
}


def solar_mw_per_ha() -> float:
    return 1.0 / (SOLAR_DENSITY["acres_per_mwac"] * ACRE_HA)


def wind_mw_per_ha() -> float:
    return WIND_DENSITY["mw_per_km2"] / 100.0


def demand(tiles_doc: dict) -> dict:
    residents = sum(t.get("residents", 0) for t in tiles_doc["tiles"] if t["kind"] == "source")
    mw = residents * PER_CAPITA["value"] / 8760.0 / 1000.0
    return {"value": round(mw, 1), "source": "computed", "residents": round(residents),
            "formula": "residents x kWh/person/yr / 8760 / 1000"}


def supply(plan: dict, tiles_doc: dict, target_mw: float) -> list[dict]:
    """Solar first (pvout yield), then wind for the rest of the design-capacity target."""
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    pvout_mean = sum(val(t["solar_pvout"]) for t in tiles.values() if t["kind"] == "destination"
                     and val(t.get("solar_pvout")) is not None)
    n = sum(1 for t in tiles.values() if t["kind"] == "destination" and val(t.get("solar_pvout")) is not None)
    solar_cap_target = target_mw * 24.0 / (pvout_mean / n)  # kWh/kWp/day -> capacity for average load
    solar = place_solar(plan, tiles_doc, solar_cap_target, solar_mw_per_ha())
    for a in solar:
        a["yield_call_id"] = tiles[a["tile"]]["solar_pvout"]["call_id"]
    plan = {**plan, "assets": plan.get("assets", []) + solar}
    solar_avg = sum(a["mw"] * val(tiles[a["tile"]]["solar_pvout"]) / 24.0 for a in solar)
    rest = max(target_mw - solar_avg, 0.0)
    wind = place_wind(plan, tiles_doc, rest, wind_mw_per_ha()) if rest > 0 else []
    for a in wind:
        a["yield_call_id"] = tiles[a["tile"]]["wind_power_100m"]["call_id"]
    return solar + wind


def build(tiles_doc: dict, plan: dict | None) -> dict:
    cdd = json.loads(Path(CDD_REPLY).read_text())["payload"]["sites"][0]["values"]["cooling_degree_days"]
    d = demand(tiles_doc)
    out = {"per_capita_kwh": PER_CAPITA, "solar_density": {**SOLAR_DENSITY, "mw_per_ha": solar_mw_per_ha()},
           "wind_density": {**WIND_DENSITY, "mw_per_ha": wind_mw_per_ha()},
           "cooling_degree_days": {"mean": cdd["mean"], "max": cdd["max"], "call_id": "fb3dff302f27c355",
                                   "uplift": 0.0, "note": "national per-capita figure already includes cooling"},
           "demand_mw": d}
    if plan is not None:
        tiles = {t["id"]: t for t in tiles_doc["tiles"]}
        assets = supply(plan, tiles_doc, d["value"])
        solar = [a for a in assets if a["type"] == "solar"]
        wind = [a for a in assets if a["type"] == "wind"]
        solar_avg = sum(a["mw"] * val(tiles[a["tile"]]["solar_pvout"]) / 24.0 for a in solar)
        out["clean_mw"] = {
            "solar_capacity_mw": round(sum(a["mw"] for a in solar), 1),
            "solar_avg_mw": {"value": round(solar_avg, 1), "source": "computed",
                             "formula": "capacity x solar_pvout (kWh/kWp/day) / 24",
                             "call_id": solar[0]["yield_call_id"] if solar else None},
            "wind_capacity_mw": round(sum(a["mw"] for a in wind), 1),
            "wind_note": "wind average output not computed: no cited power curve; capacity only",
            "value": round(sum(a["mw"] for a in assets), 1), "source": "computed",
            "formula": "design capacity, solar + wind",
        }
        plan["assets"] = plan.get("assets", []) + assets
    return out


if __name__ == "__main__":
    tiles_doc = json.loads(Path(TILES).read_text())
    plan_path = sys.argv[1] if len(sys.argv) > 1 else None
    plan = json.loads(Path(plan_path).read_text()) if plan_path else None
    out = build(tiles_doc, plan)
    if plan_path:
        out["plan"] = plan_path
        Path(plan_path).write_text(json.dumps(plan, indent=1, sort_keys=True))
    Path(OUT).write_text(json.dumps(out, indent=1, ensure_ascii=False))
    print(json.dumps({k: out[k] for k in ("demand_mw", "clean_mw") if k in out}, indent=1))
