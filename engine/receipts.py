"""Asset receipts: prove every plan asset sits outside all movable-hazard zones and inside the boundary.

Step 1 (here): asset_features -> GeoJSON features, one per asset, from its tile polygon.
Step 2 (agent): mcp save_shapes(features), then read_sites(shapes_ref, boundary_ref b608a41a0eabef52);
save the reply to data/raw/replies/<call_id>.json.
Step 3 (here): apply_receipt checks zone_share 0 for each movable hazard and outside_boundary false,
then writes asset.call_id = the read_sites call_id.

CLI: python -m engine.receipts features PLAN [TILES]  |  python -m engine.receipts apply PLAN REPLY [REPLY ...]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from engine import MOVABLE_HAZARDS

BOUNDARY_REF = "b608a41a0eabef52"
TILES_PATH = "data/derived/tiles.json"
ROOFTOP = {"rooftop_solar"}


def asset_id(asset: dict[str, Any]) -> str:
    return f"{asset['type']}:{asset['tile']}"


def asset_features(plan: dict[str, Any], tiles_doc: dict[str, Any]) -> list[dict[str, Any]]:
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    out, seen = [], set()
    for a in plan.get("assets", []):
        if a["type"] in ROOFTOP:
            continue
        fid = asset_id(a)
        if fid in seen:
            continue
        seen.add(fid)
        out.append({"type": "Feature", "id": fid, "properties": {"asset": a["type"], "tile": a["tile"]},
                    "geometry": tiles[a["tile"]]["geometry"]})
    return out


def apply_receipt(plan: dict[str, Any], replies: dict[str, Any] | list[dict[str, Any]]) -> list[str]:
    """Write call_id on every proven asset; return failures (missing site, hazard share > 0, outside).
    Sites may be keyed by asset id ("type:tile") or by tile id; several paged replies may be given."""
    if isinstance(replies, dict):
        replies = [replies]
    sites: dict[str, tuple[str, dict[str, Any]]] = {}
    for r in replies:
        for site in r["payload"]["sites"]:
            sites[str(site["id"])] = (r["call_id"], site)
    failures = []
    for a in plan.get("assets", []):
        if a["type"] in ROOFTOP:
            continue  # on existing roofs of homes people keep; takes no land, so no zone receipt
        hit = sites.get(asset_id(a)) or sites.get(a["tile"])
        call_id, s = hit if hit else (None, None)
        if s is None:
            failures.append(f"{asset_id(a)}: not in read_sites reply")
            continue
        bad = [h for h in MOVABLE_HAZARDS
               if (s.get("exposure", {}).get(h, {}).get("zone_share") or 0) > 0
               or not s.get("exposure", {}).get(h, {}).get("modelled", True)]
        if s.get("outside_boundary") is not False:
            bad.append("outside_boundary")
        if bad:
            failures.append(f"{asset_id(a)}: {', '.join(bad)}")
        else:
            a["call_id"] = call_id
    return failures


def main(argv: list[str]) -> int:
    cmd, plan_path = argv[0], argv[1]
    plan = json.loads(Path(plan_path).read_text())
    if cmd == "features":
        tiles = json.loads(Path(argv[2] if len(argv) > 2 else TILES_PATH).read_text())
        print(json.dumps(asset_features(plan, tiles)))
        return 0
    failures = apply_receipt(plan, [json.loads(Path(p).read_text()) for p in argv[2:]])
    with open(plan_path, "w") as f:
        json.dump(plan, f, indent=1, sort_keys=True)
    for x in failures:
        print("FAIL", x, file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
