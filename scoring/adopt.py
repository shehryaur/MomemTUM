"""Final adoption by the judges' rubric, over the four finished phase-5 plans.

The council's recorded history (runs/final/p*_hybrid_*) is left as it is. This step rebuilds
each mayor's cumulative phase-5 plan (phase-4 adopted plan + that mayor's phase-5 tiles, the
same merge the council uses), scores it against today, and adopts by the brief's Hazard-proof
rule, hazard by hazard, people AND buildings:

  1. gate: fewer people and fewer buildings than today in each movable hazard (landslide, wildfire,
     river flood, coastal flood);
  2. most of the 8 cells (4 hazards x people, buildings) won (lowest among the candidates);
  3. least biomass lost (Sustainable); 4. name.

The adopted plan then gets the same phase-5 finishing the council gives its winner (power,
transit, measures), and is written to runs/final/adopted_plan.json with its scoreboard and
the full table in adoption.json.

    uv run --with ortools python -m scoring.adopt
"""

from __future__ import annotations

import json
from pathlib import Path

from engine import MOVABLE_HAZARDS
from engine.io import read_json, write_json
from engine.measures import covered_residents, place_measures
from engine.solver import place_transit
from mayors.council import INFRA, MAYORS, merge, metrics, proof
from mayors.power import power_up
from scoring.score import load_tiles, score, today_from_check_city

ROOT = Path(__file__).resolve().parent.parent
RUN = ROOT / "runs/final"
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
    base = read_json(RUN / "p4_hybrid_plan.json")
    plans, boards = {}, {}
    for m in MAYORS:
        step = read_json(RUN / f"p5_{m}_plan.json")
        plans[m] = merge(base, step, m)
        boards[m] = score(tiles, plans[m], today)
        boards[m].update(metrics(plans[m], tiles_doc))
    p = pick(boards)
    a = p["adopted"]
    plan = json.loads(json.dumps(plans[a]))
    board = {**boards[a], "mayor": "adopted", "adopted_from": a, "rule": RULE}
    board.update(power_up(plan, tiles_doc, ROOT))
    plan["assets"] += place_transit(plan, tiles_doc, walk_m=600)
    board.update(metrics(plan, tiles_doc))
    st = read_json(RUN / f"p5_{a}_strategy.json")
    walk = st["assets"]["shelter_max_walk_m"]
    plan["measures"] = place_measures(plan, tiles_doc, INFRA, st["measures"], shelter_walk_m=walk)
    board["within_reach"] = covered_residents(plan, tiles_doc, INFRA, plan["measures"],
                                              shelter_walk_m=walk)
    board["proof"] = proof(plan, tiles)
    return {"plan": plan, "board": board, "adoption": {**p, "boards": {
        m: {"after": b["after"], "after_built": b["after_built"], "today": b["today"],
            "today_built": b["today_built"], "people_moved": b["people_moved"],
            "biomass_t": b["biomass_t"]} for m, b in boards.items()}}}


def main() -> None:
    r = build()
    write_json(ADOPTED_PLAN, r["plan"])
    write_json(ADOPTED_BOARD, r["board"])
    write_json(ADOPTION, r["adoption"])
    a = r["adoption"]
    print(f"adopted {a['adopted']}  cells won {a['cells_won']}  gate {a['gate']}")


if __name__ == "__main__":
    main()
