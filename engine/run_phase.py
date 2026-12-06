"""Run one phase for one mayor: strategy.json + tiles.json → plan.json, events.jsonl (locks checked).

    uv run --with ortools python -m engine.run_phase \
        --tiles data/derived/tiles.json --strategy runs/r1/p1_planner_strategy.json \
        --out runs/r1 [--solver cpsat|greedy] [--shelter-walk-m 500] [--solar-mw 0 --mw-per-ha 0]

Scoring is NOT done here: hand plan.json to scoring/score.py (machine A).
The solver falls back to greedy if CP-SAT finds no feasible plan, and says so in plan.solver.
"""
from __future__ import annotations

import argparse
from pathlib import Path

from engine.events import build_events, write_events
from engine.io import read_json, write_json
from engine.locks import check
from engine.solver import place_shelters, place_solar, solve_greedy


def run(tiles_path: str, strategy_path: str, out_dir: str, solver: str = "cpsat",
        shelter_walk_m: float | None = None, solar_mw: float = 0.0, mw_per_ha: float = 0.0,
        llm: dict | None = None) -> dict:
    tiles = read_json(tiles_path)
    strategy = read_json(strategy_path)
    if solver == "cpsat":
        try:
            from engine.cpsat import solve_cpsat
            plan = solve_cpsat(strategy, tiles)
        except RuntimeError as e:
            plan = solve_greedy(strategy, tiles)
            plan["solver"]["fallback_reason"] = str(e)
    else:
        plan = solve_greedy(strategy, tiles)

    walk = shelter_walk_m if shelter_walk_m is not None else (strategy.get("assets") or {}).get("shelter_max_walk_m")
    if walk:
        plan["assets"] += place_shelters(plan, tiles, max_walk_m=float(walk))
    if solar_mw and mw_per_ha:
        plan["assets"] += place_solar(plan, tiles, target_mw=solar_mw, mw_per_ha=mw_per_ha)

    check(plan, tiles)  # raises LockViolation: a broken plan is never written
    tag = f"p{plan['phase']}_{plan['mayor']}"
    out = Path(out_dir)
    write_json(out / f"{tag}_plan.json", plan)
    write_events(out / f"{tag}_events.jsonl", build_events(plan, tiles, llm=llm))
    return plan


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tiles", required=True)
    ap.add_argument("--strategy", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--solver", choices=["cpsat", "greedy"], default="cpsat")
    ap.add_argument("--shelter-walk-m", type=float, default=None)
    ap.add_argument("--solar-mw", type=float, default=0.0)
    ap.add_argument("--mw-per-ha", type=float, default=0.0)
    a = ap.parse_args()
    plan = run(a.tiles, a.strategy, a.out, a.solver, a.shelter_walk_m, a.solar_mw, a.mw_per_ha)
    moved = sum(f["people"] for f in plan["flows"])
    print(f"{plan['mayor']} phase {plan['phase']}: {plan['solver']['name']} · vacated {len(plan['vacated'])} tiles · "
          f"moved {moved:,} · placed on {len(plan['placed'])} tiles · {len(plan['assets'])} assets · locks OK")


if __name__ == "__main__":
    main()
