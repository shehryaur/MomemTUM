"""Tests for the step simulation (mayors/sim.py, docs/SIM-STEPS.md, contract in runs/sim/run.json).

The committed run is the record: these tests check its shape, its locks, that every step number has
a receipt, and that --replay reproduces it byte for byte (a 2-step slice, in a temp dir).
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

import mayors.sim as sim

ROOT = Path(__file__).resolve().parents[1]
RUN = ROOT / "runs/sim/run.json"
WORLDS = ("engineer", "gardener", "neighbour", "planner", "hybrid")


@pytest.fixture(scope="module")
def doc() -> dict:
    if not RUN.exists():
        pytest.skip("runs/sim/run.json not recorded")
    return json.loads(RUN.read_text())


def test_meta_and_horizon(doc: dict) -> None:
    meta = doc["meta"]
    assert meta["step_years"] == sim.STEP_YEARS == 4
    assert meta["start_year"] == sim.START_YEAR
    assert sim.MAX_STEPS == 18
    assert meta["max_steps"] == len(doc["worlds"]["hybrid"]) == sim.MAX_STEPS
    assert [s["year"] for s in doc["worlds"]["hybrid"]] == [sim.year(k)
                                                            for k in range(1, meta["max_steps"] + 1)]
    assert meta["seeds"] == [0]
    assert set(doc["worlds"]) == set(WORLDS)
    assert len(doc["winner_by_step"]) == meta["max_steps"]
    for key in ("step_definition", "step_sources", "budgets", "replay_note"):
        assert meta[key]


def test_budgets_are_cited() -> None:
    from engine.limits import land_per_step
    tiles_doc = json.loads((ROOT / "data/derived/tiles.json").read_text())
    land = land_per_step(tiles_doc, sim.MAX_STEPS)
    budgets = sim.budgets(land)
    assert budgets["people_per_step"] == {
        "value": None, "kind": "none",
        "source": "no cap: the brief removes money and committees (FINAL-BRIEF); density and free land pace the moves"}
    b = budgets["land_ha_per_step"]
    assert b["source"] == land["source"] and b["kind"] == "assumption"
    assert b["value"] == round(land["value"], 2)
    dest = [t for t in tiles_doc["tiles"] if t["kind"] == "destination" and not t.get("outside_boundary")]
    free = sum(t["area_ha"] for t in dest) - sum(
        (t["built_m2"]["value"] if isinstance(t["built_m2"], dict) else t["built_m2"]) for t in dest) / 10_000
    assert b["value"] == pytest.approx(free / sim.MAX_STEPS, abs=0.01)


def test_locks_hold_every_step(doc: dict) -> None:
    today = doc["today"]["residents"]
    for world, steps in doc["worlds"].items():
        prev_vacated: list[str] = []
        for s in steps:
            sb = s["scoreboard"]
            assert sb["residents_total"] == today, (world, s["step"])
            assert sb["people_moved"] == sb["housed"], (world, s["step"])
            assert sb["locks_ok"] is True
            vacated = s["vacated"]
            assert set(prev_vacated) <= set(vacated), (world, s["step"])
            assert len(set(vacated)) == len(vacated)
            assert not set(vacated) & {b["tile"] for b in s["built"]}
            assert len(s["built"]) == len({b["tile"] for b in s["built"]})
            prev_vacated = vacated


def test_cumulative_and_monotone(doc: dict) -> None:
    for world, steps in doc["worlds"].items():
        moved, prev = 0, 0
        for s in steps:
            prev = moved
            moved = s["scoreboard"]["people_moved"]
            assert moved >= prev, world
        assert moved == steps[-1]["scoreboard"]["people_moved"]


def test_caps_respected(doc: dict) -> None:
    from engine.limits import land_per_step
    land = round(land_per_step(json.loads((ROOT / "data/derived/tiles.json").read_text()),
                               sim.MAX_STEPS)["value"], 2)
    for world, steps in doc["worlds"].items():
        for s in steps:
            p = s["policy"]["params"]
            if not p:
                continue
            assert "relocation_cap" not in p, (world, s["step"])  # no people cap, anywhere
            assert p["people_cap"] == "none", (world, s["step"])
            assert p["land_cap_ha"] <= land, (world, s["step"])


def test_every_number_has_a_receipt(doc: dict) -> None:
    """Each move, build and asset names its tile's read_sites call; each scoreboard lists the
    calls it sums; a mayor's policy numbers come from its recorded reply (the budget caps)."""
    for world, steps in doc["worlds"].items():
        for s in steps:
            for d in s["decisions"]:
                assert d.get("receipt"), (world, s["step"], d)
                if d["primitive"] != "none":
                    r = d["receipt"]
                    assert r.startswith(("computed:", "assumption:")) or len(r) == 16, r
            if s["decisions"][0]["primitive"] == "none":
                assert s["decisions"][0]["reason"].startswith(("no further moves:", "no move this step:"))
                assert s["llm"] is None
                continue
            assert s["scoreboard"]["receipts"], (world, s["step"])
            receipts = set(s["scoreboard"]["receipts"])
            for d in s["decisions"]:
                r = d.get("receipt", "")
                if d["primitive"] in ("vacate", "build"):
                    assert r in receipts, (world, s["step"], d["tile"])
                else:  # a service or rewilded tile: its tile's call, not a people tile
                    assert len(r) == 16 or r.startswith(("computed:", "assumption:")), r
            assert s["llm"] and s["llm"]["response_file"].startswith("mayors/replies/sim/s0/")


def test_hybrid_picks_a_mayor(doc: dict) -> None:
    for s in doc["worlds"]["hybrid"]:
        if s["decisions"][0]["primitive"] == "none":
            continue
        assert s["picked_from"] in ("engineer", "gardener", "neighbour", "planner")
        assert s["pick_reason"].startswith("§7:")


def test_winner_by_step_uses_the_adopt_rubric(doc: dict) -> None:
    for w in doc["winner_by_step"]:
        assert w["mayor"] in ("engineer", "gardener", "neighbour", "planner")
        assert isinstance(w["gate"], bool)
        # cells_won lists the mayors that passed the gate (all of them only in the fallback ranking)
        assert w["mayor"] in w["cells_won"]
        assert w["cells_won"][w["mayor"]] == max(w["cells_won"].values())
        assert "scoring/adopt.py" in w["rule"] or "Hazard-proof" in w["rule"]


def test_replay_is_byte_identical(tmp_path, monkeypatch, doc: dict) -> None:
    """Replaying the same recorded replies reproduces the committed steps byte for byte."""
    out = tmp_path / "runs/sim"
    out.mkdir(parents=True)
    shutil.copy(ROOT / "runs/sim/recorded_at.txt", out / "recorded_at.txt")
    replies = ROOT / "mayors/replies/sim/s0"
    monkeypatch.setattr(sim, "run_paths", lambda run_id, seed: (out, replies))
    first = sim.run("sim", replay=True, steps=2)
    raw = (out / "run.json").read_bytes()
    second = sim.run("sim", replay=True, steps=2)
    assert (out / "run.json").read_bytes() == raw
    for world in WORLDS:
        assert first["worlds"][world] == second["worlds"][world]
        assert first["worlds"][world][:2] == doc["worlds"][world][:2]


def test_twin_layer_if_built() -> None:
    p = ROOT / "twin/public/layers/sim.json"
    if not p.exists():
        pytest.skip("twin/public/layers/sim.json not built")
    raw = p.read_bytes()
    assert len(raw) < 3_000_000, "sim.json must stay small (< 3 MB)"
    layer = json.loads(raw)
    assert set(layer) >= {"meta", "today", "worlds", "winner_by_step"}
    assert layer["worlds"]["hybrid"]
