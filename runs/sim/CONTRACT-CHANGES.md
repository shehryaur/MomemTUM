# Contract changes in runs/sim/run.json

Backward compatible additions to the `sim.json` contract in SIM-SPEC.md. Nothing the
contract names was renamed or removed; a reader that follows the contract ignores these.

- `record` (top level): `{"calls", "solver", "solver_seed", "steps", "note"}` - how the record
  was made: LLM attempts spent on it, solver and its seed, step count, and the population
  note. `calls` counts every recorded attempt (retries included), so a replay reports the
  same number.
- Step `scoreboard`: `moved_this_step` (people moved in this step only), `housed` (people
  placed; the lock is `people_moved == housed`), `receipts` (the `read_sites` call ids the
  numbers come from).
- Step `llm`: `model` beside `response_file` and `prompt_hash`.
- Step `policy`: `params` carries the strategy's own parameters (`escalation` when the
  solver raised the distance cap, `experiment` when a mayor set one).
- Hybrid step: `picked_from` and `pick_reason` (as the contract shows) plus `failed`
  (`{mayor: error}`) when a hybrid candidate's proposal could not be recorded.
- `winner_by_step`: `gate` (did every candidate pass the hazard gate) and `biomass_lost_t`
  (`{mayor: tonnes}`) beside `mayor`, `cells_won`, `rule`. `cells_won` lists the mayors that
  passed the gate; only when none does, it ranks all four (and `gate` is false).
- A step where a sandbox has no moves left (or its proposal failed) records one
  `{"primitive": "none", "reason": "no further moves: ..." | "no move this step: ..."}`
  decision, `llm: null`, and the unchanged cumulative plan.

Run: `runs/sim/run.json`, replies under `mayors/replies/sim/s0/`; replay with
`uv run --with ortools python -m mayors.sim --run sim --seed 0 --steps <recorded horizon> --replay`.
