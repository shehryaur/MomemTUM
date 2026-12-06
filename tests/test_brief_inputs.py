"""A8: brief_inputs.json rebuilds byte-identically and every number traces to a receipt."""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOC = json.loads((ROOT / "data/derived/brief_inputs.json").read_text())
TILES = json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]


def test_rebuild_is_byte_identical():
    out = subprocess.run([sys.executable, str(ROOT / "data/build_brief_inputs.py")],
                         capture_output=True, text=True, check=True).stdout
    assert out == (ROOT / "data/derived/brief_inputs.json").read_text()


def test_every_number_has_a_source():
    for k, v in {**DOC["city"], **DOC["exposure"]}.items():
        assert v["source"] in ("receipt", "computed"), k
        if v["source"] == "receipt":
            assert (ROOT / f"data/raw/replies/{v['call_id']}.json").exists(), k
        else:
            assert v["formula"], k
    assert all(n["source"] == "computed" and n["formula"] for n in DOC["neighbourhoods"])


def test_neighbourhoods_partition_the_populated_source_tiles():
    named = [t for n in DOC["neighbourhoods"] for t in n["tiles"]]
    assert len(named) == len(set(named))
    populated = {t["id"] for t in TILES if t["kind"] == "source" and round(t["residents"]) > 0}
    assert set(named) == populated


def test_neighbourhood_exposure_adds_up_to_the_city():
    for h, v in DOC["exposure"].items():
        total = sum(n["exposure"][h] for n in DOC["neighbourhoods"])
        assert abs(total - v["value"]) <= len(DOC["neighbourhoods"]), h


def test_engine_brief_renders_with_real_names():
    sys.path.insert(0, str(ROOT))
    from engine.brief import build_brief

    text = build_brief(1, "planner", DOC, None, [], {"relocation_cap": 20000})
    assert DOC["neighbourhoods"][0]["name"] in text and "264,210" in text
