"""Quality-Diversity archive (PLAN §6, MAP-Elites style): the best plan per cell of
people moved x safe land used, over every plan the council solved (all seeds, phases, mayors).

Quality = total exposure cut (sum of tile receipts via the scoreboards). Cells are fixed bins
(design choice): 10,000 people x 100 ha. Writes runs/<run>/frontier.json.

    python -m mayors.frontier --run final
"""

from __future__ import annotations

import argparse
from pathlib import Path

from engine.io import read_json, write_json

ROOT = Path(__file__).resolve().parent.parent
MOVED_BIN, HA_BIN = 10_000, 100
SCORED = ("landslide", "wildfire", "flood_river", "flood_coast")


def build(run_id: str) -> dict:
    run_dir = ROOT / "runs" / run_id
    cells: dict[tuple[int, int], dict] = {}
    for d in sorted([run_dir, *run_dir.parent.glob(run_id + "_s*")]):
        for f in sorted(d.glob("p*_*_scoreboard.json")):
            if "_hybrid_" in f.name:
                continue
            b = read_json(f)
            cut = sum(b["today"][h] - b["after"][h] for h in SCORED)
            key = (b["people_moved"] // MOVED_BIN, int(b["safe_ha_used"] // HA_BIN))
            row = {"people_moved": b["people_moved"], "safe_ha_used": b["safe_ha_used"],
                   "cut": cut, "after": b["after"], "floor_left": b.get("floor_left"),
                   "scoreboard": str(f.relative_to(ROOT))}
            if key not in cells or (cut, -b["people_moved"]) > (cells[key]["cut"],
                                                                -cells[key]["people_moved"]):
                cells[key] = {"cell": {"moved_bin": key[0] * MOVED_BIN,
                                       "ha_bin": key[1] * HA_BIN}, **row}
    archive = [cells[k] for k in sorted(cells)]
    front, best = [], -1
    for c in sorted(archive, key=lambda c: (c["people_moved"], -c["cut"])):
        if c["cut"] > best:
            front.append(c["scoreboard"])
            best = c["cut"]
    return {"run": run_id, "bins": {"people_moved": MOVED_BIN, "safe_ha_used": HA_BIN},
            "quality": "exposure cut, landslide + wildfire + flood_river + flood_coast",
            "source": "computed from scoreboards (tile receipts)", "archive": archive,
            "pareto_by_people_moved": front}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="final")
    a = ap.parse_args()
    fr = build(a.run)
    write_json(ROOT / "runs" / a.run / "frontier.json", fr)
    print(f"{len(fr['archive'])} cells, {len(fr['pareto_by_people_moved'])} on the frontier")


if __name__ == "__main__":
    main()
