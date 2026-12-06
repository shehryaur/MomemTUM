"""Engine tests. The fixture below is a tiny hand-made tile set for tests only; it is never shown
in the twin, README or film (CONTRIBUTING: no synthetic data outside tests)."""
from __future__ import annotations

import copy
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from engine.bulletin import bulletin  # noqa: E402
from engine.brief import build_brief  # noqa: E402
from engine.events import build_events  # noqa: E402
from engine.io import dumps  # noqa: E402
from engine.locks import LockViolation, check  # noqa: E402
from engine.solver import place_shelters, place_solar, solve_greedy  # noqa: E402


def zone(res=0, share=0.0):
    return {"residents": res, "built_m2": 0, "zone_share": share}


def tile(tid, kind, lon, lat, residents=0, area=10.0, landslide=(0, 0.0), wildfire=(0, 0.0), solar=5.0, green=0.0):
    return {
        "id": tid, "kind": kind, "geometry": {"type": "Polygon", "coordinates": []},
        "area_ha": area, "residents": residents, "built_m2": 0,
        "centroid": {"value": [lon, lat], "source": "computed"},
        "in_zone": {"landslide": zone(*landslide), "wildfire": zone(*wildfire),
                    "flood_river": zone(), "flood_coast": zone()},
        "solar_pvout": {"value": solar, "source": "local-grid", "call_id": "test"},
        "green_ha": {"value": green, "source": "local-grid", "call_id": "test"},
        "call_id": f"rs-{tid}",
    }


@pytest.fixture
def tiles():
    return {"grid_call_id": "test", "boundary_ref": "test", "tiles": [
        tile("s1", "source", -71.62, -33.05, residents=1000, landslide=(1000, 1.0), wildfire=(800, 0.8)),
        tile("s2", "source", -71.61, -33.05, residents=500, wildfire=(500, 1.0)),
        tile("s3", "source", -71.60, -33.05, residents=300, landslide=(100, 0.3)),
        tile("d1", "destination", -71.62, -33.06, area=10.0),
        tile("d2", "destination", -71.61, -33.06, area=10.0, solar=6.0),
        tile("d3", "destination", -71.50, -33.10, area=50.0),
    ]}


def strategy(**kw):
    s = {"phase": 1, "mayor": "planner", "seed": 0,
         "weights": {"landslide": 1.0, "wildfire": 1.0, "flood_river": 1.0, "flood_coast": 1.0},
         "density_cap": 100, "distance_cap_km": 5, "relocation_cap": 10_000, "land_cap_ha": 100,
         "reserved_green": [], "protect_in_place": [], "ideas": []}
    s.update(kw)
    return s


def test_greedy_moves_highest_exposure_first_and_passes_locks(tiles):
    plan = solve_greedy(strategy(), tiles)
    assert plan["vacated"][0] == "s1"
    check(plan, tiles)
    moved = sum(f["people"] for f in plan["flows"])
    assert moved == sum(round(t["residents"]) for t in tiles["tiles"] if t["id"] in plan["vacated"])


def test_empty_strategy_moves_nobody(tiles):
    plan = solve_greedy(strategy(relocation_cap=0), tiles)
    assert plan["vacated"] == [] and plan["placed"] == [] and plan["flows"] == []
    check(plan, tiles)


def test_relocation_cap_never_splits_a_tile(tiles):
    plan = solve_greedy(strategy(relocation_cap=900), tiles)
    assert "s1" not in plan["vacated"]  # 1,000 people > cap; whole tiles only
    check(plan, tiles)


def test_protect_in_place_is_respected(tiles):
    plan = solve_greedy(strategy(protect_in_place=["s1"]), tiles)
    assert "s1" not in plan["vacated"]


def test_distance_cap_excludes_far_destination(tiles):
    plan = solve_greedy(strategy(distance_cap_km=3), tiles)
    assert all(f["to"] != "d3" for f in plan["flows"])


def test_deterministic(tiles):
    a = dumps(solve_greedy(strategy(), tiles))
    b = dumps(solve_greedy(strategy(), copy.deepcopy(tiles)))
    assert a == b


@pytest.mark.parametrize("breaker", ["partial", "unsafe_dest", "outside", "unknown", "double", "not_source"])
def test_locks_raise(tiles, breaker):
    plan = solve_greedy(strategy(), tiles)
    t = {x["id"]: x for x in tiles["tiles"]}
    if breaker == "partial":
        plan["flows"][0]["people"] -= 1
    elif breaker == "unsafe_dest":
        t[plan["placed"][0]["tile"]]["in_zone"]["wildfire"]["zone_share"] = 0.2
    elif breaker == "outside":
        t[plan["placed"][0]["tile"]]["outside_boundary"] = True
    elif breaker == "unknown":
        plan["placed"].append({"tile": "zz", "residents": 0, "built_m2": 0})
    elif breaker == "double":
        plan["vacated"].append(plan["vacated"][0])
    elif breaker == "not_source":
        plan["vacated"].append("d3")
    with pytest.raises(LockViolation):
        check(plan, tiles)


def test_events_cover_every_action_with_sources(tiles):
    plan = solve_greedy(strategy(rewild_vacated=True), tiles)
    evs = build_events(plan, tiles)
    kinds = [e["primitive"] for e in evs]
    assert kinds.count("vacate") == len(plan["vacated"])
    assert kinds.count("move") == len(plan["flows"])
    assert kinds.count("land_use") == len(plan["vacated"])
    for e in evs:
        for d in e["delta"].values():
            assert d["source"] in ("receipt", "computed", "local-grid")
            if d["source"] == "receipt":
                assert d["call_id"]


def test_shelters_cover_everyone_within_walk(tiles):
    plan = solve_greedy(strategy(), tiles)
    shelters = place_shelters(plan, tiles, max_walk_m=20_000)
    assert shelters and all(s["type"] == "shelter" for s in shelters)


def test_solar_stops_at_target_and_skips_green(tiles):
    for x in tiles["tiles"]:
        if x["id"] == "d2":
            x["green_ha"]["value"] = 3.0
    plan = {"placed": [], "assets": []}
    solar = place_solar(plan, tiles, target_mw=5.0, mw_per_ha=0.4)
    assert abs(sum(a["mw"] for a in solar) - 5.0) < 1e-9
    assert all(a["tile"] != "d2" for a in solar)


def test_brief_has_no_other_mayor_and_bulletin_short(tiles):
    text = build_brief(1, "gardener", {"city": {"residents": 1800}, "exposure": {"landslide": 1100}},
                       None, ["forest after moves"], {"max_people_moved": 500})
    for other in ("engineer", "neighbour", "planner"):
        assert other not in text.lower()
    sb = {"mayor": "planner", "today": {"landslide": 1100}, "after": {"landslide": 100}, "people_moved": 1000}
    b = bulletin(1, {**sb, "plan": {"vacated": ["s1"]}}, [sb], places={"s1": "Cerro Test"})
    assert "Cerro Test" in b and "1,100 → 100" in b


def test_cpsat_matches_or_beats_greedy_and_passes_locks(tiles):
    pytest.importorskip("ortools")
    from engine.cpsat import solve_cpsat
    from engine.solver import _exposure
    s = strategy(relocation_cap=1600)
    g = solve_greedy(s, tiles)
    c = solve_cpsat(s, tiles, time_limit_s=5)
    check(c, tiles)
    w = s["weights"]
    t = {x["id"]: x for x in tiles["tiles"]}
    cut = lambda p: sum(_exposure(t[i], w) for i in p["vacated"])  # noqa: E731
    assert cut(c) >= cut(g)


def test_cpsat_floor_forces_double_exposed_tiles(tiles):
    pytest.importorskip("ortools")
    from engine.cpsat import solve_cpsat
    c = solve_cpsat(strategy(floor=True, relocation_cap=1000), tiles, time_limit_s=5)
    assert "s1" in c["vacated"]  # landslide + wildfire


def test_cpsat_deterministic(tiles):
    pytest.importorskip("ortools")
    from engine.cpsat import solve_cpsat
    a = dumps(solve_cpsat(strategy(), tiles, time_limit_s=5))
    b = dumps(solve_cpsat(strategy(), copy.deepcopy(tiles), time_limit_s=5))
    assert a == b


def test_run_phase_writes_plan_and_events(tiles, tmp_path):
    from engine.io import write_json, read_json
    from engine.run_phase import run
    tp, sp = tmp_path / "tiles.json", tmp_path / "strategy.json"
    write_json(tp, tiles)
    write_json(sp, strategy(rewild_vacated=True, assets={"shelter_max_walk_m": 20000}))
    plan = run(str(tp), str(sp), str(tmp_path / "out"), solver="greedy")
    assert (tmp_path / "out" / "p1_planner_plan.json").exists()
    assert (tmp_path / "out" / "p1_planner_events.jsonl").read_text().count("\n") >= len(plan["vacated"])
    assert read_json(tmp_path / "out" / "p1_planner_plan.json")["vacated"] == plan["vacated"]


INFRA_FIXTURE = {"measures": {
    "slope_stabilisation": {"hazards": ["landslide"], "cases": ["sudden"], "place": "in-zone source tiles kept in place"},
    "fire_detection": {"hazards": ["wildfire"], "cases": ["warned"], "place": "safe tiles with view of wildfire zones"},
    "seismic_retrofit": {"hazards": ["quake_pga"], "cases": ["sudden"], "place": "all tiles with residents"},
    "lifeline_redundancy": {"hazards": ["quake_pga", "wildfire"], "cases": ["sudden"], "place": "safe tiles"},
    "shelters_and_routes": {"hazards": ["landslide", "wildfire"], "cases": ["warned", "sudden"],
                            "place": "safe tiles within walking distance"},
}}


def test_measures_never_change_exposure_and_cover_only_kept_in_zone(tiles):
    from engine.measures import covered_residents, place_measures
    plan = solve_greedy(strategy(relocation_cap=1000), tiles)  # moves s1 only
    before = dumps(tiles)
    assets = place_measures(plan, tiles, INFRA_FIXTURE, ["slope_stabilisation", "seismic_retrofit", "lifeline_redundancy"])
    assert dumps(tiles) == before  # tiles (receipts) untouched
    cov = covered_residents(plan, tiles, INFRA_FIXTURE, assets)
    # s1 was vacated, so only s3 (kept, landslide 100) can be covered for landslide
    assert cov["landslide"]["value"] == 100 and cov["landslide"]["source"] == "computed"
    # lifeline_redundancy is system-level: claims no per-tile coverage
    assert "lifeline_redundancy" not in cov["wildfire"]["by_measure"]


def test_shelter_capacity_limits_coverage(tiles):
    from engine.measures import covered_residents, place_measures
    plan = solve_greedy(strategy(relocation_cap=0), tiles)
    assets = place_measures(plan, tiles, INFRA_FIXTURE, ["shelters_and_routes"], shelter_walk_m=20000)
    for a in assets:
        a["capacity"] = 600  # a cited capacity would go here
    cov = covered_residents(plan, tiles, INFRA_FIXTURE, assets, shelter_walk_m=20000)
    assert cov["wildfire"]["value"] <= 600 * len(assets)


def test_real_infra_menu_has_a_rule_for_every_measure():
    import json
    from engine.measures import PLACE_RULES
    p = Path(__file__).resolve().parents[2] / "mayors" / "infra.json"
    if not p.exists():
        pytest.skip("mayors/infra.json not merged yet (PR #3)")
    infra = json.loads(p.read_text())
    missing = [m for m, s in infra["measures"].items() if s["place"] not in PLACE_RULES]
    assert not missing, missing


def test_edge_flagged_source_tiles_can_be_vacated_but_not_receive(tiles):
    for x in tiles["tiles"]:
        if x["id"] == "s1":
            x["outside_boundary"] = True  # edge geometry mismatch on a source tile
    plan = solve_greedy(strategy(), tiles)
    assert "s1" in plan["vacated"]
    check(plan, tiles)  # moving people inward never breaks the boundary lock


def test_wind_picks_strongest_safe_tiles_until_target(tiles):
    from engine.solver import place_wind
    for x in tiles["tiles"]:
        x["wind_power_100m"] = {"value": {"d1": 100.0, "d2": 300.0, "d3": 200.0}.get(x["id"], 50.0),
                                "source": "local-grid", "call_id": "test"}
    out = place_wind({"placed": [], "assets": []}, tiles, target_mw=3.0, mw_per_ha=0.2)
    assert out[0]["tile"] == "d2" and abs(sum(a["mw"] for a in out) - 3.0) < 1e-9


def test_transit_covers_everyone_after_move_and_coverage_share(tiles):
    from engine.solver import coverage_share, place_transit, residents_after
    plan = solve_greedy(strategy(), tiles)
    stops = place_transit(plan, tiles, walk_m=20_000)
    plan["assets"] = stops
    assert stops and all(s["tile"] in residents_after(plan, tiles) for s in stops)
    assert coverage_share(plan, tiles, "tram_stop", 20_000)["value"] == 1.0
    assert all(v not in plan["vacated"] for v in [s["tile"] for s in stops])


def test_rooftop_solar_uses_built_area_of_kept_and_new_homes(tiles):
    from engine.solver import place_rooftop_solar
    for x in tiles["tiles"]:
        x["built_m2"] = 10_000 if x["kind"] == "source" else 0
    plan = solve_greedy(strategy(relocation_cap=1000), tiles)  # vacates s1
    plan["placed"] = [dict(p, built_m2=5_000) for p in plan["placed"]]
    out = place_rooftop_solar(plan, tiles, roof_share=0.5, kwp_per_m2=0.2)
    tiles_with = {a["tile"] for a in out}
    assert "s1" not in tiles_with and "s2" in tiles_with
    s2 = next(a for a in out if a["tile"] == "s2")
    assert abs(s2["mw"] - 10_000 * 0.5 * 0.2 / 1000) < 1e-9


def test_liquefaction_destination_is_unsafe_and_locked(tiles):
    for x in tiles["tiles"]:
        if x["id"] == "d1":
            x["liquefaction"] = {"residents": 0, "zone_share": 0.6}
    plan = solve_greedy(strategy(), tiles)
    assert all(p["tile"] != "d1" for p in plan["placed"])
    check(plan, tiles)
    plan["placed"].append({"tile": "d1", "residents": 0, "built_m2": 0})
    with pytest.raises(LockViolation):
        check(plan, tiles)


def test_placed_built_m2_is_the_shared_footprint(tiles):
    from engine.limits import coverage_cap, floor_m2_per_resident, new_home_footprint
    plan = solve_greedy(strategy(), tiles)
    by_id = {t["id"]: t for t in tiles["tiles"]}
    for p in plan["placed"]:
        want = new_home_footprint(p["residents"], by_id[p["tile"]], coverage_cap(tiles),
                                  floor_m2_per_resident()["value"])
        assert p["built_m2"] == want["built_m2"]
        assert want["floors"] >= 4


def test_brief_uses_quake_text_from_inputs():
    text = build_brief(1, "planner", {"quake": "scored through liquefaction: 0 residents today"}, None, [], {})
    assert "scored through liquefaction: 0 residents today" in text and "whole city" not in text


def test_metrics_green_biomass_and_coverage(tiles):
    from engine.metrics import plan_metrics
    from engine.solver import place_shelters, place_transit
    for x in tiles["tiles"]:
        x["biomass_t"] = {"value": 50.0, "source": "local-grid", "call_id": "t"}
        if x["kind"] == "destination":
            x["green_ha"]["value"] = 5.0
    plan = solve_greedy(strategy(rewild_vacated=True), tiles)
    plan["assets"] = place_shelters(plan, tiles, 20_000) + place_transit(plan, tiles, 20_000)
    m = plan_metrics(plan, tiles, 1000.0, 9000.0, shelter_walk_m=20_000, transit_walk_m=20_000)
    assert m["green_ha"]["lost_under_homes"] > 0 and m["green_ha"]["gained_by_rewilding"] > 0
    assert m["biomass_t"]["after"] < 9000
    assert m["shelter_coverage"]["value"] == 1.0 and m["transit_coverage"]["value"] == 1.0
    assert all(s["capacity"] == 0 for s in plan["assets"] if s["type"] == "shelter")  # no cited capacity → not claimed


def test_firebreak_is_not_counted_as_green(tiles):
    from engine.metrics import plan_metrics
    plan = solve_greedy(strategy(rewild_vacated=True), tiles)
    tid = "s2"  # 10 ha, no green today
    fire = {**plan, "land_use": [{"tile": tid, "to": "firebreak"}]}
    forest = {**plan, "land_use": [{"tile": tid, "to": "native_forest"}]}
    args = (tiles, 1000.0, 9000.0)
    kw = {"shelter_walk_m": 500, "transit_walk_m": 500}
    assert plan_metrics(fire, *args, **kw)["green_ha"]["gained_by_rewilding"] == 0
    assert plan_metrics(forest, *args, **kw)["green_ha"]["gained_by_rewilding"] == 10.0
