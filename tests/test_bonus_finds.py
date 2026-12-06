"""Bonus finds: outputs of bonus/finds.py hold the rules stated in bonus/metrics.json."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
M = json.loads((ROOT / "bonus/metrics.json").read_text())
FINDS = [f["properties"] for f in json.loads((ROOT / "bonus/finds.geojson").read_text())["features"]]
PICKS = [f["properties"] for f in json.loads((ROOT / "bonus/finds_top10.geojson").read_text())["features"]]
R = M["find_rules"]
HAZARDS = ("landslide", "wildfire", "flood_river", "flood_coast")


def test_no_site_class():
    assert {f["class"] for f in FINDS} <= {"building", "park"}
    assert {f["class"] for f in PICKS} <= {"building", "park"}
    assert "site" not in M["finds"]


def test_every_find_meets_the_rules():
    picked = {p["id"] for p in PICKS}
    for f in FINDS:
        assert f["hazard"] in HAZARDS
        if f["id"] in picked:
            assert f["zone_share"] >= R["pick_server_zone_share_min"]  # picks carry the server's per-polygon share
        elif f["hazard"].startswith("flood"):
            assert f["zone_share"] >= R["flood_share_min"]
        else:
            assert f["zone_share"] >= R["tile_zone_share_min"]
        if f["class"] == "building":
            assert f["area_m2"] >= R["building_min_px"] * 100
            assert f["confidence"] >= R["building_p_min"]
        else:
            assert f["area_m2"] >= R["park_min_px"] * 100
            assert f["confidence"] >= R["park_confidence_min"]


def test_counts_and_precision_match_the_geojson():
    assert M["finds"] == {c: sum(f["class"] == c for f in FINDS) for c in ("building", "park")}
    assert M["finds_by_hazard"] == {h: sum(f["hazard"] == h for f in FINDS) for h in HAZARDS}
    b = [f["overture_overlap"] for f in FINDS if f["class"] == "building"]
    fp = M["find_precision_vs_overture"]
    assert fp["building_finds_after"] == len(b)
    assert fp["after"] == round(sum(o >= R["overture_overlap_ok"] for o in b) / len(b), 3)
    # the U-Net is already ~97 % precise under the loose legacy rule; the find rules must still raise it.
    # Measured lift 0.983 - 0.966 = 0.017 (bonus/metrics.json), rounded down: a floor, not a target.
    measured_lift = 0.017
    assert fp["after"] >= 0.95
    assert round(fp["after"] - fp["before"], 3) >= measured_lift
    assert fp["after_on_shipped_outlines"] >= 0.95


def test_picks_are_server_checked_with_receipts():
    assert len(PICKS) == M["picked"] == 10
    ledger = {json.loads(line)["call_id"] for line in (ROOT / "data/ledger/calls.jsonl").read_text().splitlines()
              if line.strip()}
    reads = {}
    for cid in M["pick_call_ids"]:
        assert cid in ledger
        reply = json.loads((ROOT / f"data/raw/replies/{cid}.json").read_text())
        assert reply["call_id"] == cid and reply["ok"]
        reads.update({s["id"]: (cid, s["exposure"]) for s in reply["payload"]["sites"]})
    ids = {f["id"] for f in FINDS}
    for p in PICKS:
        cid, ex = reads[p["id"]]
        assert p["id"] in ids
        assert cid in p["receipts"]
        assert p["zone_share"] == round(ex[p["hazard"]]["zone_share"], 3) >= R["pick_server_zone_share_min"]
        assert (ROOT / p["chip"]).exists()
    for fid in M["server_dropped"]:
        assert fid not in ids
