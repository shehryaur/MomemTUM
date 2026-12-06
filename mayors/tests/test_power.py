"""mayors/power.py: assumptions are labelled, counts say what they count, numbers reproduce."""

import json
from pathlib import Path

import pytest

from engine.power import power_summary
from mayors import power

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def parts():
    plan = json.loads((ROOT / "runs/final/adopted_plan.json").read_text())
    tiles_doc = json.loads((ROOT / "data/derived/tiles.json").read_text())
    summary = power_summary(plan, tiles_doc)
    return plan, summary, power.close_gap({"placed": plan["placed"], "assets": []}, summary)


def test_contracted_energy_is_demand_minus_local(parts):
    _, s, out = parts
    c = out["contracted_clean_mwh_per_year"]
    assert c["value"] == pytest.approx(max(s["demand_mwh_per_year"]["value"] - s["clean_mwh_per_year"]["value"], 0))
    assert c["share_of_curtailed"] == pytest.approx(c["value"] / power.CURTAILED["value_mwh"], abs=1e-3)


def test_curtailed_purchase_and_peak_are_labelled_assumptions(parts):
    _, _, out = parts
    assert "assumption" in out["contracted_clean_mwh_per_year"]
    assert "assumption" in out["clean_share_total"]
    assert out["peak_covered_assumption"].startswith("assumption")


def test_total_share_caps_at_one_only_within_curtailed(parts):
    _, s, out = parts
    assert 0 < out["clean_share_total"]["value"] <= 1.0
    assert s["clean_share_of_demand"]["value"] <= out["clean_share_total"]["value"]


def test_asset_count_scope_is_stated_and_matches_committed_board():
    board = json.loads((ROOT / "runs/final/adopted_scoreboard.json").read_text())
    plan = json.loads((ROOT / "runs/final/adopted_plan.json").read_text())
    r = board["asset_receipts"]
    assert "tram" in r["assets_scope"]
    assert r["assets"] == len(plan["assets"]) - sum(a["type"] == "tram_stop" for a in plan["assets"])
