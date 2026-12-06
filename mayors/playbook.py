"""playbook.json: trigger -> action rules, each tested against the recorded council runs.

For every (seed, phase, mayor) step: gain = exposure cut added this phase per person moved this
phase (cumulative mayor plan minus the adopted plan of the phase before; all from scoreboards).
A tactic is a strategy setting; mayors/council.flip_tactic flips one per mayor per phase (seeded,
recorded) so both arms exist. A rule is "tested" when both arms appear in every seed; the verdict
is do / avoid when the sign agrees in every seed, else mixed. The metric only sees exposure per
person moved, so tactics that change no move (transit) can differ only through which steps got
flipped: read those verdicts as no evidence of benefit, not as harm. Numbers are copied from
the scoreboards; text is templated here, never written by an LLM.

    python -m mayors.playbook --run final
"""

from __future__ import annotations

import argparse
import statistics
from pathlib import Path

from engine import MOVABLE_HAZARDS
from engine.io import read_json, write_json
from mayors.strategy import RANGES

ROOT = Path(__file__).resolve().parent.parent

TACTICS = {
    "floor": ("a tile is exposed to two or more hazards", "vacate it first (floor on)",
              lambda s: s["floor"]),
    "rewild_vacated": ("a tile is vacated", "rewild it as native forest",
                       lambda s: s["rewild_vacated"]),
    "transit": ("people are rehoused", "add tram stops where they now live",
                lambda s: s["assets"]["transit"]),
    "near_moves": ("choosing destinations", "keep moves within the median distance cap",
                   None),
    "dense": ("safe land is scarce", "build above the median density cap", None),
    "landslide_first": ("both landslide and wildfire threaten", "weight landslide above wildfire",
                        lambda s: s["weights"]["landslide"] > s["weights"]["wildfire"]),
}


def _cut(board: dict) -> int:
    return sum(board["today"][h] - board["after"][h] for h in MOVABLE_HAZARDS)


def steps(run_dir: Path) -> list[dict]:
    out = []
    for sdir in sorted([run_dir, *run_dir.parent.glob(run_dir.name + "_s*")]):
        seed = int(sdir.name.rsplit("_s", 1)[1]) if "_s" in sdir.name else 0
        k = 1
        prev_cut, prev_moved = 0, 0
        while (sdir / f"p{k}_hybrid_scoreboard.json").exists():
            for b in sorted(sdir.glob(f"p{k}_*_scoreboard.json")):
                mayor = b.name.split("_")[1]
                if mayor == "hybrid":
                    continue
                board = read_json(b)
                moved = board["people_moved"] - prev_moved
                out.append({"seed": seed, "phase": k, "mayor": mayor,
                            "strategy": read_json(sdir / f"p{k}_{mayor}_strategy.json"),
                            "gain": (_cut(board) - prev_cut) / moved if moved else 0.0,
                            "file": str(b.relative_to(ROOT))})
            h = read_json(sdir / f"p{k}_hybrid_scoreboard.json")
            prev_cut, prev_moved = _cut(h), h["people_moved"]
            k += 1
    return out


def build(run_id: str) -> dict:
    run_dir = ROOT / "runs" / run_id
    st = steps(run_dir)
    med_d = statistics.median(s["strategy"]["distance_cap_km"] for s in st)
    med_rho = statistics.median(s["strategy"]["density_cap"] for s in st)
    tests = dict(TACTICS)
    tests["near_moves"] = (TACTICS["near_moves"][0], "halve the distance cap from its maximum",
                           lambda s: s["distance_cap_km"] < RANGES["distance_cap_km"][1])
    tests["dense"] = (*TACTICS["dense"][:2], lambda s: s["density_cap"] > med_rho)
    rules = []
    for name, (trigger, action, has) in tests.items():
        per_seed = {}
        for seed in sorted({s["seed"] for s in st}):
            on = [s["gain"] for s in st if s["seed"] == seed and has(s["strategy"])]
            off = [s["gain"] for s in st if s["seed"] == seed and not has(s["strategy"])]
            if on and off:
                per_seed[seed] = {"with": round(statistics.mean(on), 4), "n_with": len(on),
                                  "without": round(statistics.mean(off), 4),
                                  "n_without": len(off)}
        signs = {v["with"] > v["without"] for v in per_seed.values()}
        tested = len(per_seed) == len({s["seed"] for s in st})
        if name == "rewild_vacated":
            verdict = "fixed on (design assumption, not tested)"
        elif not tested:
            verdict = "untested"
        else:
            verdict = ("do" if signs == {True} else "avoid") if len(signs) == 1 else "mixed"
        rules.append({"id": name, "trigger": trigger, "action": action, "verdict": verdict,
                      "tested": tested,
                      "evidence": {"metric": "exposure cut per person moved, per phase step",
                                   "per_seed": per_seed, "runs": f"runs/{run_id}, runs/{run_id}_s*",
                                   "source": "computed from scoreboards (tile receipts)"}})
    meta = {"median_distance_cap_km": med_d, "median_density_cap": med_rho, "steps": len(st)}
    return {"run": run_id, "meta": meta, "rules": rules}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="final")
    a = ap.parse_args()
    pb = build(a.run)
    write_json(ROOT / "runs" / a.run / "playbook.json", pb)
    for r in pb["rules"]:
        print(f"{r['verdict']:9} {r['id']}")


if __name__ == "__main__":
    main()
