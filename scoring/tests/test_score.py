"""Tiny hand-made fixtures, test-only. Real tiles come from tiles.json receipts."""

import copy
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from score import HAZARDS, LockError, score


def _tile(tid, residents, built, shares, outside=False):
    return {
        "id": tid, "call_id": f"c-{tid}", "residents": residents, "built_m2": built,
        "area_ha": 100.0, "outside_boundary": outside,
        "in_zone": {h: {"residents": residents * s, "built_m2": built * s, "zone_share": s}
                    for h, s in shares.items()},
    }


SRC = _tile("src", 1000, 5000, {"landslide": 1.0, "wildfire": 0.5, "flood_river": 0.0,
                                "flood_coast": 0.0, "quake_pga": 1.0})
DST = _tile("dst", 0, 0, {"landslide": 0.0, "wildfire": 0.0, "flood_river": 0.0,
                          "flood_coast": 0.0, "quake_pga": 1.0})
TILES = {"src": SRC, "dst": DST}
TODAY = {"call_id": "baseline",
         "residents": {"landslide": 1000, "wildfire": 500, "flood_river": 0, "flood_coast": 0,
                       "quake_pga": 1000},
         "built_m2": {"landslide": 5000, "wildfire": 2500, "flood_river": 0, "flood_coast": 0,
                      "quake_pga": 5000}}
MOVE = {"vacated": ["src"], "placed": [{"tile": "dst", "residents": 1000, "built_m2": 5000}]}


def test_empty_plan_scores_exactly_today():
    s = score(TILES, {"vacated": [], "placed": []}, TODAY)
    assert s["after"] == s["today"] and s["after_built"] == s["today_built"]
    assert s["people_moved"] == 0 and s["receipts"] == ["baseline"]


def test_move_clears_movable_zones_and_keeps_quake():
    s = score(TILES, MOVE, TODAY)
    assert s["after"]["landslide"] == 0 and s["after"]["wildfire"] == 0
    assert s["after"]["quake_pga"] == 1000  # whole city is in the quake zone
    assert s["after_built"]["landslide"] == 0
    assert s["people_moved"] == 1000
    assert set(s["receipts"]) == {"baseline", "c-src", "c-dst"}


def test_lock_everyone_stays():
    bad = {**MOVE, "placed": [{"tile": "dst", "residents": 900, "built_m2": 5000}]}
    with pytest.raises(LockError, match="everyone stays"):
        score(TILES, bad, TODAY)


def test_lock_outside_boundary():
    tiles = {**TILES, "dst": {**DST, "outside_boundary": True}}
    with pytest.raises(LockError, match="outside the boundary"):
        score(tiles, MOVE, TODAY)


def test_lock_destination_in_zone():
    dst = copy.deepcopy(DST)
    dst["in_zone"]["flood_coast"]["zone_share"] = 0.1
    with pytest.raises(LockError, match="flood_coast"):
        score({**TILES, "dst": dst}, MOVE, TODAY)


def test_lock_unknown_and_double_tiles():
    with pytest.raises(LockError, match="not in tiles"):
        score(TILES, {"vacated": ["nope"], "placed": []}, TODAY)
    with pytest.raises(LockError, match="twice"):
        score(TILES, {"vacated": ["src", "src"], "placed": []}, TODAY)


def test_deterministic():
    assert score(TILES, MOVE, TODAY) == score(TILES, MOVE, TODAY)
    assert set(score(TILES, MOVE, TODAY)["after"]) == set(HAZARDS)
