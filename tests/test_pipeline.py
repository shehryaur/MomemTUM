"""A9 extra checks on the real tiles; tests/test_a9.py holds the core set.

Run: uv run --with pytest --with ortools python -m pytest -q tests
Adds: every tile number equals its read_sites reply, local-grid fields cite the grid call,
odd strategies (zero weights, tiny distance cap, oversized caps), and every lock refused by
both engine/locks.py and scoring/score.py.
"""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scoring"))

from score import LockError, score, today_from_check_city

from engine.locks import LockViolation, check
from engine.solver import solve_greedy

TILES_PATH = ROOT / "data/derived/tiles.json"
BASELINE = ROOT / "data/raw/replies/533b3725f338e2f4.json"
REPLIES = ROOT / "data/raw/replies"
SMOKE = ROOT / "runs/smoke"
MOVABLE = ("landslide", "wildfire", "flood_river", "flood_coast")

DOC = json.loads(TILES_PATH.read_text())
TILES = {t["id"]: t for t in DOC["tiles"]}
TODAY = today_from_check_city(str(BASELINE))
STRATEGY = json.loads((SMOKE / "p1_smoketest_strategy.json").read_text())


def _site(call_id: str, tile_id: str) -> dict:
    reply = json.loads((REPLIES / f"{call_id}.json").read_text())
    return next(s for s in reply["payload"]["sites"] if s["id"] == tile_id)


# --- receipts -------------------------------------------------------------------------------

def test_every_tile_number_matches_its_read_sites_reply():
    for t in DOC["tiles"]:
        s = _site(t["call_id"], t["id"])
        assert round(s["values"]["population"]["mean"] or 0, 2) == t["residents"], t["id"]
        assert bool(s["outside_boundary"]) == t["outside_boundary"], t["id"]
        for h in MOVABLE:
            assert round(s["exposure"][h]["residents_in_zone"], 2) == t["in_zone"][h]["residents"]
            assert round(s["exposure"][h]["zone_share"], 6) == t["in_zone"][h]["zone_share"]


def test_local_grid_fields_cite_the_grid_call():
    for t in DOC["tiles"]:
        for k in ("green_ha", "biomass_t", "slope_mean_deg", "solar_pvout", "wind_power_100m"):
            if t[k] is not None:
                assert t[k]["source"] == "local-grid" and t[k]["call_id"] == "1e4073596ff3191e"


# --- empty and edge plans -------------------------------------------------------------------

def test_all_zero_weights_move_nobody():
    plan = solve_greedy({**STRATEGY, "weights": {h: 0.0 for h in MOVABLE}}, DOC)
    assert plan["vacated"] == []


def test_tiny_distance_cap_still_passes_locks():
    plan = solve_greedy({**STRATEGY, "distance_cap_km": 0.5}, DOC)
    check(plan, DOC)
    score(TILES, plan, TODAY)


def test_relocation_cap_above_city_population_never_overfills():
    plan = solve_greedy({**STRATEGY, "relocation_cap": 10**7, "land_cap_ha": 10**6}, DOC)
    check(plan, DOC)
    s = score(TILES, plan, TODAY)
    assert all(s["after"][h] >= 0 for h in MOVABLE)


# --- lock violations (both the engine and the scorer must refuse) ---------------------------

def _smoke_plan() -> dict:
    return json.loads((SMOKE / "p1_smoketest_greedy_plan.json").read_text())


def _both_refuse(plan: dict, match: str) -> None:
    with pytest.raises(LockViolation):
        check(plan, DOC)
    with pytest.raises(LockError, match=match):
        score(TILES, plan, TODAY)


def test_lock_someone_left_without_a_home():
    plan = _smoke_plan()
    plan["placed"][0]["residents"] -= 1
    plan["flows"][0]["people"] -= 1
    _both_refuse(plan, "everyone stays")


def test_lock_new_homes_in_a_hazard_zone():
    plan = _smoke_plan()
    unsafe = next(t["id"] for t in DOC["tiles"] if t["kind"] == "source"
                  and not t["outside_boundary"] and t["in_zone"]["wildfire"]["zone_share"] > 0
                  and t["id"] not in plan["vacated"])
    old = plan["placed"][0]["tile"]
    plan["placed"][0]["tile"] = unsafe
    for f in plan["flows"]:
        if f["to"] == old:
            f["to"] = unsafe
    _both_refuse(plan, "zone")


def test_lock_new_homes_outside_the_boundary():
    doc = copy.deepcopy(DOC)
    plan = _smoke_plan()
    target = plan["placed"][0]["tile"]
    for t in doc["tiles"]:
        if t["id"] == target:
            t["outside_boundary"] = True
    with pytest.raises(LockViolation):
        check(plan, doc)
    with pytest.raises(LockError, match="outside the boundary"):
        score({t["id"]: t for t in doc["tiles"]}, plan, TODAY)


def test_lock_unknown_tile():
    plan = _smoke_plan()
    plan["vacated"].append("T10-nowhere")
    _both_refuse(plan, "not in tiles")


def test_lock_extra_hazard_key_in_tiles():
    doc = copy.deepcopy(DOC)
    doc["tiles"][0]["in_zone"]["quake_pga"] = {"residents": 1, "built_m2": 1, "zone_share": 1}
    with pytest.raises(LockViolation, match="worst-case"):
        check(_smoke_plan(), doc)
