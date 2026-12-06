"""PLAN §8 guards (ideas from the four-mayors repo, no code copied).

Do-nothing control: a plan that moves nobody scores exactly today, and every recorded mayor
plan in every phase must beat it, so the control ranks last.

Leak guard: no mayor's prompt carries another mayor's reply (strategy, lessons, decisions)
or the scoring rules. The council bulletin's numbers are allowed (Delphi controlled feedback).
"""

import glob
import json
from pathlib import Path

import pytest

from mayors.strategy import MAYORS, PROMPTS, system_prompt
from scoring.score import load_tiles, score, today_from_check_city

ROOT = Path(__file__).resolve().parent.parent
TILES = load_tiles(str(ROOT / "data/derived/tiles.json"))
TODAY = today_from_check_city(str(ROOT / "data/raw/replies/533b3725f338e2f4.json"))
SCORING_TELLS = ("zone_share", "today - vacated", "today − vacated", "scoring/score.py",
                 "def score", "check_locks")


def _control(phase: int, mayor: str = "control") -> dict:
    plan = {"phase": phase, "mayor": mayor, "vacated": [], "placed": [], "flows": []}
    return score(TILES, plan, TODAY)


def test_do_nothing_scores_today():
    board = _control(1)
    assert board["people_moved"] == 0
    assert all(board["after"][h] == round(TODAY["residents"][h])
               for h in board["after"] if h in TODAY["residents"])


def _boards():
    for path in sorted(glob.glob(str(ROOT / "runs/*/p*_scoreboard.json"))):
        run = Path(path).parent.name
        if run == "smoke":
            continue
        yield pytest.param(path, id=f"{run}/{Path(path).name}")


@pytest.mark.parametrize("path", list(_boards()))
def test_every_plan_beats_do_nothing(path):
    board = json.loads(Path(path).read_text())
    control = _control(board["phase"])["after"]
    shared = [h for h in board["after"] if h in control]
    assert sum(board["after"][h] for h in shared) < sum(control[h] for h in shared), \
        f"{path} does no better than moving nobody"


def test_system_prompt_has_only_its_own_persona():
    persona = {m: (PROMPTS / f"{m}.md").read_text() for m in MAYORS}
    for m in MAYORS:
        sp = system_prompt(m)
        assert persona[m] in sp
        assert not any(persona[o] in sp for o in MAYORS if o != m)
        assert not any(t in sp for t in SCORING_TELLS)


def _replies():
    return sorted(glob.glob(str(ROOT / "mayors/replies/**/p*_*.json"), recursive=True))


def test_no_prompt_leaks_another_mayor_or_the_scorer():
    files = _replies()
    if not files:
        pytest.skip("no recorded replies")
    by_dir: dict[Path, dict[str, list[str]]] = {}
    for f in files:
        rec = json.loads(Path(f).read_text())
        texts = by_dir.setdefault(Path(f).parent, {})
        texts.setdefault(rec["mayor"], []).extend(a["text"] for a in rec["attempts"])
    bad = []
    for f in files:
        rec = json.loads(Path(f).read_text())
        others = by_dir[Path(f).parent]
        for a in rec["attempts"]:
            prompt = rec["system"] + a["user"]
            if any(t in prompt for t in SCORING_TELLS):
                bad.append(f"{f}: scoring rule in prompt")
            for o, texts in others.items():
                if o == rec["mayor"]:
                    continue
                if any(len(t) > 80 and t.strip()[:200] in prompt for t in texts):
                    bad.append(f"{f}: carries {o}'s reply")
    assert bad == []
