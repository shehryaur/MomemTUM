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

CURTAILED = {
    "value_mwh": 5_642_000, "year": 2024,
    "source": "Ember (2025), Reducing curtailment in Chile key to unlocking the full potential of "
              "renewable energy",
    "url": "https://ember-energy.org/latest-insights/reducing-curtailment-in-chile-key-to-unlock-the-"
           "full-potential-of-renewable-energy/",
    "quote": "5,642 GWh of solar and wind energy were curtailed in 2024",
}

ROOT = Path(__file__).resolve().parent.parent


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

    summary = power_summary(plan, tiles_doc)
    balance = close_gap(plan, summary)
    replies = [read_json(root / f"data/raw/replies/{c}.json") for c in receipt_ids(root)]
    failures = apply_receipt(plan, replies, tiles_doc)
    safe_ha = read_json(root / "data/derived/brief_inputs.json")["city"]["safe_land_ha"]["value"]
    return {
        **summary,
        **balance,
        "land_split": land_split(plan, tiles_doc, solar=solar, wind=wind),
        "asset_receipts": {"read_sites": receipt_ids(root), "failures": failures,
                           "receipted": sum(1 for a in plan["assets"] if a.get("call_id")),
                           "assets": len(plan["assets"]),
                           "assets_scope": "assets placed up to power_up; tram stops are added "
                                           "afterwards by scoring/adopt.py and are not counted here"},
    }


def land_split(plan: dict, tiles_doc: dict, solar: list | None = None, wind: list | None = None) -> dict:
    """Hectares by use, from tile areas: housing (placed tiles), solar and wind (asset tiles),
    against the receipted safe land. solar/wind default to the plan's solar/wind assets."""
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}

    def ha(ids: set[str]) -> float:
        return round(sum(float(tiles[t]["area_ha"]) for t in ids), 2)

    solar = solar if solar is not None else [a for a in plan.get("assets", []) if a["type"] == "solar"]
    wind = wind if wind is not None else [a for a in plan.get("assets", []) if a["type"] == "wind"]
    safe_ha = read_json(ROOT / "data/derived/brief_inputs.json")["city"]["safe_land_ha"]["value"]
    return {"housing_ha": ha({p["tile"] for p in plan["placed"]}), "solar_ha": ha({a["tile"] for a in solar}),
            "wind_ha": ha({a["tile"] for a in wind}), "safe_land_ha": safe_ha,
            "source": "computed", "formula": "sum of tile area_ha by use"}


def close_gap(plan: dict, summary: dict) -> dict:
    """The safe land is almost all green, so local roofs and wind cannot meet the hot-year demand.
    The rest is contracted from Chile's own curtailed solar and wind (a design choice, cited), and
    batteries cover the evening peak that wind alone misses. Adds a storage asset to plan."""
    demand = summary["demand_mwh_per_year"]["value"]
    local = summary["clean_mwh_per_year"]["value"]
    contracted = max(demand - local, 0)
    st = summary["storage"]
    out = {
        "contracted_clean_mwh_per_year": {
            "value": contracted, "source": "computed",
            "formula": "demand_mwh_per_year - clean_mwh_per_year (local); bought from Chile's "
                       "curtailed solar and wind over the national grid",
            "share_of_curtailed": round(contracted / CURTAILED["value_mwh"], 3),
            "assumption": "the city can buy this much of Chile's curtailed energy, in the hours it "
                          "needs it: purchase availability is not shown by the source",
            "citation": CURTAILED},
        "clean_share_local": summary["clean_share_of_demand"],
        "clean_share_total": {"value": 1.0 if contracted <= CURTAILED["value_mwh"] else
                              round((local + CURTAILED["value_mwh"]) / demand, 3),
                              "source": "computed",
                              "formula": "(local + contracted) / demand, contracted <= curtailed",
                              "assumption": "1.0 holds only if the contracted energy can be bought "
                                            "when needed; purchase availability is not shown"},
    }
    if st["mw"] > 0:
        home = max(plan["placed"], key=lambda p: (p["residents"], p["tile"]))["tile"]
        plan["assets"].append({"type": "storage", "tile": home, "capacity": 0,
                               "mw": st["mw"], "mwh": st["mwh"]})
        out["peak_covered"] = True
        out["peak_covered_by"] = (f"wind {summary['clean_mw']['by_type']['wind']} MW + battery "
                                  f"{st['mw']} MW / {st['mwh']} MWh at {home}, charged from "
                                  "midday solar and contracted supply")
        out["peak_covered_assumption"] = (
            "assumption: wind counted at its nameplate MW at the evening peak (not its output at "
            "capacity factor) and solar counted as 0 MW at peak (engine.power.SOLAR_AT_PEAK)")
    return out
