import json
from pathlib import Path

from data.build_power_inputs import demand, solar_mw_per_ha, wind_mw_per_ha
from engine.receipts import apply_receipt, asset_features

SQ = {"type": "Polygon", "coordinates": [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]}


def _site(sid, share=0, outside=False):
    ex = {h: {"modelled": True, "zone_share": share} for h in
          ("landslide", "wildfire", "flood_river", "flood_coast")}
    return {"id": sid, "outside_boundary": outside, "exposure": ex}


def test_features_one_per_asset():
    tiles = {"tiles": [{"id": "A", "geometry": SQ}]}
    plan = {"assets": [{"type": "wind", "tile": "A"}, {"type": "wind", "tile": "A"},
                       {"type": "shelter", "tile": "A"}]}
    assert [f["id"] for f in asset_features(plan, tiles)] == ["wind:A", "shelter:A"]


def test_receipt_writes_call_id_and_flags_failures():
    plan = {"assets": [{"type": "wind", "tile": "A"}, {"type": "solar", "tile": "B"},
                       {"type": "shelter", "tile": "C"}, {"type": "tram_stop", "tile": "D"}]}
    reply = {"call_id": "abc", "payload": {"sites": [_site("A"), _site("solar:B", share=0.1),
                                                     _site("C", outside=True)]}}
    fails = apply_receipt(plan, reply)
    assert plan["assets"][0]["call_id"] == "abc"
    assert all("call_id" not in a for a in plan["assets"][1:])
    assert len(fails) == 3


def test_demand_and_densities():
    d = demand({"tiles": [{"kind": "source", "residents": 8760}, {"kind": "destination", "residents": 5}]})
    assert d["value"] == round(8760 * 4322.993 / 8760 / 1000, 1)
    assert abs(solar_mw_per_ha() - 0.2777) < 1e-3
    assert wind_mw_per_ha() == 0.03


def test_smoke_assets_receipted():
    for p in ("greedy", "cpsat"):
        plan = json.loads(Path(f"runs/smoke/p1_smoketest_{p}_plan.json").read_text())
        assert plan["assets"] and all(a.get("call_id") for a in plan["assets"])
