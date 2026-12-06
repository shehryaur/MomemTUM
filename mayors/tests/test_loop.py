"""A4 mayor loop: record with a stub model, replay without it, byte-identical outputs."""

import json

import pytest

from mayors import loop
from mayors.strategy import INFRA, RULE_PREFIX


def reply(mayor: str, relocation: int = 20000) -> str:
    p = RULE_PREFIX[mayor]
    return json.dumps({
        "weights": {"landslide": 1.0, "wildfire": 0.8, "flood_river": 0.5, "flood_coast": 0.5},
        "relocation_cap": relocation, "distance_cap_km": 5.0, "density_cap": 150,
        "land_cap_ha": 500, "floor": True, "protect_in_place": [], "reserved_green": [],
        "rewild_vacated": True, "measures": sorted(INFRA["measures"]),
        "assets": {"shelter_max_walk_m": 500, "solar_mw_target": "none", "transit": True},
        "ideas": [{"text": "Native fire belt above Cerro La Cruz", "reason": f"{p}1"}],
        "reasons": {"weights": f"{p}1", "caps": f"{p}2", "measures": f"{p}3"}})


@pytest.fixture
def tmp_root(tmp_path, monkeypatch):
    monkeypatch.setattr(loop, "ROOT", tmp_path)
    return tmp_path


def _outputs(root, run):
    return {p.name: p.read_bytes() for p in sorted((root / "runs" / run).iterdir())}


def test_record_then_replay_is_byte_identical(tmp_root, monkeypatch):
    calls = []

    def stub(system, user, model):
        mayor = next(m for m in loop.MAYORS if f"for the {m.title()}" in user)
        calls.append(mayor)
        # first engineer reply breaks the budget, so the retry path is recorded too
        if mayor == "engineer" and calls.count("engineer") == 1:
            return reply(mayor, relocation=10**9)
        return reply(mayor)

    monkeypatch.setattr(loop, "ask_claude", stub)
    loop.run("t", solver="greedy")
    first = _outputs(tmp_root, "t")
    assert calls.count("engineer") == 2 and len(calls) == 5
    rec = json.loads((tmp_root / "mayors/replies/t/p1_engineer.json").read_text())
    assert len(rec["attempts"]) == 2 and "rejected" in rec["attempts"][1]["user"]

    monkeypatch.setattr(loop, "ask_claude", lambda *a: pytest.fail("replay called the model"))
    loop.run("t", replay=True, solver="greedy")
    assert _outputs(tmp_root, "t") == first

    events = (tmp_root / "runs/t/p1_planner_events.jsonl").read_text().splitlines()
    assert events and all(json.loads(e)["llm"]["response_file"] == "mayors/replies/t/p1_planner.json"
                          for e in events)


def test_replay_refuses_a_changed_prompt(tmp_root, monkeypatch):
    monkeypatch.setattr(loop, "ask_claude", lambda s, u, m: reply(
        next(x for x in loop.MAYORS if f"for the {x.title()}" in u)))
    loop.run("t", solver="greedy", mayors=("planner",))
    monkeypatch.setattr(loop, "phase_budget", lambda _: {"relocation_cap": 1, "land_cap_ha": 1})
    with pytest.raises(RuntimeError, match="prompt changed"):
        loop.run("t", replay=True, solver="greedy", mayors=("planner",))


def test_phase_budget_is_a_fifth():
    b = loop.phase_budget({"city": {"safe_land_ha": {"value": 3561}}})
    assert b == {"relocation_cap": 43969, "land_cap_ha": 712}


def test_committed_run_r1_replays_deterministically(tmp_root):
    """r1's replies are the record; its committed outputs predate the density/coverage/footprint
    rules (FIX-SPEC 5a-5d), so replay is compared to a second replay, not to old bytes."""
    import shutil

    real = loop.Path(__file__).resolve().parents[2]
    if not (real / "mayors/replies/r1").exists():
        pytest.skip("run r1 not recorded")
    shutil.copytree(real / "mayors/replies/r1", tmp_root / "mayors/replies/r1")
    loop.run("r1", replay=True)
    first = _outputs(tmp_root, "r1")
    loop.run("r1", replay=True)
    assert _outputs(tmp_root, "r1") == first
    # the recorded replies are still read verbatim, never re-asked
    strat = json.loads((tmp_root / "runs/r1/p1_engineer_strategy.json").read_text())
    rec = json.loads((tmp_root / "mayors/replies/r1/p1_engineer.json").read_text())
    assert strat["mayor"] == rec["mayor"]
