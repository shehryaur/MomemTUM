import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CALL_ID = re.compile(r"^[0-9a-f]{16}$")


def _known_call_ids() -> set:
    ids = {p.stem for p in (ROOT / "data" / "raw" / "replies").glob("*.json")}
    for ledger in (ROOT / "data" / "ledger").glob("*.jsonl"):
        ids |= set(re.findall(r'"call_id":\s*"([0-9a-f]{16})"', ledger.read_text(encoding="utf-8")))
    return ids


def _projects() -> list:
    return json.loads((ROOT / "twin/public/layers/projects.json").read_text(encoding="utf-8"))["projects"]


def test_every_number_has_a_valid_source():
    known = _known_call_ids()
    for p in _projects():
        assert p["numbers"], p["id"]
        for n in p["numbers"]:
            s = n["source"]
            ok = s == "assumption" or s.startswith("computed:") or (CALL_ID.match(s) and s in known)
            assert ok, (p["id"], n)


def test_ids_unique_and_counts_match_plan():
    plan = json.loads((ROOT / "runs/final/adopted_plan.json").read_text(encoding="utf-8"))
    projects = _projects()
    ids = [p["id"] for p in projects]
    assert len(ids) == len(set(ids))
    for kind, key in (("measure", "measures"), ("asset", "assets"), ("land_use", "land_use")):
        assert sum(p["kind"] == kind for p in projects) == len(plan[key])
    assert len(projects) == len(plan["measures"]) + len(plan["assets"]) + len(plan["land_use"])


def test_positions_deterministic_and_near_tile_centroid():
    tiles = {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}
    seen = set()
    for p in _projects():
        lon, lat = tiles[p["tile"]]["centroid"]["value"]
        assert abs(lon - p["lon"]) < 0.002 and abs(lat - p["lat"]) < 0.002, p["id"]
        assert (p["lon"], p["lat"]) not in seen, p["id"]
        seen.add((p["lon"], p["lat"]))


def test_adoption_has_big_numbers():
    a = json.loads((ROOT / "twin/public/layers/adoption.json").read_text(encoding="utf-8"))
    for k in ("adopted", "today", "today_built", "after", "after_built", "people_moved", "biomass_t", "green_ha", "power"):
        assert k in a


def _numbers_in(node) -> list:
    if isinstance(node, bool):
        return []
    if isinstance(node, (int, float)):
        return [float(node)]
    items = node.values() if isinstance(node, dict) else node if isinstance(node, list) else []
    return [v for item in items for v in _numbers_in(item)]


def test_call_id_values_are_in_their_receipt():
    tiles = {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}
    for p in _projects():
        tile = tiles[p["tile"]]
        grid = {(f["call_id"], f["value"]) for f in tile.values()
                if isinstance(f, dict) and f.get("call_id") and isinstance(f.get("value"), (int, float))}
        for n in p["numbers"]:
            s, v = n["source"], n["value"]
            if not CALL_ID.match(s):
                continue
            if v is None:
                assert n["name"] == "Site safety check", (p["id"], n)
                continue
            if (s, v) in grid:
                continue
            reply = json.loads((ROOT / "data/raw/replies" / f"{s}.json").read_text(encoding="utf-8"))
            assert any(abs(x - v) <= 0.5 for x in _numbers_in(reply.get("payload", reply))), (p["id"], n)


def test_plan_item_values_never_carry_a_call_id():
    for p in _projects():
        for n in p["numbers"]:
            if n["name"] in ("Power", "Energy", "Energy per year") or n["name"].startswith("Residents newly covered"):
                assert n["source"].startswith("computed:"), (p["id"], n)


def test_adoption_sources_and_liquefaction():
    a = json.loads((ROOT / "twin/public/layers/adoption.json").read_text(encoding="utf-8"))
    assert a["sources"]["today"] == "533b3725f338e2f4" and a["sources"]["after"] == "computed:scoring/adopt.py"
    for k in ("today", "today_built", "after", "after_built"):
        assert "liquefaction" in a[k]
