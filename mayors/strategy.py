"""Mayor prompts in, validated strategy.json out (CONTRIBUTING.md A3/A4).

The LLM chooses parameters only. This module clamps nothing silently: an out-of-range or
unknown field raises StrategyError, so a bad reply is retried, never quietly repaired.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROMPTS = HERE / "prompts"
INFRA = json.loads((HERE / "infra.json").read_text())
MAYORS = ("engineer", "gardener", "neighbour", "planner")
HAZARDS = ("landslide", "wildfire", "flood_river", "flood_coast")
RULE_PREFIX = {"engineer": "E", "gardener": "G", "neighbour": "N", "planner": "P"}
RANGES = {"distance_cap_km": (0.5, 15.0), "density_cap": (20, 300)}
ALLOWED = {"weights", "relocation_cap", "distance_cap_km", "density_cap", "land_cap_ha", "floor",
           "protect_in_place", "reserved_green", "rewild_vacated", "measures", "assets", "ideas",
           "reasons"}
ASSET_KEYS = {"shelter_max_walk_m", "solar_mw_target", "transit"}


class StrategyError(ValueError):
    """The mayor's reply is not a valid strategy; ask again."""


def system_prompt(mayor: str, common: str = "common.md") -> str:
    if mayor not in MAYORS:
        raise StrategyError(f"unknown mayor {mayor}")
    return (PROMPTS / common).read_text() + "\n" + (PROMPTS / f"{mayor}.md").read_text()


def _json_object(text: str) -> dict:
    m = re.search(r"\{.*\}", text, re.DOTALL)
    if not m:
        raise StrategyError("no JSON object in reply")
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError as e:
        raise StrategyError(f"bad JSON: {e}") from e


def parse(text: str, *, mayor: str, phase: int, seed: int, budget: dict,
          tile_ids: set[str]) -> dict:
    """budget: {"relocation_cap": n, "land_cap_ha": n} for this phase.

    relocation_cap is optional in the reply: when it is absent the whole budget is available.
    The step simulation passes no people cap to the brief and drops the value before solving.
    """
    raw = _json_object(text)
    raw = raw.get("strategy", raw)
    extra = set(raw) - ALLOWED
    if extra:
        raise StrategyError(f"unknown fields {sorted(extra)}")
    w = raw.get("weights", {})
    if set(w) != set(HAZARDS) or not all(isinstance(v, (int, float)) and 0 <= v <= 1
                                         for v in w.values()):
        raise StrategyError("weights must give 0.0-1.0 for each of " + ", ".join(HAZARDS))
    for k, (lo, hi) in RANGES.items():
        if not isinstance(raw.get(k), (int, float)) or not lo <= raw[k] <= hi:
            raise StrategyError(f"{k} must be {lo}-{hi}")
    relocation = raw.get("relocation_cap", budget.get("relocation_cap", 0))
    if not isinstance(relocation, (int, float)) or not 0 <= relocation <= budget.get("relocation_cap", 0):
        raise StrategyError(f"relocation_cap must be 0-{budget.get('relocation_cap', 0)} this phase")
    land = raw.get("land_cap_ha")
    if not isinstance(land, (int, float)) or not 0 <= land <= budget["land_cap_ha"]:
        raise StrategyError(f"land_cap_ha must be 0-{budget['land_cap_ha']} this phase")
    for k in ("protect_in_place", "reserved_green"):
        bad = set(raw.get(k, [])) - tile_ids
        if bad:
            raise StrategyError(f"{k} names tiles not in the brief: {sorted(bad)[:5]}")
    ideas = raw.get("ideas", [])
    if len(ideas) > 3 or any(re.search(r"\d", i.get("text", "")) for i in ideas):
        raise StrategyError("at most 3 ideas, and no numbers in idea text")
    measures = raw.get("measures", [])
    unknown = set(measures) - set(INFRA["measures"])
    if unknown:
        raise StrategyError(f"unknown measures {sorted(unknown)}")
    covered = {(h, c) for m in measures for h in INFRA["measures"][m]["hazards"]
               for c in INFRA["measures"][m]["cases"]}
    gaps = sorted({(h, c) for h in INFRA["hazards"] for c in INFRA["cases"]} - covered)
    if gaps:
        raise StrategyError("measures leave hazards uncovered: "
                            + ", ".join(f"{h} ({c})" for h, c in gaps))
    physical = {h for m in measures if m != "shelters_and_routes"
                for h in INFRA["measures"][m]["hazards"] if "sudden" in INFRA["measures"][m]["cases"]}
    hollow = sorted(set(INFRA["hazards"]) - physical)
    if hollow:
        raise StrategyError("no physical measure for a sudden " + ", ".join(hollow)
                            + " (shelters alone do not count)")
    assets = raw.get("assets", {})
    if set(assets) != ASSET_KEYS:
        raise StrategyError(f"assets must have exactly {sorted(ASSET_KEYS)}")
    walk = assets["shelter_max_walk_m"]
    if not isinstance(walk, (int, float)) or not 200 <= walk <= 1500:
        raise StrategyError("shelter_max_walk_m must be 200-1500")
    if assets["solar_mw_target"] not in ("demand", "none"):
        raise StrategyError('solar_mw_target must be "demand" or "none"')
    if not isinstance(assets["transit"], bool):
        raise StrategyError("transit must be true or false")
    prefix = RULE_PREFIX[mayor]
    reasons = " ".join(str(r) for r in raw.get("reasons", {}).values()) + " ".join(
        i.get("reason", "") for i in ideas)
    if not re.search(rf"\b{prefix}\d+\b", reasons):
        raise StrategyError(f"reasons must cite your rule IDs ({prefix}1, {prefix}2, ...)")
    return {
        "phase": phase, "mayor": mayor, "seed": seed,
        "weights": {h: float(w[h]) for h in HAZARDS},
        "relocation_cap": int(relocation),
        "distance_cap_km": float(raw["distance_cap_km"]),
        "density_cap": float(raw["density_cap"]),
        "land_cap_ha": float(raw["land_cap_ha"]),
        "floor": bool(raw.get("floor", False)),
        "protect_in_place": sorted(raw.get("protect_in_place", [])),
        "reserved_green": sorted(raw.get("reserved_green", [])),
        "rewild_vacated": bool(raw.get("rewild_vacated", False)),
        "measures": sorted(measures),
        "assets": {"shelter_max_walk_m": float(walk), "solar_mw_target": assets["solar_mw_target"],
                   "transit": assets["transit"]},
        "ideas": [{"text": i["text"], "reason": i["reason"]} for i in ideas],
        "reasons": raw.get("reasons", {}),
    }
