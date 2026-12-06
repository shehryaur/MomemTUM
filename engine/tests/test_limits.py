"""FIX-SPEC 5a-5d and 6: every cap is computed from receipted data, never a literal."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from engine import limits

ROOT = Path(__file__).resolve().parents[2]
TILES_DOC = json.loads((ROOT / "data/derived/tiles.json").read_text())


def small() -> dict:
    return {"tiles": [
        {"id": "A", "kind": "source", "area_ha": 10.0, "residents": {"value": 1000}, "built_m2": {"value": 20_000}},
        {"id": "B", "kind": "source", "area_ha": 10.0, "residents": {"value": 2000}, "built_m2": {"value": 10_000}},
        {"id": "C", "kind": "destination", "area_ha": 100.0, "residents": 0, "built_m2": 5_000},
        {"id": "D", "kind": "destination", "area_ha": 100.0, "residents": 0, "built_m2": 0,
         "outside_boundary": True},
    ]}


# --- 5a density: today's densest tile ------------------------------------------------

def test_density_is_the_densest_tile_counting_existing_residents():
    d = limits.densest_tile(small())
    assert d["tile"] == "B" and d["people_per_ha"] == 200.0
    assert d["residents"] == 2000 and d["area_ha"] == 10.0
    assert d["source"].startswith("computed:")


def test_density_ignores_tiles_with_no_people_or_area():
    doc = {"tiles": [{"id": "Z", "area_ha": 0.0, "residents": 5},
                     {"id": "Y", "area_ha": 1.0, "residents": 0},
                     {"id": "X", "area_ha": 2.0, "residents": 6}]}
    assert limits.density_cap(doc) == 3.0
    assert limits.density_cap({"tiles": []}) == 0.0


# --- 5b coverage: today's highest built share ----------------------------------------

def test_coverage_is_the_highest_built_share():
    c = limits.highest_coverage_tile(small())
    assert c["tile"] == "A" and c["coverage"] == pytest.approx(0.2)
    assert limits.coverage_cap(small()) == pytest.approx(0.2)


def test_coverage_of_nothing_built_is_not_invented():
    c = limits.highest_coverage_tile({"tiles": [{"id": "A", "area_ha": 1.0, "built_m2": 0}]})
    assert c["tile"] is None and c["coverage"] == 1.0  # no room is claimed, so nothing is capped


# --- 5c one footprint meaning --------------------------------------------------------

def test_footprint_is_floor_space_over_storeys():
    tile = {"id": "A", "area_ha": 10.0, "built_m2": 0}
    f = limits.new_home_footprint(100, tile, cover_cap=0.4, floor_per_resident=50.0)
    assert f["floor_space_m2"] == 5000.0
    assert f["floors"] == 4  # 5000/4 = 1250 m2 <= 0.4 * 100000
    assert f["built_m2"] == 1250.0
    assert f["coverage_allowance_m2"] == 40_000.0


def test_footprint_adds_storeys_when_coverage_room_is_tight():
    tile = {"id": "A", "area_ha": 1.0, "built_m2": 1000}
    # allowance 0.4*10000 - 1000 = 3000; floor space 100*50 = 5000 -> ceil(5000/3000) = 2 -> min 4
    assert limits.new_home_footprint(100, tile, 0.4, 50.0)["floors"] == 4
    # with a bigger population the storeys must grow to keep the share
    f = limits.new_home_footprint(400, tile, 0.4, 50.0)
    assert f["floors"] == 7 and f["built_m2"] == pytest.approx(20_000 / 7, abs=0.01)
    assert (1000 + f["built_m2"]) / 10_000 <= 0.4 + 1e-9


def test_footprint_never_below_four_storeys_even_with_no_room():
    f = limits.new_home_footprint(10, {"area_ha": 1.0, "built_m2": 9_999}, 0.4, 50.0)
    assert f["floors"] == limits.MIN_FLOORS
    assert f["coverage_allowance_m2"] == 0.0


def test_today_built_can_be_passed_explicitly():
    tile = {"id": "A", "area_ha": 1.0}
    f = limits.new_home_footprint(10, tile, 0.5, 50.0, today_built_m2=4_000)
    assert f["coverage_allowance_m2"] == 1_000.0
    assert f["floors"] == 4


# --- 5d land per step ----------------------------------------------------------------

def test_land_per_step_is_free_destination_land_over_steps():
    land = limits.land_per_step(small(), steps=10)
    # destinations: C 100 - 0.5 = 99.5; D excluded (outside boundary)
    assert land["free_ha"] == pytest.approx(99.5)
    assert land["value"] == pytest.approx(9.95)
    assert land["steps"] == 10 and land["source"].startswith("computed:")
    assert "assumption" in land["source"]


def test_free_land_counts_no_outside_boundary_tiles():
    doc = {"tiles": [{"id": "A", "kind": "destination", "area_ha": 5.0, "built_m2": 0},
                     {"id": "B", "kind": "destination", "area_ha": 5.0, "built_m2": 0,
                      "outside_boundary": True},
                     {"id": "C", "kind": "source", "area_ha": 5.0, "built_m2": 0}]}
    assert limits.free_safe_ha(doc) == 5.0


# --- 6 green and biomass from brief_inputs.json --------------------------------------

def test_green_and_biomass_come_from_brief_inputs():
    got = limits.today_green_biomass()
    city = json.loads((ROOT / "data/derived/brief_inputs.json").read_text())["city"]
    assert got["green_ha"] == city["green_ha"]["value"]
    assert got["biomass_t"] == city["biomass_t"]["value"]
    assert "533b3725f338e2f4" in got["source"]


# --- the real numbers, and that no literal is used for a cap -------------------------

def test_real_values():
    d = limits.densest_tile(TILES_DOC)
    assert d["tile"] == "D5-r025-c135"
    assert d["people_per_ha"] == pytest.approx(169.5459, abs=1e-4)
    c = limits.highest_coverage_tile(TILES_DOC)
    assert c["tile"] == "D5-r020-c135"
    assert c["coverage"] == pytest.approx(0.4036258, abs=1e-7)
    assert limits.floor_m2_per_resident()["value"] == pytest.approx(47.165276, abs=1e-6)
    land = limits.land_per_step(TILES_DOC, 18)
    assert land["free_ha"] == pytest.approx(3498.5634, abs=1e-4)
    assert land["value"] == pytest.approx(194.3646, abs=1e-4)


def test_no_cap_literal_in_the_module_source():
    import inspect
    src = inspect.getsource(limits)
    for literal in ("169.5", "0.4036", "47.165", "194.36", "196", "26967", "860091", "5000"):
        assert literal not in src, literal
