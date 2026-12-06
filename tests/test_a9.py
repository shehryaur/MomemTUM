"""A9: end-to-end checks on the real tiles.json (CONTRIBUTING.md, tests before the freeze).

Run: uv run --with ortools --with pytest python -m pytest -q tests/test_a9.py
"""

import copy
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "scoring")]
from score import LockError, score, today_from_check_city

from engine import run_phase
from engine.locks import LockViolation, check

TILES_PATH = ROOT / "data/derived/tiles.json"
TILES_DOC = json.loads(TILES_PATH.read_text())
TILES = {t["id"]: t for t in TILES_DOC["tiles"]}
TODAY = today_from_check_city(str(ROOT / "data/raw/replies/533b3725f338e2f4.json"))
SMOKE = ROOT / "runs/smoke"
STRATEGY = SMOKE / "p1_smoketest_strategy.json"
REPLIES = ROOT / "data/raw/replies"
MOVABLE = ("landslide", "wildfire", "flood_river", "flood_coast")


def _plan(name: str) -> dict:
    return json.loads((SMOKE / f"p1_smoketest_{name}_plan.json").read_text())


def _both_reject(plan: dict, tiles_doc: dict = TILES_DOC) -> None:
    with pytest.raises(LockViolation):
        check(plan, tiles_doc)
    with pytest.raises(LockError):
        score({t["id"]: t for t in tiles_doc["tiles"]}, plan, TODAY)


# --- receipts -------------------------------------------------------------------------------

def test_every_tile_receipt_is_a_saved_reply():
    missing = {t["call_id"] for t in TILES.values()} - {p.stem for p in REPLIES.glob("*.json")}
    assert not missing


def test_tiles_sum_to_check_city():
    src = [t for t in TILES.values() if t["kind"] == "source"]
    for h in MOVABLE:
        assert abs(sum(t["in_zone"][h]["residents"] for t in src) - TODAY["residents"][h]) < 2
    assert abs(sum(t["residents"] for t in src) - 264_210) < 2


@pytest.mark.parametrize("name", ["greedy", "cpsat"])
def test_every_event_number_has_a_receipt(name):
    saved = {p.stem for p in REPLIES.glob("*.json")}
    for line in (SMOKE / f"p1_smoketest_{name}_events.jsonl").read_text().splitlines():
        for h, d in json.loads(line).get("delta", {}).items():
            assert d["source"] in ("receipt", "computed", "local-grid"), (h, d)
            if d["source"] == "receipt":
                assert d["call_id"] in saved, d
            else:
                assert d.get("formula") or d.get("call_id"), d


@pytest.mark.parametrize("name", ["greedy", "cpsat"])
def test_scoreboard_receipts_are_saved(name):
    s = score(TILES, _plan(name), TODAY)
    assert set(s["receipts"]) <= {p.stem for p in REPLIES.glob("*.json")}


# --- empty and edge plans -------------------------------------------------------------------

def test_empty_plan_is_legal_and_scores_today():
    empty = {"phase": 1, "mayor": "none", "vacated": [], "placed": [], "flows": []}
    check(empty, TILES_DOC)
    s = score(TILES, empty, TODAY)
    assert s["after"] == s["today"] and s["people_moved"] == 0


def test_zero_relocation_cap_gives_empty_plan(tmp_path):
    strat = json.loads(STRATEGY.read_text()) | {"relocation_cap": 0, "mayor": "zero"}
    sp = tmp_path / "s.json"
    sp.write_text(json.dumps(strat))
    plan = run_phase.run(str(TILES_PATH), str(sp), str(tmp_path), solver="greedy")
    assert plan["vacated"] == [] and sum(p["residents"] for p in plan["placed"]) == 0


@pytest.mark.parametrize("name", ["greedy", "cpsat"])
def test_smoke_plans_respect_caps_and_never_add_exposure(name):
    plan, strat = _plan(name), json.loads(STRATEGY.read_text())
    s = score(TILES, plan, TODAY)
    assert s["people_moved"] <= strat["relocation_cap"]
    assert sum(TILES[p["tile"]]["area_ha"] for p in plan["placed"]) <= strat["land_cap_ha"] + 1e-6
    assert all(s["after"][h] <= s["today"][h] for h in MOVABLE)


# --- lock violations: engine/locks.py and scoring/score.py must both reject -----------------

def test_lock_person_lost():
    plan = _plan("cpsat")
    plan["placed"][0]["residents"] -= 1
    _both_reject(plan)


def test_lock_new_homes_in_a_zone():
    plan = _plan("cpsat")
    doc = copy.deepcopy(TILES_DOC)
    tid = plan["placed"][0]["tile"]
    next(t for t in doc["tiles"] if t["id"] == tid)["in_zone"]["wildfire"]["zone_share"] = 0.2
    _both_reject(plan, doc)


def test_lock_placed_outside_boundary():
    plan = _plan("cpsat")
    doc = copy.deepcopy(TILES_DOC)
    tid = plan["placed"][0]["tile"]
    next(t for t in doc["tiles"] if t["id"] == tid)["outside_boundary"] = True
    _both_reject(plan, doc)


def test_lock_tile_not_in_catalogue():
    plan = _plan("cpsat")
    plan["vacated"].append("T10-r999-c999")
    _both_reject(plan)


def test_no_destination_outside_boundary_or_in_a_zone():
    for t in TILES.values():
        if t["kind"] == "destination":
            assert not t["outside_boundary"]
            assert all(t["in_zone"][h]["zone_share"] == 0 for h in MOVABLE), t["id"]


def test_populated_edge_source_tiles_can_be_vacated():
    """Source tiles are clipped to the boundary; outside_boundary only marks edge mismatch.

    Leaving such a tile moves people *into* the city, so the lock must allow it.
    """
    edge = [t for t in TILES.values()
            if t["kind"] == "source" and t["outside_boundary"] and round(t["residents"]) > 0]
    assert edge
    plan = _plan("cpsat")
    plan["vacated"].append(edge[0]["id"])
    n = round(edge[0]["residents"])
    dest = plan["placed"][0]["tile"]
    plan["placed"][0]["residents"] += n
    plan["flows"].append({"from": edge[0]["id"], "to": dest, "people": n,
                          "km": 0.0})
    check(plan, TILES_DOC)


# --- frozen re-run: byte-identical ---------------------------------------------------------

@pytest.mark.parametrize("solver", ["greedy", "cpsat"])
def test_frozen_rerun_is_byte_identical(tmp_path, solver):
    a, b = tmp_path / "a", tmp_path / "b"
    run_phase.run(str(TILES_PATH), str(STRATEGY), str(a), solver=solver)
    run_phase.run(str(TILES_PATH), str(STRATEGY), str(b), solver=solver)
    for f in sorted(a.iterdir()):
        assert f.read_bytes() == (b / f.name).read_bytes(), f.name


@pytest.mark.parametrize("solver", ["greedy", "cpsat"])
def test_rerun_is_deterministic_and_legal(tmp_path, solver):
    """The committed smoke plan predates the density/coverage/footprint rules (FIX-SPEC 5a-5d),
    so it is history; the same strategy must now rerun identically and pass every lock."""
    first = run_phase.run(str(TILES_PATH), str(STRATEGY), str(tmp_path / "a"), solver=solver)
    second = run_phase.run(str(TILES_PATH), str(STRATEGY), str(tmp_path / "b"), solver=solver)
    assert first == second
    check(first, TILES_DOC)
    from engine.limits import coverage_cap, floor_m2_per_resident, new_home_footprint
    for p in first["placed"]:
        want = new_home_footprint(p["residents"], TILES[p["tile"]], coverage_cap(TILES_DOC),
                                  floor_m2_per_resident()["value"])
        assert p["built_m2"] == want["built_m2"]
