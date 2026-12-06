import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from mayors.strategy import INFRA, MAYORS, StrategyError, parse, system_prompt

BUDGET = {"relocation_cap": 20000, "land_cap_ha": 400}
ALL_MEASURES = sorted(INFRA["measures"])
TILES = {"T10-r000-c100", "D5-r180-c315"}
GOOD = {
    "weights": {"landslide": 0.9, "wildfire": 0.6, "flood_river": 0.3, "flood_coast": 0.3},
    "relocation_cap": 12000, "distance_cap_km": 4, "density_cap": 120, "land_cap_ha": 200,
    "floor": True, "protect_in_place": ["T10-r000-c100"], "reserved_green": [],
    "rewild_vacated": True, "measures": ALL_MEASURES,
    "assets": {"shelter_max_walk_m": 500, "solar_mw_target": "demand", "transit": True},
    "ideas": [{"text": "Rewild the Cerro Rocuant quebrada", "reason": "G8 restore hydrology"}],
    "reasons": {"weights": "G1 residents rank wildfire high"},
}


def _p(obj, mayor="gardener", text=None):
    return parse(text or json.dumps(obj), mayor=mayor, phase=1, seed=0, budget=BUDGET,
                 tile_ids=TILES)


def test_every_mayor_has_a_prompt_with_shared_rules():
    for m in MAYORS:
        s = system_prompt(m)
        assert "Everyone stays" in s and f"You are the {m.title()}" in s


def test_good_reply_parses_and_is_deterministic():
    s = _p(GOOD, text="Here you go:\n" + json.dumps(GOOD) + "\nthanks")
    assert s["mayor"] == "gardener" and s["relocation_cap"] == 12000
    assert _p(GOOD) == _p(GOOD)


def test_reflection_reply_with_nested_strategy():
    assert _p({"lessons": ["x"], "decisions": [], "strategy": GOOD})["land_cap_ha"] == 200


@pytest.mark.parametrize("patch,msg", [
    ({"weights": {"landslide": 2}}, "weights"),
    ({"density_cap": 5000}, "density_cap"),
    ({"relocation_cap": 999999}, "relocation_cap"),
    ({"land_cap_ha": 7000}, "land_cap_ha"),
    ({"protect_in_place": ["made-up"]}, "not in the brief"),
    ({"ideas": [{"text": "Move 40,000 people", "reason": "G1"}]}, "no numbers"),
    ({"score": 1}, "unknown fields"),
    ({"measures": ["moon_base"]}, "unknown measures"),
    ({"measures": ["seismic_retrofit"]}, "uncovered"),
    ({"assets": {"shelter_max_walk_m": 500}}, "assets must have"),
    ({"assets": {"shelter_max_walk_m": 50, "solar_mw_target": "demand", "transit": True}},
     "200-1500"),
])
def test_bad_replies_raise(patch, msg):
    with pytest.raises(StrategyError, match=msg):
        _p({**GOOD, **patch})


def test_reasons_must_cite_own_rules():
    bad = {**GOOD, "reasons": {"weights": "E5 steer growth"},
           "ideas": [{"text": "x", "reason": "because"}]}
    with pytest.raises(StrategyError, match="rule IDs"):
        _p(bad)


def test_no_json_raises():
    with pytest.raises(StrategyError, match="no JSON"):
        _p(None, text="I refuse")


def test_menu_alone_covers_every_hazard_and_case():
    s = _p(GOOD)
    assert s["measures"] == ALL_MEASURES


def test_two_digit_rule_ids_count():
    ok = {**GOOD, "reasons": {"weights": "G10 protect buffers"},
          "ideas": [{"text": "x", "reason": "because"}]}
    assert _p(ok)["mayor"] == "gardener"


def test_prompt_lists_every_measure():
    s = system_prompt("planner")
    assert all(m in s for m in INFRA["measures"])


def test_shelters_alone_are_not_coverage():
    only = ["shelters_and_routes", "landslide_monitoring", "fire_detection", "flood_warning",
            "cool_city", "seismic_retrofit"]
    with pytest.raises(StrategyError, match="physical measure"):
        _p({**GOOD, "measures": only})
