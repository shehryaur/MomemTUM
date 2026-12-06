"""Mayor loop (A4): brief -> LLM -> strategy.json -> solver -> plan, events, scoreboard.

Record: each mayor's reply comes from `claude -p` and is saved under mayors/replies/<run>/.
Replay: the saved replies are read back, so a re-run never calls the model and gives
byte-identical outputs. A reply that fails mayors.strategy.parse is sent back once more with
the error (up to MAX_TRIES); every attempt is saved, and replay walks the same attempts.

    uv run --with ortools python -m mayors.loop --run r1 --phase 1            # record
    uv run --with ortools python -m mayors.loop --run r1 --phase 1 --replay   # replay

Phase budget (design assumption, PLAN §7 and LEARNING-LOOP §3: five equal phases):
land_cap_ha = safe_land_ha / 5 from brief_inputs.json; relocation_cap = UNION_EXPOSED / 5,
where UNION_EXPOSED is the landslide-or-wildfire count from land_budget.py on export_grid
098cd9df0c2cdf13 (a local-grid script step, PLAN §3).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from engine.brief import build_brief
from engine.io import read_json, write_json
from engine.run_phase import run as run_phase
from mayors.strategy import MAYORS, StrategyError, parse, system_prompt
from scoring.score import load_tiles, score, today_from_check_city

ROOT = Path(__file__).resolve().parent.parent
TILES = ROOT / "data/derived/tiles.json"
BRIEF_INPUTS = ROOT / "data/derived/brief_inputs.json"
CHECK_CITY = ROOT / "data/raw/replies/533b3725f338e2f4.json"
UNION_EXPOSED = 219_848
PHASES = 5
MAX_TRIES = 3
MODEL = "claude-opus-5-5"
CLAUDE = "claude"


def phase_budget(brief_inputs: dict) -> dict:
    safe = brief_inputs["city"]["safe_land_ha"]
    safe = safe["value"] if isinstance(safe, dict) else safe
    return {"relocation_cap": UNION_EXPOSED // PHASES, "land_cap_ha": int(safe // PHASES)}


def _hash(*parts: str) -> str:
    return "sha256:" + hashlib.sha256("\n\x00\n".join(parts).encode("utf-8")).hexdigest()


def ask_claude(system: str, user: str, model: str) -> str:
    """One stateless call: no tools, no MCP, no user settings or hooks, run outside the repo."""
    cmd = [CLAUDE, "-p", "--model", model, "--system-prompt", system,
           "--exclude-dynamic-system-prompt-sections", "--tools", "", "--strict-mcp-config",
           "--setting-sources", "", "--no-session-persistence", "--output-format", "json"]
    with tempfile.TemporaryDirectory() as cwd:
        out = subprocess.run(cmd, input=user, capture_output=True, text=True, cwd=cwd,
                             timeout=600, check=True)
    reply = json.loads(out.stdout)
    if reply.get("is_error"):
        raise RuntimeError(f"claude -p failed: {reply.get('result')}")
    return reply["result"]


def retry_prompt(brief: str, text: str, err: str) -> str:
    return (f"{brief}\n## Your last reply was rejected\n{err}\n\nYour last reply:\n{text}\n\n"
            "Fix only that and reply again with the strategy JSON only.\n")


def decide(mayor: str, phase: int, seed: int, budget: dict, brief: str, tile_ids: set[str],
           reply_path: Path, model: str, replay: bool,
           common: str = "common.md") -> tuple[dict, dict]:
    """Returns (strategy, llm) where llm goes into events.jsonl.

    common: which shared prompt file to use. The step simulation uses common_sim.md, which
    drops the people cap; the council keeps common.md so its recorded runs replay unchanged.
    """
    system = system_prompt(mayor, common)
    if replay:
        rec = read_json(reply_path)
        if rec["prompt_hash"] != _hash(system, brief, rec["model"]):
            raise RuntimeError(f"{reply_path}: prompt changed since it was recorded")
        model = rec["model"]
    else:
        rec = {"model": model, "prompt_hash": _hash(system, brief, model), "mayor": mayor,
               "phase": phase, "system": system, "attempts": []}
    user, strategy, err = brief, None, None
    for i in range(MAX_TRIES):
        if replay:
            if i >= len(rec["attempts"]):
                break
            att = rec["attempts"][i]
            if att["user"] != user:
                raise RuntimeError(f"{reply_path}: attempt {i} prompt differs from the record")
            text = att["text"]
        else:
            text = ask_claude(system, user, model)
            rec["attempts"].append({"user": user, "text": text})
        try:
            strategy = parse(text, mayor=mayor, phase=phase, seed=seed, budget=budget,
                             tile_ids=tile_ids)
            break
        except StrategyError as e:
            err = str(e)
            user = retry_prompt(brief, text, err)
    if not replay:
        write_json(reply_path, rec)
    if strategy is None:
        raise StrategyError(f"{mayor}: no valid strategy after {MAX_TRIES} tries: {err}")
    llm = {"model": model, "prompt_hash": rec["prompt_hash"],
           "response_file": str(reply_path.relative_to(ROOT))}
    return strategy, llm


def run(run_id: str, phase: int = 1, seed: int = 0, replay: bool = False, model: str = MODEL,
        solver: str = "cpsat", mayors: tuple[str, ...] = MAYORS) -> dict:
    inputs = read_json(BRIEF_INPUTS)
    tiles_doc = read_json(TILES)
    tiles = load_tiles(str(TILES))
    today = today_from_check_city(str(CHECK_CITY))
    budget = phase_budget(inputs)
    replies = ROOT / "mayors/replies" / run_id
    out = ROOT / "runs" / run_id
    tile_ids = {t["id"] for t in tiles_doc["tiles"]}
    briefs = {m: build_brief(phase, m, inputs, None, [], budget) for m in mayors}

    def one(m: str) -> tuple[dict, dict]:
        return decide(m, phase, seed, budget, briefs[m], tile_ids,
                      replies / f"p{phase}_{m}.json", model, replay)

    with ThreadPoolExecutor(max_workers=len(mayors)) as pool:
        decided = dict(zip(mayors, pool.map(one, mayors)))

    summary = {"run": run_id, "phase": phase, "seed": seed, "budget": budget, "mayors": {}}
    for m in mayors:
        strategy, llm = decided[m]
        s_path = out / f"p{phase}_{m}_strategy.json"
        write_json(s_path, strategy)
        plan = run_phase(str(TILES), str(s_path), str(out), solver=solver, llm=llm)
        board = score(tiles, plan, today)
        write_json(out / f"p{phase}_{m}_scoreboard.json", board)
        summary["mayors"][m] = {"after": board["after"], "people_moved": board["people_moved"],
                                "safe_ha_used": board["safe_ha_used"],
                                "solver": plan["solver"]["name"], "llm": llm}
    summary["today"] = today["residents"]
    write_json(out / f"p{phase}_summary.json", summary)
    return summary


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", required=True)
    ap.add_argument("--phase", type=int, default=1)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--replay", action="store_true")
    ap.add_argument("--model", default=MODEL)
    ap.add_argument("--solver", choices=["cpsat", "greedy"], default="cpsat")
    a = ap.parse_args()
    s = run(a.run, a.phase, a.seed, a.replay, a.model, a.solver)
    for m, r in s["mayors"].items():
        print(f"{m:9} moved {r['people_moved']:>7,}  after " +
              "  ".join(f"{h} {v:,}" for h, v in r["after"].items()))


if __name__ == "__main__":
    main()
