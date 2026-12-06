"""A5 council: 5 phases x 4 mayors x seeds, Delphi bulletins, §7 winner each phase.

"hybrid" in file names is the §7 winner each phase: one mayor's cumulative plan, picked by the
PLAN §7 rule; it is not a merge of plans.

Phase k: each mayor sees its brief (plus, from phase 2, the code-written bulletin, its own
scoreboard and its own lessons) and replies via `claude -p` (recorded; --replay reads the
record). The solver places new tiles on what is left of the city: source tiles already vacated
are gone and destination tiles already built on are reserved, so phase k = adopted plan k-1 +
new tiles, and the land cap totals at most 5 x 712 <= 3,561 ha. Each cumulative plan is scored
against today (scoring/score.py). The hybrid adopts one candidate per phase by hybrid_pick.

    uv run --with ortools python -m mayors.council --run final --seeds 0 1 2            # record
    uv run --with ortools python -m mayors.council --run final --seeds 0 1 2 --replay   # replay
"""

from __future__ import annotations

import argparse
import json
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from engine import MOVABLE_HAZARDS
from engine.brief import build_brief
from engine.bulletin import bulletin
from engine.io import read_json, write_json
from engine.limits import today_green_biomass
from engine.measures import covered_residents, place_measures
from engine.metrics import plan_metrics
from engine.power import power_summary
from engine.run_phase import run as run_phase
from engine.solver import place_transit
from mayors import loop
from mayors.power import power_up
from mayors.strategy import INFRA, MAYORS, RANGES, StrategyError, _json_object
from scoring.score import load_tiles, score, today_from_check_city

LABEL = "§7 winner each phase"  # one mayor's plan adopted per phase, not a merge
BAND = 0.01  # PLAN §7 step 3: near-ties within 1% of the best cut
REFLECT = Path(__file__).resolve().parent / "prompts/reflect.md"


def run_dir(run_id: str, seed: int) -> str:
    """Seed 0 is runs/<run>; other seeds are runs/<run>_s<seed> (flat, so the twin packs them)."""
    return run_id if seed == 0 else f"{run_id}_s{seed}"


TRANSIT_WALK_M = 600  # coordinator brief / engine.metrics transit_walk_m
SHELTER_WALK_M = 500


def metrics(plan: dict, tiles_doc: dict) -> dict:
    today = today_green_biomass()  # brief_inputs.json: green and biomass are receipts, never literals
    m = plan_metrics(plan, tiles_doc, today_green_ha=today["green_ha"], today_biomass_t=today["biomass_t"],
                     shelter_walk_m=SHELTER_WALK_M, transit_walk_m=TRANSIT_WALK_M)
    return {k: m[k] for k in ("green_ha", "biomass_t", "shelter_coverage", "transit_coverage")}


DISTANCE_KM = RANGES["distance_cap_km"][1]
DISTANCE_REASON = ("p5 binding probe (mayors/binding.py): distance was the only binding limit, "
                   "so every mayor starts from the allowed maximum; the A/B flip still halves it")


def proof(plan: dict, tiles: dict) -> dict:
    """Every placed tile, asset, measure and rewilded tile with its receipt and liquefaction share."""
    def row(kind: str, tile: str, call_id: str | None, **extra) -> dict:
        t = tiles[tile]
        return {"kind": kind, "tile": tile, "call_id": call_id or t["call_id"],
                "tile_call_id": t["call_id"],
                "liquefaction_share": (t.get("liquefaction") or {}).get("zone_share"), **extra}

    rows = [row("home", p["tile"], None, residents=p["residents"]) for p in plan["placed"]]
    rows += [row(a["type"], a["tile"], a.get("call_id"), asset=True)
             for a in plan["assets"] if a.get("tile")]
    rows += [row(m["type"], m["tile"], None, measure=True) for m in plan.get("measures", [])]
    rows += [row("rewilded", u["tile"], None) for u in plan["land_use"]]
    land = [r for r in rows if r["kind"] != "rewilded" and not r.get("measure")]
    return {"rows": rows, "count": len(rows),
            "land_using_on_liquefaction": [r for r in land if r["liquefaction_share"]],
            "missing_call_id": [r for r in rows if not r["call_id"]]}


TACTICS = ("floor", "transit", "distance_cap_km", "density_cap")  # rewild is fixed on


def flip_tactic(strategy: dict, seed: int, phase: int, i: int) -> dict:
    """Seeded A/B arm: each mayor gets one tactic flipped per phase, so every playbook rule sees
    both settings in every seed. Deterministic in (seed, phase, mayor index); recorded."""
    t = TACTICS[(seed + phase + i) % len(TACTICS)]
    old = strategy["assets"]["transit"] if t == "transit" else strategy[t]
    if isinstance(old, bool):
        new = not old
    else:
        lo, hi = RANGES[t]
        new = min(hi, old * 2) if old <= (lo + hi) / 2 else max(lo, old / 2)
    s = json.loads(json.dumps(strategy))
    if t == "transit":
        s["assets"]["transit"] = new
    else:
        s[t] = new
    s["experiment"] = {"rule": "seeded A/B tactic flip", "tactic": t, "from": old, "to": new}
    return s


def remaining_tiles(tiles_doc: dict, plan: dict | None) -> dict:
    """Tiles the next phase may still use: vacated sources dropped, built destinations reserved."""
    if not plan:
        return tiles_doc
    gone = set(plan["vacated"]) | {p["tile"] for p in plan["placed"]}
    return {**tiles_doc, "tiles": [t for t in tiles_doc["tiles"] if t["id"] not in gone]}


def merge(prev: dict | None, new: dict, mayor: str) -> dict:
    if not prev:
        return {**new, "sources": {t: mayor for t in new["vacated"]}}
    keys = ("vacated", "placed", "flows", "land_use", "assets")
    out = {k: prev[k] + new[k] for k in keys}
    out.update(phase=new["phase"], mayor=mayor, solver=new["solver"],
               sources={**prev["sources"], **{t: mayor for t in new["vacated"]}})
    return out


def lenses(tiles: dict, plan: dict, board: dict) -> dict:
    """Utilitarian cut, Rawls worst-off neighbourhood, sufficiency floor (people left on tiles
    in >= 2 movable-hazard zones). All sums of tile receipts."""
    gone = set(plan["vacated"])
    hood: dict[str, float] = {}
    floor_left = 0
    for t in tiles.values():
        if t["kind"] != "source" or t["id"] in gone:
            continue
        z = t["in_zone"]
        hood_name = (t.get("neighbourhood") or {}).get("name") or t["id"]
        hood[hood_name] = hood.get(hood_name, 0) + sum(z[h]["residents"] for h in MOVABLE_HAZARDS)
        if sum(1 for h in MOVABLE_HAZARDS if z[h]["residents"] > 0) >= 2:
            floor_left += round(t["residents"])
    worst = max(hood.items(), key=lambda kv: (kv[1], kv[0])) if hood else ("", 0)
    return {"cut": sum(board["today"][h] - board["after"][h] for h in MOVABLE_HAZARDS),
            "worst_off": round(worst[1]), "worst_off_name": worst[0],
            "floor_left": floor_left, "moved": board["people_moved"]}


def hybrid_pick(cands: dict[str, dict]) -> dict:
    """PLAN §7: floor -> best cut -> 1% Rawls band -> least-worst regret over three lenses."""
    floor = min(c["floor_left"] for c in cands.values())
    tier = {m: c for m, c in cands.items() if c["floor_left"] == floor}
    best = max(c["cut"] for c in tier.values())
    band = {m: c for m, c in tier.items() if c["cut"] >= best * (1 - BAND)}
    lens_best = {"utilitarian": max(c["cut"] for c in cands.values()),
                 "rawls": min(c["worst_off"] for c in cands.values()),
                 "sufficiency": min(c["floor_left"] for c in cands.values())}

    def regrets(c: dict) -> dict:
        u = lens_best["utilitarian"]
        return {"utilitarian": (u - c["cut"]) / u if u else 0.0,
                "rawls": (c["worst_off"] - lens_best["rawls"]) / max(c["worst_off"], 1),
                "sufficiency": (c["floor_left"] - lens_best["sufficiency"]) / max(c["floor_left"], 1)}

    reg = {m: regrets(c) for m, c in cands.items()}
    lens_rank = {lens: sorted(cands, key=lambda m: (reg[m][lens], m)) for lens in lens_best}
    adopted = min(band, key=lambda m: (max(reg[m].values()), cands[m]["worst_off"],
                                       cands[m]["moved"], m))
    return {"adopted": adopted, "floor_tier": sorted(tier), "band": sorted(band),
            "regret": {m: {k: round(v, 6) for k, v in r.items()} for m, r in reg.items()},
            "max_regret": {m: round(max(r.values()), 6) for m, r in reg.items()},
            "lens_rank": lens_rank,
            "lenses_disagree": len({r[0] for r in lens_rank.values()}) > 1}


def reflect_prompt(brief: str, bulletin_text: str, own_board: dict) -> str:
    return (f"{brief}\n## Council bulletin, last phase\n{bulletin_text}\n"
            f"## Your own scored result, last phase\n{json.dumps(own_board, sort_keys=True)}\n\n"
            + REFLECT.read_text())


def decide(mayor: str, phase: int, seed: int, budget: dict, prompt: str, tile_ids: set[str],
           reply_path: Path, model: str, replay: bool) -> tuple[dict, dict, list[str]]:
    """replay: True = strict replay; "auto" = replay when the record matches the prompt, else
    record afresh (used once to re-record phases whose prompts changed)."""
    if replay == "auto":
        try:
            strategy, llm = loop.decide(mayor, phase, seed, budget, prompt, tile_ids, reply_path,
                                        model, True)
        except (RuntimeError, FileNotFoundError):
            strategy, llm = loop.decide(mayor, phase, seed, budget, prompt, tile_ids, reply_path,
                                        model, False)
    else:
        strategy, llm = loop.decide(mayor, phase, seed, budget, prompt, tile_ids, reply_path,
                                    model, replay)
    rec = read_json(reply_path)
    lessons: list[str] = []
    for att in reversed(rec["attempts"]):
        try:
            lessons = [str(x) for x in _json_object(att["text"]).get("lessons", [])][:3]
            break
        except StrategyError:
            continue
    return strategy, llm, lessons


def run_seed(run_id: str, seed: int, replay: bool, model: str, solver: str,
             mayors: tuple[str, ...] = MAYORS, phases: int = loop.PHASES) -> dict:
    root = loop.ROOT
    inputs = read_json(root / "data/derived/brief_inputs.json")
    tiles_doc = read_json(root / "data/derived/tiles.json")
    tiles = load_tiles(str(root / "data/derived/tiles.json"))
    today = today_from_check_city(str(loop.CHECK_CITY))
    budget = loop.phase_budget(inputs)
    tile_ids = {t["id"] for t in tiles_doc["tiles"]}
    out = root / "runs" / run_dir(run_id, seed)
    replies = root / "mayors/replies" / run_id / f"s{seed}"
    hybrid, last_board, last_bulletin = None, None, None
    own: dict[str, dict] = {}
    lessons: dict[str, list[str]] = {m: [] for m in mayors}
    history = []
    for k in range(1, phases + 1):
        prompts = {}
        for m in mayors:
            b = build_brief(k, m, inputs, last_board, lessons[m], budget)
            b += f"\nSeed: {seed}\n"
            prompts[m] = b if k == 1 else reflect_prompt(b, last_bulletin, own[m])

        def one(m: str, k: int = k, prompts: dict = prompts) -> tuple:
            return decide(m, k, seed, budget, prompts[m], tile_ids, replies / f"p{k}_{m}.json",
                          model, replay)

        with ThreadPoolExecutor(max_workers=len(mayors)) as pool:
            decided = dict(zip(mayors, pool.map(one, mayors)))

        left = remaining_tiles(tiles_doc, hybrid)
        cands, plans, boards = {}, {}, {}
        with tempfile.TemporaryDirectory() as tmp:
            tpath = Path(tmp) / "tiles.json"
            write_json(tpath, left)
            for m in mayors:
                strategy, llm, new_lessons = decided[m]
                lessons[m] = new_lessons or lessons[m]
                s_path = out / f"p{k}_{m}_strategy.json"
                strategy = {**strategy, "rewild_vacated": True,
                            "rewild_rule": "design assumption: every vacated tile is rewilded",
                            "distance_cap_km": DISTANCE_KM,
                            "distance_rule": {"from": strategy["distance_cap_km"],
                                              "reason": DISTANCE_REASON}}
                strategy = flip_tactic(strategy, seed, k, mayors.index(m))
                write_json(s_path, strategy)
                step = run_phase(str(tpath), str(s_path), str(out), solver=solver, llm=llm)
                if not step["flows"] and strategy["distance_cap_km"] < RANGES["distance_cap_km"][1]:
                    strategy = {**strategy, "distance_cap_km": RANGES["distance_cap_km"][1],
                                "escalation": {
                                    "rule": "binding-limit escalation",
                                    "from_distance_cap_km": strategy["distance_cap_km"],
                                    "reason": "no tile could move at the chosen distance cap; "
                                              "distance is the binding limit (mayors/binding.py), "
                                              "so the cap is raised to its allowed maximum"}}
                    write_json(s_path, strategy)
                    step = run_phase(str(tpath), str(s_path), str(out), solver=solver, llm=llm)
                plans[m] = merge(hybrid, step, m)
                boards[m] = score(tiles, plans[m], today)
                boards[m]["mayor"] = m
                write_json(out / f"p{k}_{m}_scoreboard.json", boards[m])
                cands[m] = lenses(tiles, plans[m], boards[m])
                boards[m]["floor_left"] = cands[m]["floor_left"]
                boards[m]["floor_met"] = cands[m]["floor_left"] == 0
                boards[m].update(metrics(plans[m], tiles_doc))
                write_json(out / f"p{k}_{m}_scoreboard.json", boards[m])
                own[m] = {"after": boards[m]["after"], "people_moved": boards[m]["people_moved"],
                          "safe_ha_used": boards[m]["safe_ha_used"]}
        pick = hybrid_pick(cands)
        a = pick["adopted"]
        hybrid = plans[a]
        hboard = {**boards[a], "mayor": "hybrid", "adopted_from": a, "lenses": cands[a]}
        hboard["label"] = LABEL
        if k == phases:
            hybrid = json.loads(json.dumps(hybrid))
            hboard.update(power_up(hybrid, tiles_doc, root))
            hybrid["assets"] += place_transit(hybrid, tiles_doc, walk_m=TRANSIT_WALK_M)
            hboard.update(metrics(hybrid, tiles_doc))
            st = decided[a][0]
            walk = st["assets"]["shelter_max_walk_m"]
            hybrid["measures"] = place_measures(hybrid, tiles_doc, INFRA, st["measures"],
                                                shelter_walk_m=walk)
            hboard["within_reach"] = covered_residents(hybrid, tiles_doc, INFRA,
                                                            hybrid["measures"],
                                                            shelter_walk_m=walk)
            write_json(out / f"p{k}_hybrid_proof.json", proof(hybrid, tiles))
        else:
            hboard.update(power_summary(hybrid, tiles_doc))
        write_json(out / f"p{k}_hybrid_plan.json", hybrid)
        write_json(out / f"p{k}_hybrid_scoreboard.json", hboard)
        write_json(out / f"p{k}_hybrid_ethics.json", {"label": LABEL, "candidates": cands, **pick})
        places = {t: (tiles[t].get("neighbourhood") or {}).get("name") or t
                  for t in hybrid["vacated"]}
        last_bulletin = bulletin(k, {**hboard, "plan": hybrid, "sources": hybrid["sources"]},
                                 list(boards.values()), places,
                                 {m: "; ".join(lessons[m]) for m in mayors if lessons[m]})
        (out / f"bulletin_p{k}.md").write_text(last_bulletin)
        last_board = hboard
        history.append({"phase": k, "adopted": a, "label": LABEL, "after": hboard["after"],
                        "lens_rank": pick["lens_rank"], "regret": pick["regret"][a],
                        "max_regret": pick["max_regret"][a],
                        "people_moved": hboard["people_moved"],
                        "safe_ha_used": hboard["safe_ha_used"], "lenses": cands[a],
                        "mayors": {m: {"after": boards[m]["after"],
                                       "people_moved": boards[m]["people_moved"],
                                       "safe_ha_used": boards[m]["safe_ha_used"], **cands[m]}
                                   for m in mayors}})
    summary = {"run": run_id, "seed": seed, "budget": budget, "today": hboard["today"],
               "phases": history}
    write_json(out / "summary.json", summary)
    return summary


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="final")
    ap.add_argument("--seeds", type=int, nargs="+", default=[0, 1, 2])
    ap.add_argument("--replay", action="store_true")
    ap.add_argument("--rerecord", action="store_true",
                    help="replay matching records, record the rest")
    ap.add_argument("--model", default=loop.MODEL)
    ap.add_argument("--solver", choices=["cpsat", "greedy"], default="cpsat")
    a = ap.parse_args()
    for s in a.seeds:
        r = run_seed(a.run, s, "auto" if a.rerecord else a.replay, a.model, a.solver)
        last = r["phases"][-1]
        print(f"seed {s}: moved {last['people_moved']:,}  after {last['after']}")


if __name__ == "__main__":
    main()
