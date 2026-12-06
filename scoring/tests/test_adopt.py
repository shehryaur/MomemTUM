"""The final plan is adopted by the brief's Hazard-proof rubric, and its files match a rebuild."""

import json
from pathlib import Path

import pytest

from scoring import adopt

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def built():
    return adopt.build()


def test_adoption_comes_from_sim_step_18(built):
    a = built["adoption"]
    assert a["source"] == "runs/sim step 18" and a["step"] == 18
    assert a["winner"] == a["adopted"]
    assert a["winner"] in ("engineer", "gardener", "neighbour", "planner", "hybrid")
    assert a["winner_kind"] == ("hybrid" if a["winner"] == "hybrid" else "sandbox")


def test_pick_uses_the_full_tuple():
    """Gate, then cells won, then biomass lost, then name: each tie-break is exercised."""
    def board(after, built_m2, lost):
        return {"today": {h: 100 for h in adopt.MOVABLE_HAZARDS},
                "today_built": {h: 100 for h in adopt.MOVABLE_HAZARDS},
                "after": {h: after for h in adopt.MOVABLE_HAZARDS},
                "after_built": {h: built_m2 for h in adopt.MOVABLE_HAZARDS},
                "biomass_t": {"lost": lost}}

    # same cells, less biomass wins
    p = adopt.pick({"a": board(90, 90, 10), "b": board(90, 90, 5)})
    assert p["adopted"] == "b"
    # same cells and biomass: the name breaks the tie
    p = adopt.pick({"c": board(90, 90, 5), "b": board(90, 90, 5)})
    assert p["adopted"] == "b"
    # more cells won beats less biomass
    p = adopt.pick({"a": board(90, 90, 0), "b": board(80, 80, 50)})
    assert p["adopted"] == "b" and p["cells_won"]["b"] == 8
    # a candidate that fails the gate is never adopted, even with the best cells
    bad = board(110, 90, 0)
    assert adopt.pick({"a": board(90, 90, 10), "bad": bad})["adopted"] == "a"
    with pytest.raises(ValueError, match="hazard gate"):
        adopt.pick({"bad": bad})


def test_adopted_plan_passes_the_gate_and_wins_most_cells(built):
    a = built["adoption"]
    assert a["gate"][a["adopted"]]
    assert a["cells_won"][a["adopted"]] == max(a["cells_won"].values())


def test_adopted_is_below_today_for_people_and_buildings(built):
    b = built["board"]
    for h in ("landslide", "wildfire", "flood_river", "flood_coast"):
        assert b["after"][h] < b["today"][h]
        assert b["after_built"][h] < b["today_built"][h]


def test_committed_files_match_a_rebuild(built):
    from engine.io import dumps
    for path, key in ((adopt.ADOPTED_PLAN, "plan"), (adopt.ADOPTED_BOARD, "board"), (adopt.ADOPTION, "adoption")):
        assert json.loads(path.read_text()) == json.loads(dumps(built[key])), path.name
