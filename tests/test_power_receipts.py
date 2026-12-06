import json
from pathlib import Path

from data.build_power_inputs import demand, solar_mw_per_ha, wind_mw_per_ha
from engine.receipts import apply_receipt, asset_features

SQ = {"type": "Polygon", "coordinates": [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]}


def _site(sid, share=0, outside=False, liq=0):
    ex = {h: {"modelled": True, "zone_share": share} for h in
          ("landslide", "wildfire", "flood_river", "flood_coast")}
    ex["liquefaction"] = {"modelled": True, "zone_share": liq}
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


def test_receipt_rejects_liquefaction_and_unproven_liquefaction():
    plan = {"assets": [{"type": "shelter", "tile": "A"}, {"type": "shelter", "tile": "B"},
                       {"type": "shelter", "tile": "C"}]}
    noliq = _site("C")
    del noliq["exposure"]["liquefaction"]
    reply = {"call_id": "abc", "payload": {"sites": [_site("A", liq=0.6), _site("B"), noliq]}}
    fails = apply_receipt(plan, reply)
    assert [a.get("call_id") for a in plan["assets"]] == [None, "abc", None]
    assert any("liquefaction" in f for f in fails) and len(fails) == 2
    # with tiles.json proving C has no liquefaction, C passes
    plan2 = {"assets": [{"type": "shelter", "tile": "C"}]}
    assert apply_receipt(plan2, {"call_id": "x", "payload": {"sites": [noliq]}},
                         {"tiles": [{"id": "C", "liquefaction": {"residents": 0, "zone_share": 0}}]}) == []


def test_demand_and_densities():
    d = demand({"tiles": [{"kind": "source", "residents": 8760}, {"kind": "destination", "residents": 5}]})
    assert d["value"] == round(8760 * 4322.993 / 8760 / 1000, 1)
    assert abs(solar_mw_per_ha() - 0.2777) < 1e-3
    assert wind_mw_per_ha() == 0.03


def test_smoke_assets_receipted():
    for p in ("greedy", "cpsat"):
        plan = json.loads(Path(f"runs/smoke/p1_smoketest_{p}_plan.json").read_text())
        assert plan["assets"] and all(a.get("call_id") for a in plan["assets"] if a["type"] != "rooftop_solar")


def test_power_summary_smoke():
    from engine.power import power_summary
    tiles = json.loads(Path("data/derived/tiles.json").read_text())
    plan = json.loads(Path("runs/smoke/p1_smoketest_cpsat_plan.json").read_text())
    s = power_summary(plan, tiles)
    assert s["demand_mw"]["value"] == 130.4
    assert s["demand_mwh_per_year"]["value"] > 130.4 * 8760
    assert s["peak_demand_mw"]["value"] > s["demand_mwh_per_year"]["value"] / 8760
    by = s["clean_mwh_per_year"]["by_type"]
    assert s["clean_mwh_per_year"]["value"] == sum(by.values()) or abs(
        s["clean_mwh_per_year"]["value"] - sum(by.values())) <= 2
    assert s["peak_covered"] == (s["storage"]["mw"] == 0)
