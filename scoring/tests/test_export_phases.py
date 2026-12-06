"""The phase export grows monotonically, conserves people and ends exactly on the adopted plan."""

import json
from pathlib import Path

import pytest

pytest.importorskip("shapely")

from scoring import export_phases  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
LAYERS = ROOT / "twin/public/layers"


@pytest.fixture(scope="module")
def data():
    return export_phases.build()


@pytest.fixture(scope="module")
def plan():
    return json.loads((LAYERS / "plan.json").read_text())


@pytest.fixture(scope="module")
def ethics():
    return json.loads((LAYERS / "runs.json").read_text())["final"]["ethics"]


def _key(p):
    return (p["tile"], p["residents"], p["floors"], p["footprint_m2"])


def test_six_phases(data):
    assert [p["k"] for p in data["phases"]] == [0, 1, 2, 3, 4, 5]


def test_phase5_is_the_adopted_plan(data, plan):
    p5 = data["phases"][5]
    assert sorted(map(_key, p5["placed"])) == sorted(map(_key, plan["placed"]))
    assert p5["vacated"] == plan["vacated"] and p5["flows"] == plan["flows"]


def test_formula_reproduces_adopted_placed(plan):
    got = export_phases.Placer().placed(set(plan["vacated"]), plan["flows"])
    assert sorted(map(_key, got)) == sorted(map(_key, plan["placed"]))


def test_vacated_grows_and_nests(data):
    sets = [set(p["vacated"]) for p in data["phases"]]
    assert all(len(p["vacated"]) == len(set(p["vacated"])) for p in data["phases"])
    for a, b in zip(sets, sets[1:]):
        assert a < b


def test_residents_conserved(data):
    for p in data["phases"]:
        assert sum(h["residents"] for h in p["placed"]) == sum(f["people"] for f in p["flows"])


def test_people_moved_matches_flows_and_never_falls(data):
    moved = [p["people_moved"] for p in data["phases"]]
    assert moved == sorted(moved)
    for p in data["phases"][1:5]:
        assert p["people_moved"] == sum(f["people"] for f in p["flows"])


def test_picks_match_ethics(data, ethics):
    for p in data["phases"][1:5]:
        assert p["pick"] == ethics[str(p["k"])]["adopted"]
    assert f"was {ethics['5']['adopted']}" in data["phases"][5]["pick_source"]


def test_each_phase_one_winner(data):
    for k, row in data["mayors"].items():
        assert sum(m["won"] for m in row.values()) == 1, k
