"""Guard the final claim: the adopted plan and its export beat today in every movable hazard.

Both counting methods must agree on the direction, for people and for buildings:
- repo method: tile in_zone counts (read_sites), as scoring/score.py adds them up;
- area-share method (Geoffrey's): residents x share of the shape inside the zone.
"""

import json
from pathlib import Path

import pytest

from shapely.geometry import shape
from shapely.ops import unary_union

from engine import MOVABLE_HAZARDS
from scoring import export_plan
from scoring.score import load_tiles, score, today_from_check_city

ROOT = Path(__file__).resolve().parents[2]
EMPTY_PLAN = {"phase": 1, "mayor": "none", "vacated": [], "placed": [], "flows": []}


@pytest.fixture(scope="module")
def plan():
    return json.loads((ROOT / "runs/final/adopted_plan.json").read_text())


@pytest.fixture(scope="module")
def fc():
    return export_plan.build()


@pytest.fixture(scope="module")
def today():
    return today_from_check_city(str(ROOT / "data/raw/replies/533b3725f338e2f4.json"))


@pytest.fixture(scope="module")
def board(plan, today):
    return score(load_tiles(str(ROOT / "data/derived/tiles.json")), plan, today)


def test_repo_counts_below_today(board):
    for h in MOVABLE_HAZARDS:
        assert board["after"][h] < board["today"][h], h
        assert board["after_built"][h] < board["today_built"][h], h


def test_area_share_counts_below_today(fc):
    """Same method on both sides: today's shapes (the empty plan) and the adopted plan's."""
    counts = export_plan.area_share_counts(fc)
    today = export_plan.area_share_counts(export_plan.build(plan=EMPTY_PLAN))
    for h in MOVABLE_HAZARDS:
        assert counts[h]["people"] < today[h]["people"], h
        assert counts[h]["buildings_m2"] < today[h]["buildings_m2"], h


def test_everyone_housed_in_plan_and_export(plan, fc):
    assert sum(p["residents"] for p in plan["placed"]) == sum(f["people"] for f in plan["flows"])
    housed = sum(t["residents"] for t in load_tiles(str(ROOT / "data/derived/tiles.json")).values()
                 if t["kind"] == "source")
    assert abs(sum(f["properties"]["residents"] for f in fc["features"]) - housed) <= 1


def test_no_emptied_area_in_export(fc):
    assert all(f["properties"]["residents"] > 0 or f["properties"]["built_m2"] > 0 for f in fc["features"])


def test_no_new_home_in_any_zone(plan, fc):
    tiles = {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}
    for p in plan["placed"]:
        t = tiles[p["tile"]]
        assert all(t["in_zone"][h]["zone_share"] == 0 for h in MOVABLE_HAZARDS), p["tile"]
        assert t["liquefaction"]["zone_share"] == 0, p["tile"]
    flood = unary_union(export_plan._zones("flood_river") + export_plan._zones("flood_coast"))
    for f in fc["features"]:
        if f["properties"].get("new_homes"):
            assert shape(f["geometry"]).intersection(flood).area == pytest.approx(0, abs=1e-12), f["id"]  # degrees2 (EPSG:4326)


def test_everything_inside_boundary(fc):
    boundary = unary_union([shape(f["geometry"]) for f in json.loads(export_plan.BOUNDARY.read_text())["features"]])
    for f in fc["features"]:
        assert shape(f["geometry"]).difference(boundary).area == pytest.approx(0, abs=1e-12), f["id"]


def test_kept_shapes_carry_floors(fc):
    kept = [f for f in fc["features"] if not f["properties"].get("new_homes")]
    assert kept and all(f["properties"]["floors"] == fc["meta"]["storeys_today"] for f in kept)
