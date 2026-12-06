"""The final plan is adopted by the brief's Hazard-proof rubric, and its files match a rebuild."""

import json
from pathlib import Path

import pytest

from scoring import adopt

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def built():
    return adopt.build()


def test_rebuilt_engineer_matches_recorded_council_winner(built):
    recorded = json.loads((ROOT / "runs/final/p5_hybrid_scoreboard.json").read_text())
    assert built["adoption"]["boards"]["engineer"]["after"] == recorded["after"]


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
