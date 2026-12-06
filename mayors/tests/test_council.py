"""A5 council: multi-phase record then frozen replay gives byte-identical outputs."""

import json

import pytest

from mayors import council, loop
from mayors.tests.test_loop import reply


@pytest.fixture
def tmp_root(tmp_path, monkeypatch):
    for d in ("data/derived", "data/raw/replies"):
        (tmp_path / d).mkdir(parents=True)
    for f in ("data/derived/tiles.json", "data/derived/brief_inputs.json"):
        (tmp_path / f).write_bytes((loop.ROOT / f).read_bytes())
    (tmp_path / "mayors").mkdir()
    pin = loop.ROOT / "data/derived/power_inputs.json"
    (tmp_path / "data/derived/power_inputs.json").write_bytes(pin.read_bytes())
    for c in json.loads(pin.read_text())["asset_receipts"]["read_sites"]:
        f = f"data/raw/replies/{c}.json"
        (tmp_path / f).write_bytes((loop.ROOT / f).read_bytes())
    monkeypatch.setattr(loop, "ROOT", tmp_path)
    return tmp_path


def _tree(root):
    return {str(p.relative_to(root)): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


def stub(system, user, model):
    mayor = next(m for m in loop.MAYORS if f"for the {m.title()}" in user)
    body = json.loads(reply(mayor, relocation=8000))
    if "Council bulletin" in user:
        return json.dumps({"lessons": ["keep the fire belt"], "decisions": [], "strategy": body})
    return json.dumps(body)


def test_frozen_rerun_is_byte_identical(tmp_root, monkeypatch):
    monkeypatch.setattr(loop, "ask_claude", stub)
    s = council.run_seed("t", 0, False, loop.MODEL, "greedy", phases=2)
    first = _tree(tmp_root / "runs")
    replies = _tree(tmp_root / "mayors")
    monkeypatch.setattr(loop, "ask_claude", lambda *a: pytest.fail("replay called the model"))
    council.run_seed("t", 0, True, loop.MODEL, "greedy", phases=2)
    assert _tree(tmp_root / "runs") == first and _tree(tmp_root / "mayors") == replies
    p1, p2 = s["phases"]
    assert p2["people_moved"] > p1["people_moved"]  # phase 2 adds tiles on top of phase 1
    plan = json.loads((tmp_root / "runs/t/p2_hybrid_plan.json").read_text())
    assert len(set(plan["vacated"])) == len(plan["vacated"])
    board = json.loads((tmp_root / "runs/t/p2_hybrid_scoreboard.json").read_text())
    assert board["demand_mw"]["value"] > 0 and "clean_mwh_per_year" in board
    assert (tmp_root / "runs/t/bulletin_p2.md").read_text().startswith("PHASE 2")


def test_hybrid_pick_floor_then_band_then_regret():
    c = {"a": {"cut": 100, "worst_off": 50, "floor_left": 10, "moved": 5},
         "b": {"cut": 99.5, "worst_off": 40, "floor_left": 10, "moved": 6},
         "c": {"cut": 200, "worst_off": 10, "floor_left": 20, "moved": 1}}
    p = council.hybrid_pick(c)
    assert p["floor_tier"] == ["a", "b"] and p["band"] == ["a", "b"] and p["adopted"] == "b"
