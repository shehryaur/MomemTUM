import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CALL_ID = re.compile(r"^[0-9a-f]{16}$")


def _known_call_ids() -> set:
    ids = {p.stem for p in (ROOT / "data" / "raw" / "replies").glob("*.json")}
    for ledger in (ROOT / "data" / "ledger").glob("*.jsonl"):
        for line in ledger.read_text(encoding="utf-8").splitlines():
            if line.strip():
                row = json.loads(line)
                if isinstance(row, dict) and row.get("call_id"):
                    ids.add(row["call_id"])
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


def test_positions_near_tile_centroid_and_unique():
    tiles = {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}
    seen = set()
    for p in _projects():
        lon, lat = tiles[p["tile"]]["centroid"]["value"]
        assert abs(lon - p["lon"]) < 0.002 and abs(lat - p["lat"]) < 0.002, p["id"]
        assert (p["lon"], p["lat"]) not in seen, p["id"]
        seen.add((p["lon"], p["lat"]))


def test_adoption_has_big_numbers():
    a = json.loads((ROOT / "twin/public/layers/adoption.json").read_text(encoding="utf-8"))
    assert isinstance(a["people_moved"], (int, float)) and a["people_moved"] > 0
    for k, field in (("biomass_t", "after"), ("green_ha", "after")):
        assert isinstance(a[k][field], (int, float)) and a[k][field] > 0, k
    for k in ("today", "today_built"):
        assert all(isinstance(v, (int, float)) and v >= 0 for v in a[k].values()), k
        assert any(v > 0 for v in a[k].values()), k
    for k in ("after", "after_built"):
        assert all(isinstance(v, (int, float)) and v >= 0 for v in a[k].values()), k
    assert a["adopted"] and a["power"]["clean_mw"]["value"] > 0


def _numbers_in(node) -> list:
    if isinstance(node, bool):
        return []
    if isinstance(node, (int, float)):
        return [float(node)]
    items = node.values() if isinstance(node, dict) else node if isinstance(node, list) else []
    return [v for item in items for v in _numbers_in(item)]


ZONE_NAMES = {"coastal flood": "flood_coast", "river flood": "flood_river", "landslide": "landslide", "wildfire": "wildfire"}


def _reply_numbers(call_id: str) -> list:
    reply = json.loads((ROOT / "data/raw/replies" / f"{call_id}.json").read_text(encoding="utf-8"))
    return _numbers_in(reply.get("payload", reply))


def test_call_id_values_equal_their_receipt_field():
    """Each receipted number equals (after the stated rounding) the exact field it names."""
    tiles = {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}
    for p in _projects():
        tile = tiles[p["tile"]]
        grid = {(f["call_id"], f["value"]) for f in tile.values()
                if isinstance(f, dict) and f.get("call_id") and isinstance(f.get("value"), (int, float))}
        for n in p["numbers"]:
            s, v, name = n["source"], n["value"], n["name"]
            if not CALL_ID.match(s):
                continue
            if v is None:
                assert name == "Site safety check", (p["id"], n)
                continue
            if (s, v) in grid:
                continue
            if name in ("Residents of this tile today", "Residents who live here today"):
                raw = tile["residents"]
            elif " in the " in name and name.endswith(" zone today"):
                raw = tile["in_zone"][ZONE_NAMES[name.split(" in the ")[1][: -len(" zone today")]]]["residents"]
            elif name == "Worst-case water level to hold out":
                assert any(abs(x - v) < 1e-9 for x in _reply_numbers(s)), (p["id"], n)
                continue
            else:
                raise AssertionError(("unmapped receipted number", p["id"], n))
            assert s == tile["call_id"], (p["id"], n)
            assert v == round(raw), (p["id"], n)
            assert any(abs(x - raw) < 0.01 for x in _reply_numbers(s)), (p["id"], n)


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
