"""CP-SAT solver (E2, second stage): same strategy.json → plan.json interface as solve_greedy.

Model (docs/LEARNING-LOOP.md §4):
  x_i ∈ {0,1}  vacate source tile i (whole tile)        y_j ∈ {0,1}  open destination j
  f_ij ≥ 0     people from i to j (only arcs within distance_cap)
  Σ_j f_ij = r_i x_i              everyone rehoused
  Σ_i f_ij ≤ cap_j y_j            density cap per destination (spare counts today's residents)
  Σ_j free_j y_j ≤ land_cap        land cap over unbuilt destination land
  Σ_i r_i x_i ≤ relocation_cap     only when a people cap is given (the step simulation has none)
  x_i = 1 for floor tiles (exposed to ≥ 2 movable hazards) when strategy["floor"] is true
  maximise  W·Σ_i x_i e_i − λ·Σ f_ij d_ij − μ·Σ area_j y_j     (integer-scaled)
Deterministic: fixed seed, one worker, time limit from the strategy (default 20 s).
"""
from __future__ import annotations

import math
from typing import Any

from engine import MOVABLE_HAZARDS
from engine.io import haversine_km
from engine.limits import coverage_cap, floor_m2_per_resident, new_home_footprint
from engine.solver import _exposure, _safe, val


def solve_cpsat(strategy: dict[str, Any], tiles_doc: dict[str, Any], seed: int | None = None,
                time_limit_s: float | None = None, lam: float = 0.001, mu: float = 0.01) -> dict[str, Any]:
    from ortools.sat.python import cp_model

    seed = seed if seed is not None else int(strategy.get("seed", 0))
    time_limit_s = time_limit_s if time_limit_s is not None else float(strategy.get("time_limit_s", 20))
    tiles = {t["id"]: t for t in tiles_doc["tiles"] if t["kind"] == "source" or not t.get("outside_boundary")}
    weights = {h: float(strategy.get("weights", {}).get(h, 1.0)) for h in MOVABLE_HAZARDS}
    protect = set(strategy.get("protect_in_place", []))
    reserved = set(strategy.get("reserved_green", []))
    density_cap = float(strategy.get("density_cap") or 0)
    distance_cap = float(strategy.get("distance_cap_km") or 0) or math.inf
    relocation = strategy.get("relocation_cap")
    relocation_cap = int(relocation) if relocation is not None else None  # None: no people cap
    land_cap = float(strategy.get("land_cap_ha") or 0)
    cover_cap = coverage_cap(tiles_doc)
    per = floor_m2_per_resident()["value"]

    S = sorted((t for t in tiles.values() if t["kind"] == "source" and t["id"] not in protect
                and round(t.get("residents", 0)) > 0), key=lambda t: t["id"])
    D = sorted((t for t in tiles.values() if t["kind"] == "destination" and t["id"] not in reserved and _safe(t)),
               key=lambda t: t["id"])

    m = cp_model.CpModel()
    x = {s["id"]: m.NewBoolVar(f"x_{s['id']}") for s in S}
    y = {d["id"]: m.NewBoolVar(f"y_{d['id']}") for d in D}
    cap = {}
    for d in D:
        area = float(d.get("area_ha", 0))
        spare = int(math.floor(density_cap * area)) - round(float(val(d.get("residents")) or 0))
        room = cover_cap * area * 10_000 - float(val(d.get("built_m2")) or 0)
        cap[d["id"]] = max(0, spare) if room > 0 else 0
    dist: dict[tuple[str, str], float] = {}
    f: dict[tuple[str, str], Any] = {}
    for s in S:
        sc = val(s.get("centroid"))
        for d in D:
            km = haversine_km(sc, val(d["centroid"])) if sc else 0.0
            if km <= distance_cap and cap[d["id"]] > 0:
                key = (s["id"], d["id"])
                dist[key] = km
                f[key] = m.NewIntVar(0, int(round(s["residents"])), f"f_{s['id']}_{d['id']}")

    for s in S:
        r = int(round(s["residents"]))
        arcs = [f[k] for k in f if k[0] == s["id"]]
        if arcs:
            m.Add(sum(arcs) == r * x[s["id"]])
        else:
            m.Add(x[s["id"]] == 0)
        # floor (exposed to >= 2 movable hazards) is a strong preference, not a hard constraint: a hard
        # floor can exceed the relocation cap and make the model infeasible (then greedy ran instead)
    for d in D:
        arcs = [f[k] for k in f if k[1] == d["id"]]
        if arcs:
            m.Add(sum(arcs) <= cap[d["id"]] * y[d["id"]])
    m.Add(sum(int(round((float(d.get("area_ha", 0)) - float(val(d.get("built_m2")) or 0) / 10_000) * 100))
              * y[d["id"]] for d in D) <= int(round(land_cap * 100)))
    if relocation_cap is not None:
        m.Add(sum(int(round(s["residents"])) * x[s["id"]] for s in S) <= relocation_cap)

    # λ: exposure units given up per person-km; μ: per hectare opened. Both small, so the cut leads.
    W = 100_000
    floor_w = float(strategy.get("floor_weight", 2.0)) if strategy.get("floor") else 0.0

    def _floor(s):
        z = s.get("in_zone", {})
        return sum(1 for h in MOVABLE_HAZARDS if (z.get(h, {}).get("residents", 0) or 0) > 0) >= 2

    obj = [int(round(W * _exposure(s, weights) * (1 + (floor_w if _floor(s) else 0.0)))) * x[s["id"]] for s in S]
    obj += [-int(round(W * lam * dist[k])) * f[k] for k in f]
    obj += [-int(round(W * mu * float(d.get("area_ha", 0)))) * y[d["id"]] for d in D]
    m.Maximize(sum(obj))

    solver = cp_model.CpSolver()
    solver.parameters.random_seed = seed
    solver.parameters.num_search_workers = 1
    # deterministic time, not wall-clock: a wall-clock stop differs run to run and breaks byte-identical replay
    solver.parameters.max_deterministic_time = time_limit_s
    solver.parameters.max_time_in_seconds = time_limit_s * 20  # loose safety net only
    status = solver.Solve(m)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        raise RuntimeError(f"CP-SAT found no feasible plan (status {solver.StatusName(status)})")

    vacated = [s["id"] for s in S if solver.Value(x[s["id"]])]
    flows = [{"from": k[0], "to": k[1], "people": int(solver.Value(v)), "km": dist[k]}
             for k, v in sorted(f.items()) if solver.Value(v) > 0]
    placed_n: dict[str, int] = {}
    for fl in flows:
        placed_n[fl["to"]] = placed_n.get(fl["to"], 0) + fl["people"]
    by_id = {d["id"]: d for d in D}
    plan: dict[str, Any] = {
        "phase": strategy.get("phase"), "mayor": strategy.get("mayor"),
        "solver": {"name": "cpsat", "seed": seed, "time_limit_s": time_limit_s,
                   "status": solver.StatusName(status)},
        "vacated": vacated,
        "placed": [{"tile": t, "residents": n,
                    "built_m2": new_home_footprint(n, by_id[t], cover_cap, per)["built_m2"]}
                   for t, n in sorted(placed_n.items())],
        "flows": flows, "land_use": [], "assets": [],
    }
    if strategy.get("rewild_vacated"):
        plan["land_use"] = [{"tile": t, "to": "native_forest"} for t in vacated]
    return plan
