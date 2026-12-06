#!/usr/bin/env python3
"""Build the twin simulation FIXTURE from the recorded run in runs/final.

The production app reads twin/public/layers/sim.json, which is built by
twin/scripts/build_layers.py from a runs/sim run.  Until the backend writes that
run, the twin's Playwright test points at this fixture with
``/?sim=e2e/fixtures/sim.fixture.json``.  Nothing here is ever copied into
twin/public/layers/: the fixture lives only under twin/e2e/fixtures/.

Every number is copied from runs/final (scoreboards, plans, strategies, events)
or summed from twin/public/layers/tiles.json; nothing is sampled or invented.
One step is one recorded council phase, so the five phases become five 5-year
steps starting in 2026.

    python3 twin/scripts/make_sim_fixture.py
"""

from __future__ import annotations

import argparse
import json
import subprocess
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_RUN = ROOT / "runs/final"
DEFAULT_OUT = ROOT / "twin/e2e/fixtures/sim.fixture.json"
TILES = ROOT / "twin/public/layers/tiles.json"
START_YEAR = 2026
STEP_YEARS = 5
MAX_STEPS = 5
MOVABLE = ("landslide", "wildfire", "flood_river", "flood_coast")
WINNER_RULE = (
    "scoring/adopt.py rubric: gate fewer people and buildings than today in each movable hazard; "
    "then most hazard x (people, buildings) cells won; then least biomass lost"
)
FIXTURE_NOTE = (
    "FIXTURE ONLY - built from the recorded five-phase run in runs/final by "
    "twin/scripts/make_sim_fixture.py. Never load this in production: the app reads "
    "layers/sim.json and says 'Simulation not built yet' when it is missing."
)


def load(path: Path):
    return json.loads(path.read_text())


def read_events(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def value(x):
    return x.get("value") if isinstance(x, dict) else x


def recorded_at(run: Path) -> str:
    """The commit date of the recorded run, so the fixture is reproducible."""
    try:
        out = subprocess.run(
            ["git", "log", "-1", "--format=%cI", "--", str(run.relative_to(ROOT))],
            cwd=ROOT, capture_output=True, text=True, check=False,
        )
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip()
    except OSError:
        pass
    return datetime.fromtimestamp((run / "summary.json").stat().st_mtime, timezone.utc).isoformat()


def receipt(event: dict) -> str:
    """The first receipt id carried by an event's delta, else where it was computed."""
    for key in sorted(event.get("delta") or {}):
        d = event["delta"][key]
        if isinstance(d, dict) and d.get("call_id"):
            return d["call_id"]
    return {
        "move": "computed:engine/solver.py",
        "asset": "computed:engine/measures.py",
        "land_use": "computed:design assumption (rewild)",
    }.get(event["primitive"], "computed:engine/run_phase.py")


ASSET_PRIMITIVE = {
    "shelter": "shelter",
    "tram_stop": "transit",
    "solar": "solar",
    "rooftop_solar": "solar",
    "wind": "wind",
    "storage": "storage",
}


def decision_from_event(e: dict) -> dict:
    prim = e["primitive"]
    if prim == "vacate":
        primitive, tile, to = "vacate", e.get("from"), None
    elif prim == "move":
        primitive, tile, to = "move", e.get("from"), e.get("to")
    elif prim == "asset":
        primitive, tile, to = ASSET_PRIMITIVE.get(e.get("cause"), "build"), e.get("to"), None
    else:  # land_use: the tile rewilded is in `to`
        primitive, tile, to = "rewild", e.get("to"), None
    return {
        "primitive": primitive,
        "tile": tile,
        "to": to,
        "people": e.get("people") or 0,
        "reason": e.get("cause") or "",
        "receipt": receipt(e),
    }


def board(sb: dict) -> dict:
    clean = value((sb.get("clean_mw") or {}).get("value"))
    return {
        "after": sb["after"],
        "after_built": sb["after_built"],
        "people_moved": sb.get("people_moved") or 0,
        "residents_total": RESIDENTS_TODAY,
        "locks_ok": bool(sb.get("locks_ok", True)),
        "biomass_t": value((sb.get("biomass_t") or {}).get("after")),
        "green_ha": value((sb.get("green_ha") or {}).get("after")),
        "clean_mw": 0 if clean is None else clean,
    }


def one_line(step: int, name: str, sb: dict, prev: dict | None) -> str:
    after = sb["after"]
    before = prev["after"] if prev else sb["today"]
    changes = " · ".join(f"{h} {before[h]:,}->{after[h]:,}" for h in MOVABLE)
    return f"step {step} · {name}: {changes} · moved {sb.get('people_moved', 0):,} (cumulative)"


def mayor_step(run: Path, k: int, m: str) -> dict:
    plan = load(run / f"p{k}_{m}_plan.json")
    sb = load(run / f"p{k}_{m}_scoreboard.json")
    st = load(run / f"p{k}_{m}_strategy.json")
    events = read_events(run / f"p{k}_{m}_events.jsonl")
    prev = load(run / f"p{k - 1}_{m}_scoreboard.json") if k > 1 else None
    moved_now = sum(e.get("people") or 0 for e in events if e["primitive"] == "move")
    llm = events[0].get("llm", {}) if events else {}
    params = {key: st[key] for key in
              ("relocation_cap", "distance_cap_km", "density_cap", "land_cap_ha", "floor", "weights")
              if key in st}
    return {
        "step": k,
        "year": START_YEAR + k * STEP_YEARS,
        "policy": {
            "summary": (
                f"{m} · moved {moved_now:,} people this step · "
                f"{len(plan['vacated'])} tiles vacated, {len(plan['placed'])} homes (cumulative)"
            ),
            "params": params,
            "ideas": [{"text": i.get("text", ""), "reason": i.get("reason", "")}
                      for i in st.get("ideas", [])],
        },
        "decisions": [decision_from_event(e) for e in events],
        "built": [{"tile": p["tile"], "residents": p.get("residents") or 0} for p in plan["placed"]],
        "vacated": list(plan["vacated"]),
        "scoreboard": board(sb),
        "bulletin": one_line(k, m, sb, prev),
        "llm": {"response_file": llm.get("response_file") or "", "prompt_hash": llm.get("prompt_hash") or ""},
    }


def counter_delta(cur: Counter, prev: Counter) -> Counter:
    return Counter({key: n for key, n in (cur - prev).items() if n > 0})


def hybrid_step(run: Path, k: int) -> dict:
    plan = load(run / f"p{k}_hybrid_plan.json")
    sb = load(run / f"p{k}_hybrid_scoreboard.json")
    eth = load(run / f"p{k}_hybrid_ethics.json")
    prev_plan = load(run / f"p{k - 1}_hybrid_plan.json") if k > 1 else {
        "assets": [], "flows": [], "land_use": [], "placed": [], "vacated": []}
    prev_sb = load(run / f"p{k - 1}_hybrid_scoreboard.json") if k > 1 else None
    picked = sb.get("adopted_from") or eth.get("adopted") or ""

    prev_flows = Counter((f["from"], f["to"], f.get("people") or 0) for f in prev_plan["flows"])
    new_flows = counter_delta(Counter((f["from"], f["to"], f.get("people") or 0) for f in plan["flows"]), prev_flows)
    prev_assets = Counter((a.get("type"), a["tile"]) for a in prev_plan["assets"])
    new_assets = counter_delta(Counter((a.get("type"), a["tile"]) for a in plan["assets"]), prev_assets)
    prev_land = Counter((x["tile"], x.get("to")) for x in prev_plan["land_use"])
    new_land = counter_delta(Counter((x["tile"], x.get("to")) for x in plan["land_use"]), prev_land)
    prev_vac = set(prev_plan["vacated"])
    vacated_people = Counter()
    for f in plan["flows"]:
        vacated_people[f["from"]] += f.get("people") or 0

    decisions = []
    for tile in plan["vacated"]:
        if tile not in prev_vac:
            decisions.append({"primitive": "vacate", "tile": tile, "to": None,
                              "people": vacated_people.get(tile, 0),
                              "reason": "hybrid pick", "receipt": "computed:engine/solver.py"})
    for (frm, to, people), n in new_flows.items():
        for _ in range(n):
            decisions.append({"primitive": "move", "tile": frm, "to": to, "people": people,
                              "reason": "hybrid pick", "receipt": "computed:engine/solver.py"})
    for (kind, tile), n in new_assets.items():
        for _ in range(n):
            decisions.append({"primitive": ASSET_PRIMITIVE.get(kind, "build"), "tile": tile, "to": None,
                              "people": 0, "reason": f"asset:{kind}",
                              "receipt": "computed:engine/measures.py"})
    for (tile, to), n in new_land.items():
        for _ in range(n):
            decisions.append({"primitive": "rewild", "tile": tile, "to": None, "people": 0,
                              "reason": f"rewild:{to}", "receipt": "computed:design assumption (rewild)"})

    rank = eth.get("lens_rank") or {}
    if eth.get("lenses_disagree") and rank:
        lenses = f"lenses disagree: rawls {rank['rawls'][0]}, utilitarian {rank['utilitarian'][0]}"
    else:
        lenses = "lenses agree"
    pick_reason = (
        "§7 hybrid_pick · floor first, then most cut under caps, ties to the worst-off · " + lenses)
    moved_now = sb.get("people_moved", 0) - (prev_sb.get("people_moved", 0) if prev_sb else 0)
    return {
        "step": k,
        "year": START_YEAR + k * STEP_YEARS,
        "policy": {
            "summary": (f"hybrid · adopts {picked} · moved {moved_now:,} people this step · "
                        f"{len(plan['vacated'])} tiles vacated (cumulative)"),
            "params": {},
            "ideas": [{"text": f"Adopt {picked}'s step-{k} proposal", "reason": pick_reason}],
        },
        "decisions": decisions,
        "built": [{"tile": p["tile"], "residents": p.get("residents") or 0} for p in plan["placed"]],
        "vacated": list(plan["vacated"]),
        "scoreboard": board(sb),
        "bulletin": one_line(k, f"hybrid (adopts {picked})", sb, prev_sb),
        "llm": {"response_file": f"mayors/replies/final/s0/p{k}_{picked}.json", "prompt_hash": ""},
        "picked_from": picked,
        "pick_reason": pick_reason,
    }


def winner_by_step(run: Path) -> list[dict]:
    keys = [f"{h}.{field}" for h in MOVABLE for field in ("people", "buildings_m2")]
    out = []
    for k in range(1, MAX_STEPS + 1):
        boards = {m: load(run / f"p{k}_{m}_scoreboard.json") for m in MAYORS}
        gate = {m: all(b["after"][h] < b["today"][h] and b["after_built"][h] < b["today_built"][h]
                       for h in MOVABLE) for m, b in boards.items()}
        table = {}
        for m, b in boards.items():
            table[m] = {}
            for h in MOVABLE:
                table[m][f"{h}.people"] = b["after"][h]
                table[m][f"{h}.buildings_m2"] = b["after_built"][h]
        passed = [m for m in boards if gate[m]] or list(boards)
        won = {m: (sum(1 for key in keys if table[m][key] == min(table[o][key] for o in passed))
                   if gate[m] else 0) for m in boards}
        biomass = {m: value(boards[m]["biomass_t"]["lost"]) for m in passed}
        winner = min(passed, key=lambda m: (-won[m], biomass[m], m))
        out.append({"step": k, "year": START_YEAR + k * STEP_YEARS, "mayor": winner,
                    "cells_won": won, "gate": gate, "rule": WINNER_RULE})
    return out


MAYORS = ("engineer", "gardener", "neighbour", "planner")
RESIDENTS_TODAY = sum(t["residents"] for t in load(TILES)["tiles"] if t.get("kind") == "source")


def build(run: Path) -> dict:
    summary = load(run / "summary.json")
    first_sb = load(run / "p1_engineer_scoreboard.json")
    first_llm = read_events(run / "p1_engineer_events.jsonl")[0]["llm"]
    today = summary["today"]
    worlds = {m: [mayor_step(run, k, m) for k in range(1, MAX_STEPS + 1)] for m in MAYORS}
    worlds["hybrid"] = [hybrid_step(run, k) for k in range(1, MAX_STEPS + 1)]
    return {
        "meta": {
            "run_id": "final (fixture)",
            "fixture": FIXTURE_NOTE,
            "recorded_at": recorded_at(run),
            "model": first_llm.get("model", ""),
            "seeds": [summary.get("seed", 0)],
            "start_year": START_YEAR,
            "step_years": STEP_YEARS,
            "max_steps": MAX_STEPS,
            "replay_note": "Replay of the recorded run · same horizon, same result",
            "step_definition": (
                "One step is one recorded council phase (5 years): each mayor re-plans its own "
                "sandbox for the next 5 years, rehousing up to the per-step cap, and the hybrid "
                "adopts one proposal by the §7 rule. Step 0 is today (2026)."),
            "step_sources": [
                {"claim": "Five phases are five 5-year steps from 2026 (the last step is 2051)",
                 "source": "runs/final/summary.json phases 1-5", "url": "docs/PLAN.md"},
                {"claim": "The hazards are fixed across steps; only exposure changes",
                 "source": "data/raw/replies/533b3725f338e2f4.json", "url": "docs/PLAN.md"},
                {"claim": "Each step rehouses at most 43,969 people and uses at most 708 ha",
                 "source": "runs/final/summary.json budget (mayors/loop.py phase_budget)",
                 "url": "mayors/loop.py"},
            ],
            "budgets": {
                "people_per_step": {
                    "value": summary["budget"]["relocation_cap"],
                    "source": "runs/final/summary.json budget.relocation_cap (UNION_EXPOSED // 5, mayors/loop.py)",
                    "kind": "computed",
                },
                "land_ha_per_step": {
                    "value": summary["budget"]["land_cap_ha"],
                    "source": "runs/final/summary.json budget.land_cap_ha (safe_land_ha // 5, mayors/loop.py)",
                    "kind": "computed",
                },
            },
            "tiles_ref": "tiles.json",
        },
        "today": {
            "after": today,
            "after_built": first_sb["today_built"],
            "residents": RESIDENTS_TODAY,
            "biomass_t": value(first_sb["biomass_t"]["today"]),
            "green_ha": value(first_sb["green_ha"]["today"]),
            "source": "check_city 533b3725f338e2f4 · residents: sum of tiles.json source-tile receipts",
        },
        "worlds": worlds,
        "winner_by_step": winner_by_step(run),
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--run", type=Path, default=DEFAULT_RUN)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = ap.parse_args()
    doc = build(args.run)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n")
    steps = sum(len(v) for v in doc["worlds"].values())
    size = args.out.stat().st_size
    print(f"wrote {args.out.relative_to(ROOT)} ({size / 1024:.0f} KB, {steps} world-steps, "
          f"{len(doc['winner_by_step'])} winners)")


if __name__ == "__main__":
    main()
