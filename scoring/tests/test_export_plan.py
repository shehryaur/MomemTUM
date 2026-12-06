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


def _tiles():
    return {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}


def test_everyone_housed_once(fc):
    """Today's residents come from tiles.json itself, not from the export's own constant."""
    tiles = _tiles()
    today = sum(t["residents"] for t in tiles.values() if t["kind"] == "source")
    assert abs(today - export_plan.TODAY_RESIDENTS) <= 1
    placed = sum(f["properties"]["residents"] for f in fc["features"])
    assert abs(placed - today) <= 1


def test_people_moved_match_plan(fc):
    plan = json.loads(export_plan.PLAN.read_text())
    placed = sum(f["properties"].get("residents_placed", 0) for f in fc["features"])
    assert placed == sum(p["residents"] for p in plan["placed"])


def test_shapes_do_not_overlap(fc):
    geoms = [shape(f["geometry"]) for f in fc["features"]]
    total = sum(g.area for g in geoms)
    union = shapely.ops.unary_union(geoms).area
    assert union == pytest.approx(total, rel=1e-9)


def test_no_vacated_tile_kept(fc):
    vacated = set(json.loads(export_plan.PLAN.read_text())["vacated"])
    assert not any(f["properties"]["source_tile"] in vacated for f in fc["features"]
                   if not f["properties"].get("new_homes"))


def test_new_home_footprint_fits_land(fc):
    tiles = _tiles()
    homes = [f["properties"] for f in fc["features"] if f["properties"].get("new_homes")]
    assert homes
    for p in homes:
        t = tiles[p["source_tile"]]
        free = t["area_ha"] * 10_000 - t["built_m2"]
        assert p["floors"] >= export_plan.MIN_FLOORS
        assert p["new_footprint_m2"] * p["floors"] == pytest.approx(p["floor_space_m2"], rel=0.01)
        assert free > 0 and p["new_footprint_m2"] <= export_plan.MAX_COVER * free + 1, p["source_tile"]


def test_coast_split_carries_in_zone_counts(fc):
    tiles = _tiles()
    parts = [f["properties"] for f in fc["features"] if f["properties"].get("part") == "in_zone"]
    assert parts
    for p in parts:
        z = tiles[p["source_tile"]]["in_zone"]["flood_coast"]
        assert abs(p["residents"] - z["residents"]) <= 1, p["source_tile"]
        assert abs(p["built_m2"] - z["built_m2"]) <= 1, p["source_tile"]
