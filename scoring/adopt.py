"""Final adoption by the judges' rubric, over the step simulation's five finished worlds.

The council's recorded history (runs/final/p*_hybrid_*) is left as it is. This step reads the
final plan of each sandbox and of the hybrid from runs/sim step 18, scores them against today,
and adopts by the brief's Hazard-proof rule, hazard by hazard, people AND buildings:

  1. gate: fewer people and fewer buildings than today in each movable hazard (landslide, wildfire,
     river flood, coastal flood);
  2. most of the 8 cells (4 hazards x people, buildings) won (lowest among the candidates);
  3. least biomass lost (Sustainable); 4. name.

The worlds' final plans already carry the finishing the simulation gives each horizon plan
(power, transit, measures). The adopted one is written to runs/final/adopted_plan.json with its
scoreboard and the full table in adoption.json, which records that it came from runs/sim step 18
and which world won.

    uv run --with ortools python -m scoring.adopt
"""

from __future__ import annotations

import json
from pathlib import Path

from engine import MOVABLE_HAZARDS
from engine.io import read_json, write_json
from engine.measures import covered_residents
from engine.power import power_summary
from engine.receipts import apply_receipt
from mayors.council import INFRA, MAYORS, lenses, metrics, proof
from mayors.power import close_gap, land_split, receipt_ids
from scoring.score import load_tiles, score, today_from_check_city

ROOT = Path(__file__).resolve().parent.parent
RUN = ROOT / "runs/final"
SIM = ROOT / "runs/sim"
STEP = 18
ADOPTED_PLAN = RUN / "adopted_plan.json"
ADOPTED_BOARD = RUN / "adopted_scoreboard.json"
ADOPTION = RUN / "adoption.json"
CHECK_CITY = ROOT / "data/raw/replies/533b3725f338e2f4.json"
RULE = ("brief Hazard-proof rubric: gate fewer people and buildings than today in each of landslide, wildfire, "
        "river flood and coastal flood; "
        "then most hazard x (people, buildings) cells won; then least biomass lost")


def _v(x):
    return x["value"] if isinstance(x, dict) else x


def cells(board: dict) -> dict[str, float]:
    out = {}
    for h in MOVABLE_HAZARDS:
        out[f"{h}.people"] = _v(board["after"][h])
        out[f"{h}.buildings_m2"] = _v(board["after_built"][h])
    return out


def pick(boards: dict[str, dict]) -> dict:
    gate = {}
    for m, b in boards.items():
        gate[m] = all(_v(b["after"][h]) < _v(b["today"][h]) and
                      _v(b["after_built"][h]) < _v(b["today_built"][h]) for h in MOVABLE_HAZARDS)
    table = {m: cells(b) for m, b in boards.items()}
    keys = next(iter(table.values())).keys()
    passed = [m for m in boards if gate[m]]
    if not passed:
        raise ValueError("no plan passes the hazard gate (fewer people and buildings than today)")
    won = {m: sum(1 for k in keys if table[m][k] == min(table[o][k] for o in passed)) for m in passed}
    biomass = {m: _v(boards[m]["biomass_t"]["lost"]) for m in passed}
    adopted = min(passed, key=lambda m: (-won[m], biomass[m], m))
    return {"adopted": adopted, "rule": RULE, "gate": gate, "cells": table, "cells_won": won,
            "biomass_lost_t": biomass}


def build() -> dict:
    tiles_doc = read_json(ROOT / "data/derived/tiles.json")
    tiles = load_tiles(str(ROOT / "data/derived/tiles.json"))
    today = today_from_check_city(str(CHECK_CITY))
    doc = read_json(SIM / "run.json")
    if len(doc["worlds"]["hybrid"]) != STEP:
        raise ValueError(f"runs/sim has {len(doc['worlds']['hybrid'])} steps, expected {STEP}")
    plans, boards = {}, {}
    for m in (*MAYORS, "hybrid"):
        plans[m] = read_json(SIM / "final" / f"{m}_plan.json")
        boards[m] = score(tiles, plans[m], today)
        boards[m].update(metrics(plans[m], tiles_doc))
    p = pick(boards)
    a = p["adopted"]
    plan = json.loads(json.dumps(plans[a]))
    board = {**boards[a], "mayor": "adopted", "adopted_from": a, "rule": RULE}
    summary = power_summary(plan, tiles_doc)
    board.update(summary)
    # close_gap adds a storage asset; run it on a copy, the plan already has sim's storage.
    board.update(close_gap(json.loads(json.dumps(plan)), summary))
    board["land_split"] = land_split(plan, tiles_doc)
    st_path = SIM / "final" / f"{a}_strategy.json"
    if st_path.exists():
        st = read_json(st_path)
        walk = st["assets"]["shelter_max_walk_m"]
        board["within_reach"] = covered_residents(plan, tiles_doc, INFRA, plan.get("measures", []),
                                                  shelter_walk_m=walk)
    board["proof"] = proof(plan, tiles)
    fl = lenses(tiles, plan, board)["floor_left"]
    board["floor_left"] = {"value": fl, "source": "computed:mayors/council.py lenses"}
    board["floor_met"] = {"value": fl == 0, "source": "computed:mayors/council.py lenses"}
    # Re-prove every asset of the adopted plan against the saved read_sites replies (a copy:
    # the saved plan keeps the call_ids the simulation already wrote).
    ids = receipt_ids(ROOT)
    checked = json.loads(json.dumps(plan))
    replies = [read_json(ROOT / f"data/raw/replies/{c}.json") for c in ids]
    board["asset_receipts"] = {
        "read_sites": ids, "failures": apply_receipt(checked, replies, tiles_doc),
        "receipted": sum(1 for a in checked["assets"] if a.get("call_id")),
        "assets": sum(1 for a in plan["assets"] if a["type"] != "tram_stop"),
        "assets_scope": "assets placed up to power_up; tram stops are added afterwards by "
                        "scoring/adopt.py and are not counted here"}
    adoption = {**p,
                "came_from": "runs/sim step 18",
                "source": "runs/sim step 18",
                "step": STEP,
                "winner": a,
                "winner_kind": "hybrid" if a == "hybrid" else "sandbox",
                "computed_by": "scoring/adopt.py on runs/sim step 18's five plans, today from check_city "
                               "533b3725f338e2f4",
                "boards": {m: {"after": b["after"], "after_built": b["after_built"],
                               "today": b["today"], "today_built": b["today_built"],
                               "people_moved": b["people_moved"], "biomass_t": b["biomass_t"]}
                           for m, b in boards.items()}}
    return {"plan": plan, "board": board, "adoption": adoption}


def main() -> None:
    r = build()
    write_json(ADOPTED_PLAN, r["plan"])
    write_json(ADOPTED_BOARD, r["board"])
    write_json(ADOPTION, r["adoption"])
    a = r["adoption"]
    print(f"adopted {a['adopted']}  cells won {a['cells_won']}  gate {a['gate']}")


if __name__ == "__main__":
    main()
