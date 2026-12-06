"""Which limit stops new moves at phase 5? Re-solve p5 with each cap relaxed in turn.

Takes the p5 §7 winner's strategy on the tiles left after the p4 winner's plan and reports
people moved per variant. Writes runs/<run>/p5_binding.json.

    uv run --with ortools python -m mayors.binding --run final
"""

from __future__ import annotations

import argparse

from engine.io import read_json, write_json
from engine.solver import solve_greedy
from mayors import loop
from mayors.council import remaining_tiles
from mayors.strategy import RANGES


def solve(strategy: dict, tiles: dict) -> dict:
    try:
        from engine.cpsat import solve_cpsat
        return solve_cpsat(strategy, tiles)
    except RuntimeError:
        return solve_greedy(strategy, tiles)


def probe(run_dir: str) -> dict:
    root = loop.ROOT
    out = root / "runs" / run_dir
    tiles_doc = read_json(root / "data/derived/tiles.json")
    left = remaining_tiles(tiles_doc, read_json(out / "p4_hybrid_plan.json"))
    winner = read_json(out / "p5_hybrid_scoreboard.json")["adopted_from"]
    base = read_json(out / f"p5_{winner}_strategy.json")
    free_ha = sum(t["area_ha"] for t in left["tiles"] if t["kind"] == "destination")
    variants = {
        "as_chosen": {},
        "distance_cap_km": {"distance_cap_km": RANGES["distance_cap_km"][1]},
        "density_cap": {"density_cap": RANGES["density_cap"][1]},
        "land_cap_ha": {"land_cap_ha": free_ha},
    }
    res = {}
    for name, change in variants.items():
        plan = solve({**base, **change}, left)
        res[name] = {"change": change, "people_moved": sum(f["people"] for f in plan["flows"]),
                     "solver": plan["solver"]["name"]}
    gain = {k: v["people_moved"] - res["as_chosen"]["people_moved"]
            for k, v in res.items() if k != "as_chosen"}
    binding = max(gain, key=lambda k: (gain[k], k)) if any(gain.values()) else None
    return {"run": run_dir, "winner": winner, "base": {k: base[k] for k in
            ("distance_cap_km", "density_cap", "land_cap_ha", "relocation_cap")},
            "variants": res, "binding": binding, "source": "computed (solver re-run)"}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="final")
    a = ap.parse_args()
    for d in (a.run, f"{a.run}_s1", f"{a.run}_s2"):
        r = probe(d)
        write_json(loop.ROOT / "runs" / d / "p5_binding.json", r)
        print(d, r["binding"], {k: v["people_moved"] for k, v in r["variants"].items()})


if __name__ == "__main__":
    main()
