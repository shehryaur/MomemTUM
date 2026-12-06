"""Power: demand (with a hot-year cooling increment and a peak), clean supply energy, and storage.

Every constant is cited below; every output is 'computed' from tile receipts and these constants.
power_summary(plan, tiles_doc) is the helper that fills a scoreboard's power fields.
add_rooftop_solar(plan, tiles_doc) adds rooftop solar sized to the energy gap left after wind.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from engine.solver import place_rooftop_solar, val

CDD_REPLY = Path(__file__).resolve().parent.parent / "data/raw/replies/fb3dff302f27c355.json"

PER_CAPITA_KWH = {
    "value": 4322.993, "year": 2023, "unit": "kWh per person per year",
    "source": "World Bank WDI EG.USE.ELEC.KH.PC (IEA statistics), Chile",
    "url": "https://www.ceicdata.com/en/chile/environmental-energy-production-and-consumption",
    "quote": "Electric Power Consumption per capita was reported at 4,322.993 kWh in 2023",
}
COOLING_W_PER_DEGC_PER_CAPITA = {
    "value": 90.0, "range": [35.0, 90.0],
    "source": "Waite et al. 2017, Global trends in urban electricity demands for cooling and heating "
              "(Energy); upper end of the OECD range, used for the hottest projected year",
    "url": "https://qsel.columbia.edu/assets/uploads/blog/2019/publications/"
           "global-trends-in-urban-electricity-demands-for-cooling-and-heating.pdf",
    "quote": "cooling electricity response of 35-90 Watts per °C per capita above room temperature",
}
PEAK = {
    "peak_mw": 11897, "energy_gwh": 83240, "year": 2024,
    "source": "CNE, Informe Final Estudio periodo de control de punta, Tabla 11 (Caso 2024)",
    "url": "https://www.cne.cl/wp-content/uploads/2026/09/Informe-Final-Estudio-periodo-de-control-de-punta-1.pdf",
    "quote": "Demanda total anual 83,24 TWh; Demanda máxima anual 11.897 MW",
}
WIND_CF = {
    "value": 0.36, "year": 2023,
    "source": "IRENA, Renewable Power Generation Costs in 2023 (summary): global weighted average "
              "capacity factor of new onshore wind",
    "url": "https://www.irena.org/-/media/Files/IRENA/Agency/Publication/2024/Sep/"
           "IRENA_TEC_Renewable-power-generation-costs_2023_Summary_ES.pdf",
    "quote": "aumentó del 27 % en 2010 al 36 % en 2023",
}
ROOF_SHARE = {
    "value": 0.26,
    "source": "Gagnon et al. 2016, NREL/TP-6A20-65298: suitable share of small-building rooftop area",
    "url": "https://www.solarpowerworldonline.com/2016/03/nrel-revises-energy-generating-potential-rooftop-solar/",
    "quote": "only 26 percent of those buildings' total rooftop area is suitable for development",
}
KWP_PER_M2 = {
    "value": round(1118e6 / 8.13e9, 4),
    "source": "Gagnon et al. 2018 (Environ. Res. Lett.): 1118 GW on 8.13 billion m2 suitable roof area",
    "url": "https://nrel.gov/docs/fy18osti/70760.pdf",
    "quote": "8.13 billion m2 of suitable roof area could host 1118 GW of PV capacity",
}
STORAGE_HOURS = {
    "value": 4.0,
    "source": "NREL Annual Technology Baseline 2024, utility-scale battery storage (4-hour default)",
    "url": "https://atb.nrel.gov/electricity/2024/utility-scale_battery_storage",
    "quote": "4-hour durations are anticipated to be more typical in the utility-scale market",
}
SOLAR_AT_PEAK = 0.0  # Chile's system peak is in the evening; solar is not counted at peak.


def peak_factor() -> float:
    return PEAK["peak_mw"] / (PEAK["energy_gwh"] * 1000.0 / 8760.0)


def _cdd() -> dict[str, float]:
    v = json.loads(CDD_REPLY.read_text())["payload"]["sites"][0]["values"]["cooling_degree_days"]
    return {"mean": v["mean"], "p90": v["p90"]}


def residents_total(tiles_doc: dict[str, Any]) -> float:
    return sum(t.get("residents", 0) for t in tiles_doc["tiles"] if t["kind"] == "source")


def demand(tiles_doc: dict[str, Any]) -> dict[str, Any]:
    res = residents_total(tiles_doc)
    base_mw = res * PER_CAPITA_KWH["value"] / 8760.0 / 1000.0
    cdd = _cdd()
    kwh_per_cdd = COOLING_W_PER_DEGC_PER_CAPITA["value"] * 24.0 / 1000.0
    cooling_mwh = (cdd["p90"] - cdd["mean"]) * kwh_per_cdd * res / 1000.0
    mwh = round(base_mw, 1) * 8760.0 + cooling_mwh
    avg = mwh / 8760.0
    return {
        "residents": round(res),
        "demand_mw": {"value": round(base_mw, 1), "source": "computed",
                      "formula": "residents x per-capita kWh/yr / 8760 / 1000"},
        "cooling_mwh_per_year": {
            "value": round(cooling_mwh), "source": "computed", "call_id": "fb3dff302f27c355",
            "formula": "(CDD p90 - CDD mean) x 90 W/°C/person x 24 h x residents; the national per-capita "
                       "figure already covers average cooling, so only the hot-year excess is added",
            "cdd_mean": cdd["mean"], "cdd_p90": cdd["p90"]},
        "demand_mwh_per_year": {"value": round(mwh), "source": "computed",
                                "formula": "demand_mw x 8760 + cooling_mwh_per_year"},
        "peak_demand_mw": {"value": round(avg * peak_factor(), 1), "source": "computed",
                           "formula": f"demand_mwh_per_year / 8760 x peak factor {peak_factor():.3f} "
                                      "(CNE 2024 peak MW / average MW)"},
    }


def supply(plan: dict[str, Any], tiles_doc: dict[str, Any]) -> dict[str, Any]:
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    mw = {"solar": 0.0, "rooftop_solar": 0.0, "wind": 0.0}
    mwh = dict(mw)
    for a in plan.get("assets", []):
        if a["type"] in ("solar", "rooftop_solar"):
            pv = a.get("pvout", val(tiles[a["tile"]].get("solar_pvout")))
            mw[a["type"]] += a["mw"]
            mwh[a["type"]] += a["mw"] * 1000.0 * float(pv) * 365.0 / 1000.0
        elif a["type"] == "wind":
            mw["wind"] += a["mw"]
            mwh["wind"] += a["mw"] * 8760.0 * WIND_CF["value"]
    return {"mw": mw, "mwh_per_year": mwh}


def power_summary(plan: dict[str, Any], tiles_doc: dict[str, Any]) -> dict[str, Any]:
    """Fields for a scoreboard: demand_mw, peak_demand_mw, clean_mw, clean_mwh_per_year,
    demand_mwh_per_year, peak_covered, storage. All 'computed'."""
    d = demand(tiles_doc)
    s = supply(plan, tiles_doc)
    peak = d["peak_demand_mw"]["value"]
    at_peak = s["mw"]["wind"] + SOLAR_AT_PEAK * (s["mw"]["solar"] + s["mw"]["rooftop_solar"])
    gap = max(peak - at_peak, 0.0)
    clean_mwh = sum(s["mwh_per_year"].values())
    return {
        "demand_mw": d["demand_mw"],
        "peak_demand_mw": d["peak_demand_mw"],
        "demand_mwh_per_year": d["demand_mwh_per_year"],
        "cooling_mwh_per_year": d["cooling_mwh_per_year"],
        "clean_mw": {"value": round(sum(s["mw"].values()), 1), "source": "computed",
                     "by_type": {k: round(v, 1) for k, v in s["mw"].items()},
                     "formula": "design capacity: solar + rooftop solar + wind"},
        "clean_mwh_per_year": {
            "value": round(clean_mwh), "source": "computed",
            "by_type": {k: round(v) for k, v in s["mwh_per_year"].items()},
            "formula": "solar: MW x 1000 x pvout x 365 / 1000; wind: MW x 8760 x CF 0.36 (IRENA 2023)"},
        "clean_share_of_demand": {"value": round(clean_mwh / d["demand_mwh_per_year"]["value"], 3),
                                  "source": "computed"},
        "peak_covered": gap == 0,
        "storage": {"mw": round(gap, 1), "mwh": round(gap * STORAGE_HOURS["value"], 1),
                    "source": "computed",
                    "formula": "peak_demand_mw - wind MW (solar counted 0 at the evening peak); "
                               "MWh = MW x 4 h (NREL ATB 2024)"},
    }


def add_rooftop_solar(plan: dict[str, Any], tiles_doc: dict[str, Any]) -> list[dict[str, Any]]:
    """Rooftop solar up to the energy demand left after the plan's wind and ground solar."""
    d = demand(tiles_doc)
    s = supply(plan, tiles_doc)
    gap = d["demand_mwh_per_year"]["value"] - sum(s["mwh_per_year"].values())
    if gap <= 0:
        return []
    roofs = place_rooftop_solar(plan, tiles_doc, ROOF_SHARE["value"], KWP_PER_M2["value"], gap)
    plan["assets"] = plan.get("assets", []) + roofs
    return roofs


def constants() -> dict[str, Any]:
    return {"per_capita_kwh": PER_CAPITA_KWH, "cooling_w_per_degc_per_capita": COOLING_W_PER_DEGC_PER_CAPITA,
            "peak": {**PEAK, "factor": round(peak_factor(), 3)}, "wind_capacity_factor": WIND_CF,
            "roof_share": ROOF_SHARE, "kwp_per_m2": KWP_PER_M2, "storage_hours": STORAGE_HOURS}
