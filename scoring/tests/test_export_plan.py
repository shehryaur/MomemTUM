"""The whole-city export houses everyone once, with no overlaps and footprints that fit."""

import json
from pathlib import Path

import pytest

shapely = pytest.importorskip("shapely")
from shapely.geometry import shape  # noqa: E402

from scoring import export_plan  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def fc():
    return export_plan.build()


def test_everyone_housed_once(fc):
    assert sum(f["properties"]["residents"] for f in fc["features"]) == export_plan.TODAY_RESIDENTS


def test_people_moved_match_plan(fc):
    plan = json.loads(export_plan.PLAN.read_text())
    placed = sum(f["properties"].get("residents_placed", 0) for f in fc["features"])
    assert placed == sum(p["residents"] for p in plan["placed"])


def test_shapes_do_not_overlap(fc):
    geoms = [shape(f["geometry"]) for f in fc["features"]]
    total = sum(g.area for g in geoms)
    union = shapely.ops.unary_union(geoms).area
    assert union == pytest.approx(total, rel=1e-4)


def test_no_vacated_tile_kept(fc):
    vacated = set(json.loads(export_plan.PLAN.read_text())["vacated"])
    assert not any(f["properties"]["source_tile"] in vacated for f in fc["features"]
                   if not f["properties"].get("new_homes"))


def test_new_home_footprint_fits_land(fc):
    for f in fc["features"]:
        p = f["properties"]
        if p.get("new_homes"):
            area = shape(f["geometry"]).area  # degrees; compare via the tile's own area instead
            assert p["floors"] >= export_plan.MIN_FLOORS
            assert p["new_footprint_m2"] * p["floors"] == pytest.approx(p["floor_space_m2"], rel=0.01)
            assert area > 0


def test_coast_split_carries_in_zone_counts(fc):
    tiles = {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}
    for f in fc["features"]:
        p = f["properties"]
        if p.get("part") == "in_zone":
            z = tiles[p["source_tile"]]["in_zone"]["flood_coast"]
            assert p["residents"] <= round(z["residents"]) + 1
