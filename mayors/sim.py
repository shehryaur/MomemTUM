"""Step simulation (SIM-SPEC, shared contract): four isolated sandboxes and one hybrid city.

One step is one four-year mayoral term (docs/SIM-STEPS.md): the hazard layers are fixed, a step
changes only who and what stands in them.  Each step:

- every sandbox mayor proposes alone on its own city copy, bound by its persona, with a per-step
  safe-land budget (there is no people cap: money and committees are removed); only its own brief,
  results and lessons reach it;
- the four mayors also propose on the hybrid's state, and the hybrid adopts one proposal by the
  §7 rule (mayors/council.py hybrid_pick);
- the scoring/adopt.py rubric ranks the sandboxes' states (winner_by_step).

Replies are recorded under mayors/replies/<run>/s<seed>/ and replayed verbatim (--replay).
The solver is CP-SAT with a fixed seed (engine/cpsat.py: one worker, deterministic).
"""
from __future__ import annotations

import argparse
import json
import shutil
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from engine import MOVABLE_HAZARDS
from engine.brief import build_brief
from engine.io import read_json, write_json
from engine.limits import densest_tile, floor_m2_per_resident, highest_coverage_tile, land_per_step
from engine.measures import place_measures
from engine.power import power_summary
from engine.run_phase import run as run_phase
from engine.solver import place_transit
from mayors import loop
from mayors.council import INFRA, hybrid_pick, lenses, merge, metrics, remaining_tiles
from mayors.power import power_up
from mayors.strategy import MAYORS, RANGES, StrategyError
from scoring.adopt import RULE as ADOPT_RULE
from scoring.adopt import cells
from scoring.adopt import pick as adopt_pick
from scoring.score import load_tiles, score, today_from_check_city

ROOT = Path(__file__).resolve().parent.parent
TILES = ROOT / "data/derived/tiles.json"
BRIEF_INPUTS = ROOT / "data/derived/brief_inputs.json"
CHECK_CITY = "data/raw/replies/533b3725f338e2f4.json"

# docs/SIM-STEPS.md: one step is one Chilean mayoral term; the horizon ends at the last whole term
# before the furthest hazard year (2100 sea level).  Budgets are caps, not quotas.
START_YEAR = 2026
STEP_YEARS = 4
MAX_STEPS = 18


def step_definition(land_ha: float) -> str:
    return ("one four-year mayoral term: a delivery period in which the mayor opens up to "
            f"{land_ha:g} ha of safe land; there is no cap on how many people are rehoused "
            "(money and committees are removed); hazard layers stay fixed")
STEP_SOURCES = [
    {"claim": "Chilean mayors serve four-year terms; a term is the decision unit",
     "source": "Elections in Chile (Wikipedia)", "url": "https://en.wikipedia.org/wiki/Elections_in_Chile"},
    {"claim": "The 2014 Valparaiso fire destroyed 2,900+ homes; MINVU's multisectoral reconstruction ran 2014-2021",
     "source": "MINVU, Incendio Valparaiso 2014", "url": "https://www.minvu.gob.cl/reconstruccion/incendio-valparaiso-2014/"},
    {"claim": "Two years after the 2024 megafire, MINVU reported 481 homes delivered and 938 in execution",
     "source": "MINVU Seremi balance, Mar 2026 (Quinta Vision Ahora)",
     "url": "https://www.quintavisionahora.cl/2026/03/06/balance-reconstruccion-megaincendio-valparaiso-minvu/"},
    {"claim": "Christchurch's residential red zone acquired and cleared 8,000+ properties over a decade",
     "source": "Residential red zone (Wikipedia)", "url": "https://en.wikipedia.org/wiki/Residential_red_zone"},
    {"claim": "Adaptive policy pathways review decisions on a long cycle (the Dutch Delta Programme; its site states no step length, so none is claimed)",
     "source": "Delta Programme", "url": "https://english.deltaprogramma.nl/"},
    {"claim": "Dynamic adaptive policy pathways (Haasnoot et al. 2013)",
     "source": "Global Environmental Change 23(2)", "url": "https://doi.org/10.1016/j.gloenvcha.2012.12.006"},
]
def budgets(land: dict[str, Any]) -> dict[str, Any]:
    return {
        "people_per_step": {
            "value": None,
            "source": "no cap: the brief removes money and committees (FINAL-BRIEF); density and free land pace the moves",
            "kind": "none",
        },
        "land_ha_per_step": {
            "value": round(land["value"], 2),
            "source": land["source"],
            "kind": "assumption",
        },
    }


SOLVER = "cpsat"


def _v(x: Any) -> Any:
    """A brief input is either a number or {"value", "source"}."""
    return x["value"] if isinstance(x, dict) else x


def year(step: int) -> int:
    return START_YEAR + step * STEP_YEARS


def run_paths(run_id: str, seed: int) -> tuple[Path, Path]:
    """(output dir, replies dir), same layout as mayors/loop.py: seed 0 is the plain run name."""
    suffix = "" if seed == 0 else f"_s{seed}"
    return ROOT / f"runs/{run_id}{suffix}", ROOT / f"mayors/replies/{run_id}/s{seed}"


def rel(path: Path) -> str:
    try:
        return str(path.resolve().relative_to(ROOT))
    except ValueError:  # a temp dir outside the repo (tests replay into one)
        return str(path)


def has_exposed(tiles_doc: dict[str, Any], plan: dict[str, Any]) -> bool:
    """Is there a source tile with people still in a movable hazard's zone, and a safe destination?"""
    left = remaining_tiles(tiles_doc, plan)
    exposed = any(t["kind"] == "source" and round(t.get("residents", 0)) > 0
                  and any(float(t.get("in_zone", {}).get(h, {}).get("residents", 0) or 0) > 0
                          for h in MOVABLE_HAZARDS)
                  for t in left["tiles"])
    dest = any(t["kind"] == "destination" and not t.get("outside_boundary") for t in left["tiles"])
    return exposed and dest


def no_moves_reason(tiles_doc: dict[str, Any], plan: dict[str, Any]) -> str:
    left = remaining_tiles(tiles_doc, plan)
    if not any(t["kind"] == "destination" and not t.get("outside_boundary") for t in left["tiles"]):
        return "no safe destination tile left inside the boundary"
    return "no exposed residents left"


def step_head(step: int, hybrid: bool, land_ha: float) -> str:
    where = ("the hybrid world: all four mayors propose on the same city each step and the best "
             "proposal by the rule in §7 is adopted" if hybrid else
             "a sandbox world where you are the only mayor: no other mayor sees or changes this city")
    return (
        f"This is {where}. One step is one four-year mayoral term (step {step} of {MAX_STEPS}, "
        f"{year(step) - STEP_YEARS}-{year(step)}). Hazard layers are fixed; a step changes only who and what stands in "
        f"them. Your step budget is at most {land_ha:g} ha of safe land opened; there is no cap on "
        f"people rehoused. Caps are limits, not quotas."
    )


def own_lessons(steps: list[dict[str, Any]]) -> list[str]:
    """Up to three code-written lines from this world's own past steps (never another mayor's)."""
    out = []
    for s in steps[-3:]:
        if s["decisions"] and s["decisions"][0]["primitive"] == "none":
            out.append(f"step {s['step']}: no further moves ({s['decisions'][0]['reason']})")
            continue
        after = s["scoreboard"]["after"]
        out.append(
            f"step {s['step']}: moved {s['scoreboard']['moved_this_step']:,} people; left in harm's way: "
            + ", ".join(f"{h.replace('_', ' ')} {after.get(h, 0):,}" for h in MOVABLE_HAZARDS))
    return out


def step_brief(step: int, mayor: str, inputs: dict[str, Any], board: dict[str, Any],
               lessons: list[str], hybrid: bool, land_ha: float, density_max: float) -> str:
    text = build_brief(step, mayor, inputs, board, lessons, {"land_cap_ha": land_ha})
    text = text.replace(f"# Phase {step} brief", f"# Step {step} brief")
    text = text.replace("## This phase's budget", "## This step's budget")
    limits = (f"\n\n## City limits (computed from receipts, not chosen)\n"
              f"- density cap: {density_max:.2f} people/ha (the densest tile today); a higher request is clamped\n"
              f"- no cap on people moved: the brief removes money and committees\n")
    return step_head(step, hybrid, land_ha) + "\n\n" + text + limits


def policy_record(strategy: dict[str, Any]) -> dict[str, Any]:
    params = {k: strategy[k] for k in (
        "weights", "distance_cap_km", "density_cap", "land_cap_ha", "floor",
        "protect_in_place", "reserved_green", "rewild_vacated", "measures", "assets") if k in strategy}
    for k in ("escalation", "experiment", "density_clamp"):
        if k in strategy:
            params[k] = strategy[k]
    params["people_cap"] = "none"
    s = strategy
    summary = (f"{s['mayor']}: no people cap, {s['density_cap']:g}/ha, "
               f"{s['distance_cap_km']:g} km, floor {'on' if s['floor'] else 'off'}")
    if s.get("density_clamp"):
        summary += f" (density clamped from {s['density_clamp']['from']:g})"
    return {"summary": summary, "params": params, "ideas": s["ideas"]}


def decisions(tiles: dict[str, dict[str, Any]], step_plan: dict[str, Any]) -> list[dict[str, Any]]:
    """Each tile move once: one vacate per source tile, one build per destination."""
    out: list[dict[str, Any]] = []
    tos: dict[str, set[str]] = {}
    for f in step_plan.get("flows", []):
        tos.setdefault(f["from"], set()).add(f["to"])
    for tid in step_plan["vacated"]:
        d = {"primitive": "vacate", "tile": tid, "people": round(tiles[tid]["residents"]),
             "reason": "rehoused this term off hazard-exposed ground", "receipt": tiles[tid]["call_id"]}
        if len(tos.get(tid, ())) == 1:
            d["to"] = next(iter(tos[tid]))
        out.append(d)
    for p in step_plan["placed"]:
        out.append({"primitive": "build", "tile": p["tile"], "people": p["residents"],
                    "reason": "new home on safe land", "receipt": tiles[p["tile"]]["call_id"]})
    for a in step_plan.get("assets", []):
        out.append({"primitive": a["type"], "tile": a["tile"],
                    "reason": "service placed where people live after the move",
                    "receipt": a.get("call_id") or tiles.get(a["tile"], {}).get("call_id") or "computed:engine/solver.py"})
    for u in step_plan.get("land_use", []):
        out.append({"primitive": "rewild", "tile": u["tile"],
                    "reason": "vacated land returned to native cover (design choice, not a data claim)",
                    "receipt": tiles.get(u["tile"], {}).get("call_id") or "computed:engine/solver.py"})
    return out


def residents_total(today_residents: int, board: dict[str, Any]) -> int:
    """The receipted city population, held by the plan's lock (everyone moved is housed)."""
    return int(round(today_residents)) - int(board["people_moved"]) + int(board["housed"])


def make_step(step: int, mayor: str, strategy: dict[str, Any] | None, step_plan: dict[str, Any] | None,
              board: dict[str, Any], merged: dict[str, Any], tiles: dict[str, dict[str, Any]],
              tiles_doc: dict[str, Any], today_residents: int, llm: dict[str, Any] | None,
              before: dict[str, Any], picked: dict[str, Any] | None = None,
              error: str | None = None) -> dict[str, Any]:
    met = metrics(merged, tiles_doc)
    if step_plan is None:
        reason = (f"no move this step: {error}" if error
                  else f"no further moves: {no_moves_reason(tiles_doc, merged)}")
        dec = [{"primitive": "none", "reason": reason}]
        policy = {"summary": dec[0]["reason"], "params": {}, "ideas": []}
    else:
        dec = decisions(tiles, step_plan)
        policy = policy_record(strategy)
    moved = int(board["people_moved"]) - int(before["people_moved"])
    after = board["after"]
    bulletin = (
        f"step {step}: no further moves" if step_plan is None else
        f"step {step}: {mayor} moved {moved:,} people off {len(step_plan['vacated'])} tiles onto "
        f"{len(step_plan['placed'])}; landslide {before['after'].get('landslide', 0):,} -> {after.get('landslide', 0):,}, "
        f"wildfire {before['after'].get('wildfire', 0):,} -> {after.get('wildfire', 0):,}")
    rec = {
        "step": step,
        "year": year(step),
        "policy": policy,
        "decisions": dec,
        "vacated": list(merged["vacated"]),
        "built": [{"tile": p["tile"], "residents": p["residents"]} for p in merged["placed"]],
        "scoreboard": {
            "after": after,
            "after_built": board["after_built"],
            "people_moved": board["people_moved"],
            "moved_this_step": moved,
            "housed": board["housed"],
            "residents_total": residents_total(today_residents, board),
            "locks_ok": True,
            "biomass_t": met["biomass_t"]["after"],
            "green_ha": met["green_ha"]["after"],
            "clean_mw": power_summary(merged, tiles_doc)["clean_mw"]["value"],
            "receipts": board["receipts"],
        },
        "bulletin": bulletin,
        "llm": llm,
    }
    if picked is not None:
        rec["picked_from"] = picked["adopted"]
        rec["pick_reason"] = picked["reason"]
    return rec


def empty_plan(step: int = 0) -> dict[str, Any]:
    return {"phase": step, "mayor": None, "solver": {"name": "none"}, "vacated": [], "placed": [],
            "flows": [], "land_use": [], "assets": [], "sources": {}}


def scored(tiles: dict[str, dict[str, Any]], plan: dict[str, Any], today: dict[str, Any]) -> dict[str, Any]:
    """score() plus the number of people housed; the rehousing lock is moved == housed."""
    board = score(tiles, plan, today)
    board["housed"] = sum(int(p["residents"]) for p in plan.get("placed", []))
    return board


def check_step(plan: dict[str, Any], board: dict[str, Any], today_residents: int,
               prev: dict[str, Any]) -> None:
    """The locks every step must keep: each tile moves once, everyone moved is housed, the city
    keeps its receipted population, and the vacated list only grows."""
    moved, housed = int(board["people_moved"]), int(board["housed"])
    if moved != housed:
        raise AssertionError(f"rehousing lock broken: moved {moved} != housed {housed}")
    if residents_total(today_residents, board) != int(round(today_residents)):
        raise AssertionError("population lock broken: residents_total != today")
    if not set(prev["vacated"]) <= set(plan["vacated"]):
        raise AssertionError("vacated list is not cumulative")
    if len(set(plan["vacated"])) != len(plan["vacated"]):
        raise AssertionError("a tile was vacated twice")
    if set(plan["vacated"]) & {p["tile"] for p in plan["placed"]}:
        raise AssertionError("a tile is both vacated and built on")


def propose(step: int, world: str, mayor: str, inputs: dict[str, Any], board: dict[str, Any],
            lessons: list[str], hybrid: bool, seed: int, replies: Path, replay: bool,
            model: str, tile_ids: set[str], land_ha: float, density_max: float) -> tuple[dict[str, Any], dict[str, Any], int]:
    brief = step_brief(step, mayor, inputs, board, lessons, hybrid, land_ha, density_max)
    path = replies / f"step{step:02d}_{world}_{mayor}.json"
    # parse still validates the field against a maximum, but no people cap is enforced: the value
    # is dropped before solving, so the brief's "no cap" is what the plan follows.
    budget = {"relocation_cap": int(_v(inputs["city"]["residents"])), "land_cap_ha": land_ha}
    # An existing record is replayed, so an interrupted run resumes without paying for calls again.
    try:
        strategy, llm = loop.decide(mayor, step, seed, budget, brief, tile_ids, path, model,
                                    replay or path.exists(), common="common_sim.md")
    except StrategyError:
        if replay or not path.exists():
            raise
        # A recorded reply that never parsed (a failed attempt): keep it, ask again.
        path.replace(path.with_name(path.stem + ".failed.json"))
        strategy, llm = loop.decide(mayor, step, seed, budget, brief, tile_ids, path, model, False,
                                    common="common_sim.md")
    if strategy["density_cap"] > density_max:
        strategy = {**strategy, "density_clamp": {"from": strategy["density_cap"], "to": density_max},
                    "density_cap": density_max}
    strategy = {**strategy, "relocation_cap": None}
    return strategy, llm, len(read_json(path)["attempts"])


def solve_step(step: int, world: str, mayor: str, tiles_doc: dict[str, Any], base: dict[str, Any] | None,
               strategy: dict[str, Any], solver: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """Solve on what is left of the city; if nothing moves, raise the distance cap once and re-solve."""
    tmp = Path(tempfile.mkdtemp(prefix=f"sim{step:02d}_{world}_{mayor}_"))
    try:
        tpath = tmp / "tiles.json"
        write_json(tpath, remaining_tiles(tiles_doc, base))
        cur, plan = strategy, None
        for _ in range(2):
            spath = tmp / "strategy.json"
            write_json(spath, cur)
            plan = run_phase(str(tpath), str(spath), str(tmp / "out"), solver=solver)
            if plan["flows"] or float(cur["distance_cap_km"]) >= RANGES["distance_cap_km"][1]:
                break
            cur = {**json.loads(json.dumps(cur)), "distance_cap_km": RANGES["distance_cap_km"][1],
                   "escalation": f"distance cap raised to {RANGES['distance_cap_km'][1]:g} km: "
                                 f"no flows at {cur['distance_cap_km']:g} km"}
        return cur, plan
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def pick_reason(picked: dict[str, Any]) -> str:
    a = picked["adopted"]
    return (f"§7: floor tier {picked['floor_tier']}, 1% Rawls band {picked['band']}, "
            f"least worst regret {picked['max_regret'][a]}")


def adopt_winner(boards: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """scoring/adopt.py rubric; before every candidate passes the hazard gate, the same cells
    rank them and the gate is reported as failed (the adopted plan is then provisional)."""
    try:
        p = adopt_pick(boards)
        return {"mayor": p["adopted"], "cells_won": p["cells_won"], "gate": True,
                "biomass_lost_t": p["biomass_lost_t"], "rule": ADOPT_RULE}
    except ValueError:
        table = {m: cells(b) for m, b in boards.items()}
        keys = list(next(iter(table.values())))
        won = {m: sum(1 for k in keys if table[m][k] == min(table[o][k] for o in table)) for m in table}
        bio = {m: b["biomass_t"]["lost"] for m, b in boards.items()}
        a = min(table, key=lambda m: (-won[m], bio[m], m))
        return {"mayor": a, "cells_won": won, "gate": False, "biomass_lost_t": bio,
                "rule": ADOPT_RULE + " (gate not yet passed by any candidate; ranked on the same cells)"}


def recorded_at(out: Path, replay: bool) -> str:
    """The record's timestamp; replay reuses it so run.json is byte-identical."""
    p = out / "recorded_at.txt"
    if replay:
        return p.read_text().strip()
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    p.write_text(stamp + "\n")
    return stamp


def finish_world(name: str, st: dict[str, Any], tiles_doc: dict[str, Any], tiles: dict[str, dict[str, Any]],
                 today: dict[str, Any], out: Path) -> dict[str, Any]:
    """Give a world's horizon plan the assets a step plan does not place (transit, measures,
    power), as the council does for its winner, and record it. Not part of the step contract."""
    if st["plan"] is None:
        return {"plan": None, "note": "no moves"}
    plan = json.loads(json.dumps(st["plan"]))
    seen, assets = set(), []
    for a in plan["assets"]:
        if (a["type"], a["tile"]) not in seen:
            seen.add((a["type"], a["tile"]))
            assets.append(a)
    plan["assets"] = assets
    s, extra = st["last"], {}
    try:
        if s:
            if s["assets"]["transit"]:
                plan["assets"] += place_transit(plan, tiles_doc, walk_m=600)
            plan["measures"] = place_measures(plan, tiles_doc, INFRA, s["measures"],
                                              shelter_walk_m=s["assets"]["shelter_max_walk_m"])
            extra = power_up(plan, tiles_doc, ROOT)
    except Exception as e:  # recorded, never hidden
        extra = {"finish_error": f"{type(e).__name__}: {e}"}
    path = out / "final" / f"{name}_plan.json"
    write_json(path, plan)
    write_json(out / "final" / f"{name}_strategy.json", st["last"] or {})
    board = scored(tiles, plan, today)
    return {"plan": rel(path), "after": board["after"], "people_moved": board["people_moved"],
            "safe_ha_used": board["safe_ha_used"], "clean_mw": extra.get("clean_mw"),
            "finish_error": extra.get("finish_error")}


def run(run_id: str = "sim", seed: int = 0, replay: bool = False, model: str = loop.MODEL,
        solver: str = SOLVER, steps: int = MAX_STEPS, mayors: tuple[str, ...] = MAYORS,
        workers: int = 8) -> dict[str, Any]:
    out, replies = run_paths(run_id, seed)
    out.mkdir(parents=True, exist_ok=True)
    if replay and not replies.is_dir():
        raise FileNotFoundError(f"no recorded replies at {replies}: run without --replay first")
    replies.mkdir(parents=True, exist_ok=True)
    stamp = recorded_at(out, replay)
    inputs = read_json(BRIEF_INPUTS)
    tiles_doc = read_json(TILES)
    # always the horizon: a shortened run (--steps, replay slices) must see the same brief
    land = land_per_step(tiles_doc, MAX_STEPS)
    land_ha = round(land["value"], 2)
    density_max = densest_tile(tiles_doc)["people_per_ha"]
    tiles = load_tiles(str(TILES))
    today = today_from_check_city(str(ROOT / CHECK_CITY))
    today_residents = int(_v(inputs["city"]["residents"]))
    tile_ids = {t["id"] for t in tiles_doc["tiles"]}
    base = scored(tiles, empty_plan(), today)
    sand = {m: {"plan": None, "board": base, "steps": [], "last": None} for m in mayors}
    hy = {"plan": None, "board": base, "steps": [], "last": None}
    winner_by_step: list[dict[str, Any]] = []
    calls, models = 0, set()

    for k in range(1, steps + 1):
        jobs = [("sandbox", m) for m in mayors if has_exposed(tiles_doc, sand[m]["plan"])]
        jobs += [("hybrid", m) for m in mayors if has_exposed(tiles_doc, hy["plan"])]

        def prop(job: tuple[str, str]) -> tuple:
            world, m = job
            st = hy if world == "hybrid" else sand[m]
            try:
                s, llm, n = propose(k, world, m, inputs, st["board"], own_lessons(st["steps"]),
                                   world == "hybrid", seed, replies, replay, model, tile_ids,
                                   land_ha, density_max)
                return job, s, llm, n, None
            except StrategyError as e:  # recorded, not fatal: this mayor makes no move this step
                return job, None, None, 0, str(e)

        props: dict[tuple[str, str], tuple[dict, dict]] = {}
        errors: dict[tuple[str, str], str] = {}
        if jobs:
            with ThreadPoolExecutor(max_workers=min(workers, len(jobs))) as pool:
                for job, s, llm, n, err in pool.map(prop, jobs):
                    if err:
                        errors[job] = err
                        continue
                    props[job] = (s, llm)
                    calls += n
                    models.add(llm["model"])

        solves = [("sandbox", m, props[("sandbox", m)][0], sand[m]["plan"])
                  for m in mayors if ("sandbox", m) in props]
        solves += [("hybrid", m, props[("hybrid", m)][0], hy["plan"])
                   for m in mayors if ("hybrid", m) in props]

        def do(job: tuple) -> tuple:
            world, m, s, base_plan = job
            return (world, m), solve_step(k, world, m, tiles_doc, base_plan, s, solver)

        solved: dict[tuple[str, str], tuple[dict, dict]] = {}
        for job in solves:  # sequential: CP-SAT is single-worker and this keeps each solve isolated
            key, res = do(job)
            solved[key] = res

        for m in mayors:
            st = sand[m]
            if ("sandbox", m) in solved:
                strategy, step_plan = solved[("sandbox", m)]
                merged = merge(st["plan"], step_plan, m)
                board = scored(tiles, merged, today)
                check_step(merged, board, today_residents, st["plan"] or empty_plan())
                rec = make_step(k, m, strategy, step_plan, board, merged, tiles, tiles_doc,
                                today_residents, props[("sandbox", m)][1], st["board"])
                st.update(plan=merged, board=board, last=strategy)
            else:
                rec = make_step(k, m, None, None, st["board"], st["plan"] or empty_plan(k), tiles,
                                tiles_doc, today_residents, None, st["board"],
                                error=errors.get(("sandbox", m)))
            st["steps"].append(rec)

        cands, plans, boards, chosen = {}, {}, {}, {}
        for m in mayors:
            if ("hybrid", m) not in solved:
                continue
            strategy, step_plan = solved[("hybrid", m)]
            merged = merge(hy["plan"], step_plan, m)
            board = scored(tiles, merged, today)
            check_step(merged, board, today_residents, hy["plan"] or empty_plan())
            cands[m] = lenses(tiles, merged, board)
            plans[m], boards[m] = merged, board
            chosen[m] = (strategy, step_plan, props[("hybrid", m)][1])
        if cands:
            picked = hybrid_pick(cands)
            a = picked["adopted"]
            strategy, step_plan, llm = chosen[a]
            rec = make_step(k, "hybrid", strategy, step_plan, boards[a], plans[a], tiles, tiles_doc,
                            today_residents, llm, hy["board"],
                            picked={"adopted": a, "reason": pick_reason(picked)})
            failed = {m: errors[("hybrid", m)] for m in mayors if ("hybrid", m) in errors}
            if failed:
                rec["failed"] = failed
            hy.update(plan=plans[a], board=boards[a], last=strategy)
        else:
            rec = make_step(k, "hybrid", None, None, hy["board"], hy["plan"] or empty_plan(k), tiles,
                            tiles_doc, today_residents, None, hy["board"],
                            error=next((errors[("hybrid", m)] for m in mayors
                                        if ("hybrid", m) in errors), None))
        hy["steps"].append(rec)

        wboards = {m: {**sand[m]["board"],
                       "biomass_t": metrics(sand[m]["plan"] or empty_plan(), tiles_doc)["biomass_t"]}
                   for m in mayors}
        winner_by_step.append({"step": k, "year": year(k), **adopt_winner(wboards)})

    meta = {
        "run_id": run_id, "recorded_at": stamp,
        "model": sorted(models)[0] if len(models) == 1 else (", ".join(sorted(models)) or model),
        "seeds": [seed], "start_year": START_YEAR, "step_years": STEP_YEARS, "max_steps": steps,
        "step_definition": step_definition(land_ha), "step_sources": STEP_SOURCES,
        "budgets": budgets(land),
        "limits": {"density": densest_tile(tiles_doc), "coverage": highest_coverage_tile(tiles_doc),
                   "floor_m2_per_resident": floor_m2_per_resident(), "land": land},
        "replay_note": ("--replay reproduces run.json byte for byte: same replies, fixed CP-SAT seed, "
                        "no clock or randomness in the result"),
    }
    today_block = {"after": {h: today["residents"][h] for h in MOVABLE_HAZARDS},
                   "after_built": {h: today["built_m2"][h] for h in MOVABLE_HAZARDS},
                   "residents": today_residents, "biomass_t": _v(inputs["city"]["biomass_t"]),
                   "source": CHECK_CITY}
    doc = {
        "meta": meta,
        "today": today_block,
        "worlds": {**{m: sand[m]["steps"] for m in mayors}, "hybrid": hy["steps"]},
        "winner_by_step": winner_by_step,
        "tiles_ref": "tiles.json",
        "record": {"calls": calls, "solver": solver, "solver_seed": seed, "steps": steps,
                   "note": ("residents_total is the receipted check_city population, held by the plan "
                            "lock (everyone moved is housed); per-tile rounding of tiles.json is lower")},
    }
    write_json(out / "run.json", doc)

    finals = {name: finish_world(name, st, tiles_doc, tiles, today, out)
              for name, st in [(m, sand[m]) for m in mayors] + [("hybrid", hy)]}
    write_json(out / "final" / "summary.json", finals)
    return doc


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--run", default="sim", help="run id under runs/ and mayors/replies/")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--steps", type=int, default=MAX_STEPS)
    ap.add_argument("--replay", action="store_true", help="read mayors/replies/<run>/s<seed> instead of calling claude")
    ap.add_argument("--model", default=loop.MODEL)
    ap.add_argument("--solver", default=SOLVER, choices=("cpsat", "greedy"))
    ap.add_argument("--workers", type=int, default=8, help="parallel LLM calls per step")
    args = ap.parse_args(argv)
    doc = run(args.run, args.seed, args.replay, args.model, args.solver, args.steps, workers=args.workers)
    out, _ = run_paths(args.run, args.seed)
    print(f"wrote {out / 'run.json'} ({len(doc['worlds']['hybrid'])} steps, "
          f"{doc['record']['calls']} LLM calls)")


if __name__ == "__main__":
    main()
