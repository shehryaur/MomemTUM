# Contributing: who builds what

How the work on [docs/PLAN.md](docs/PLAN.md) is split between the two machines. Times are SF. Hand-in is **Sun 6 Dec 12:30**.

| Machine | Person / agent | Owns |
|---|---|---|
| A | Ali / fetching-agouti | Research, data scraping, every PangeAI call, token-heavy runs (agent loop), bonus model |
| S | Shehryar / cool-apron | Implementation: solver, engine glue, twin and dashboard, README, demo, film |

## Rules for both

- **One owner per folder.** Only the owner edits a folder. To change someone else's folder, send a Murmur message and let the owner make the change.
- **Branches:** `ali/<topic>` and `shehryar/<topic>`, merged into `plan-final` by PR. Nobody pushes to `main` until hand-in.
- **Numbers:** every number comes from a PangeAI call_id in a ledger log (`data/ledger/calls.jsonl`, `calls_valparaiso_utopia.jsonl`, `calls_scenes.jsonl`) or from a committed script step on one. LLMs never write exposure numbers or receipts. The only numbers an agent writes are its own strategy settings (weights, caps), kept as labelled decisions in `strategy.json`. No synthetic data in `twin/`, the README or the film.
- **Hand-off:** when an output lands, the owner sends one Murmur message with the commit hash and the path.
- **Interfaces are frozen once agreed.** To change a schema below, edit this file in a PR and let the other side approve it.

## Folders

| Folder | Owner | What's in it |
|---|---|---|
| `data/` (ledger, raw, boundary, derived) | A | PangeAI replies, receipts, tile catalogue |
| `scoring/` | A | `score.py` (plan formula) and its tests |
| `mayors/` | A | persona prompts, agent loop runner, recorded LLM replies |
| `bonus/` | A | satellite model, finds, chips |
| `engine/` | S | state brief, solver, bulletin, event log writer, lock checks |
| `twin/` | S | CesiumJS twin and dashboard |
| `README.md`, `docs/DATA-LIMITS.md` | S | write-up, data limits |
| `demo/` | A | demo script, film (moved from S, 2026-12-05) |
| `docs/PLAN.md`, `docs/PERSONAS.md`, `docs/LEARNING-LOOP.md`, this file | both | change only by PR |

## Work items

### Machine A (Ali)

| # | Item | Inputs | Outputs (format) | Checkpoint |
|---|---|---|---|---|
| A1 | Tile catalogue + additivity tests (a, b, c) | boundary b608a41a0eabef52, export_grid lattice, read_sites | `data/derived/tiles.json`, `data/derived/additivity_a.md` (test a, pass/fail + call_ids; b and c have no file yet) | Sat 20:00 |
| A2 | Scorer: today − vacated + placed × zone_share | `tiles.json`, `plan.json` | `scoring/score.py`, `scoring/tests/`; `runs/<run>/p<phase>_<mayor>_scoreboard.json` | Sat 21:00 |
| A3 | Agent persona prompts (4) from PERSONAS.md | `docs/PERSONAS.md`, state brief | `mayors/prompts/<mayor>.md` | Sat 21:00 |
| A4 | Agent loop, step 1 end to end, with record-replay | E1 state brief, E2 solver, A3 | `mayors/replies/<run>/<step>_<mayor>.json`, `runs/<run>/p<step>_<mayor>_events.jsonl` | **Sat 23:00** |
| A5 | Full runs: the step simulation (four sandbox worlds + hybrid), playbook | A4, E2–E4 | `runs/sim/` (`run.json`, per-step plans and scoreboards, `playbook.json`); the earlier shared-city council run stays in `runs/final/` as history | **frozen Sun 06:00** |
| A6 | Bonus model (+10), **on hold until A4–A9, D2, D3 are built** (hold lifted: built in parallel per PLAN §12.5, merge 6e37cc6) | Sentinel-2 2026 scene ca12e518afce72c5, a ~2020 scene, Overture 7524f3d5d05c0fcc, grid 098cd9df0c2cdf13 | `bonus/finds.geojson`, `bonus/metrics.json`, `bonus/chips/*.png`, `bonus/README.md` | Sun 06:00 |
| A7 | Building heights retry (building_height_100m) | export_grid | `data/derived/heights.json` (footprint id → m), or a "design heights, labelled" note | Sun 03:00 |
| A8 | State-brief data: exposure per neighbourhood, safe land, slope, land cover, solar/wind, roads, grid | ledger exports | `data/derived/brief_inputs.json` | Sat 21:00 |
| A9 | Receipts check: every number in README, twin and film traces to the ledger | all outputs | `data/derived/receipts_check.md` (pass/fail); the tests under "Tests before the freeze" (`tests/test_a9.py`) | Sun 11:30 |

### Machine S (Shehryar)

| # | Item | Inputs | Outputs (format) | Checkpoint |
|---|---|---|---|---|
| E1 | State brief builder | `brief_inputs.json`, last step's `scoreboard.json`, agent's own lessons | `engine/brief.py` → `brief_<step>_<mayor>.md` | Sat 21:30 |
| E2 | Solver: greedy first, then CP-SAT (fixed seed, 1 worker) | `tiles.json`, `strategy.json` | `engine/solver.py` → `plan.json` | greedy Sat 21:30, CP-SAT Sun 01:00 |
| E3 | Lock checks: everyone housed, inside boundary, worst case only | `plan.json`, `tiles.json` | `engine/locks.py` (raises on a violation) | Sat 21:30 |
| E4 | Bulletin + event log writer | `plan.json`, `scoreboard.json` | `engine/bulletin.py` → `bulletin_<phase>.md`; `engine/events.py` → `events.jsonl` | Sat 22:30 |
| T1 | CesiumJS twin on real data (no synthetic data) | `data/`, `runs/final/`, `bonus/finds.geojson` | `twin/` static build (public link: to do) | first view Sun 02:00, final Sun 09:00 |
| T2 | Dashboard: timeline, agent rail, frontier, learning curve, Chronicler, ethics tab, receipts drawer | `scoreboard.json`, `events.jsonl` | `twin/src/` | Sun 09:00 |
| D1 | README + data limits | everything | `README.md`, `docs/DATA-LIMITS.md` | Sun 11:30 |
| D2 (owner A) | 3-minute demo script + two rehearsals | twin | `demo/script.md` | Sun 11:00 |
| D3 (owner A) | One-minute film | twin | `demo/film.mp4` (zipped) | Sun 10:00 |

## Interfaces (file formats)

All JSON is UTF-8, sorted keys, numbers rounded so reruns are byte-identical. Per-run files are named `p<phase>_<mayor>_<kind>.json[l]`.

**`data/derived/tiles.json`** (A1, read by E2, A2, T1)
```json
{"grid_call_id": "098cd9df0c2cdf13", "boundary_ref": "b608a41a0eabef52",
 "tiles": [{"id": "t0001", "kind": "source|destination", "geometry": {"type": "Polygon", "coordinates": []},
   "area_ha": 0.0, "residents": 0, "built_m2": 0,
   "in_zone": {"landslide": {"residents": 0, "built_m2": 0, "zone_share": 0.0}, "wildfire": {}, "flood_river": {}, "flood_coast": {}},
   "call_id": "read_sites call_id"}]}
```

**`strategy.json`** (written by the agent in A4, read by E2)
```json
{"phase": 1, "mayor": "engineer|gardener|neighbour|planner", "seed": 0,
 "weights": {"landslide": 1.0, "wildfire": 1.0, "flood_river": 1.0, "flood_coast": 1.0},
 "density_cap": 0, "distance_cap_km": 0, "relocation_cap": 0, "land_cap_ha": 0,
 "reserved_green": ["t0001"], "protect_in_place": ["t0002"],
 "ideas": [{"text": "...", "reason": "..."}]}
```

**`plan.json`** (E2, read by A2, E3, E4)
```json
{"phase": 1, "mayor": "engineer", "solver": {"name": "greedy|cpsat", "seed": 0, "time_limit_s": 30},
 "vacated": ["t0001"], "placed": [{"tile": "t0100", "residents": 0, "built_m2": 0}],
 "flows": [{"from": "t0001", "to": "t0100", "people": 0, "km": 0.0}]}
```

**`scoreboard.json`** (A2, read by E1, E4, T2)
```json
{"phase": 1, "mayor": "engineer", "today": {"landslide": 140661}, "after": {"landslide": 0},
 "today_built": {"landslide": 0}, "after_built": {"landslide": 0},
 "people_moved": 0, "safe_ha_used": 0, "floor_left": 0, "floor_met": true, "locks_ok": true,
 "green_ha": {"today": 0, "after": 0, "source": "..."}, "biomass_t": {"today": 0, "after": 0, "source": "..."},
 "shelter_coverage": {"value": 0.0}, "transit_coverage": {"value": 0.0}, "receipts": ["call_id"]}
```

**`events.jsonl`** (E4 writes, A4 adds the llm fields; read by T2 and the Chronicler): one line per action
```json
{"event_id": "p1-engineer-0001", "phase": 1, "mayor": "engineer", "primitive": "vacate|move|land_use|asset",
 "cause": "...", "from": "t0001", "to": "t0100", "people": 0,
 "delta": {"landslide": {"value": 0, "source": "receipt|computed|local-grid", "call_id": "...", "formula": "..."}},
 "solver": {"name": "cpsat", "seed": 0, "time_limit_s": 30}, "state_after_hash": "sha256",
 "llm": {"model": "...", "prompt_hash": "sha256", "response_file": "mayors/replies/..."}}
```

**`bonus/finds.geojson`** (A6, read by T1): FeatureCollection; properties `class` (building|park), `confidence`, `hazard`, `area_m2`, `receipts` (call_ids), `chip` (path).

## Schema additions (approved by both, 2026-12-05)

Additive; nothing above breaks.

- **tiles.json, per tile:** `centroid` `{"value": [lon, lat], "source": "computed"}` · `neighbourhood` `{"name", "osm_id"}` from OSM place polygons, or null · `green_ha`, `biomass_t`, `slope_mean_deg`, `solar_pvout`, `wind_power_100m`, each `{"value", "source": "local-grid", "call_id"}` · optional `outside_boundary: true`. Source tiles on the 1 km grid (10 cells); destination tiles on a 500 m layer, zone_share 0 for all four movable hazards.
- **strategy.json:** `assets` `{"shelter_max_walk_m", "solar_mw_target", "transit"}` · `rewild_vacated` · `floor` (force tiles exposed to ≥2 movable hazards) · optional `time_limit_s`.
- **plan.json:** `land_use` `[{"tile", "to": "native_forest|park|firebreak"}]` (firebreak is cleared land: never counted as green) · `assets` `[{"type": "shelter|solar|wind|tram_stop|route", "tile", "capacity", "mw", "call_id"}]` (asset.call_id = the read_sites receipt proving 0 in every zone and inside the boundary).
- **scoreboard.json:** `today_built`, `after_built` per hazard · `shelter_coverage`, `transit_coverage`. Planned, not in the per-agent scoreboards in `runs/final/`: `worst_neighbourhood_share` (not emitted anywhere); `demand_mw` (cites its per-capita figure plus cooling degree-days from read_sites fb3dff302f27c355) and `clean_mw` come from `engine/power.py`; `lens_rank` `{"utilitarian", "rawls", "sufficiency"}` is written by the council (`mayors/council.py`). `people_km` is an event delta (`move` events), not a scoreboard key. After rewilding, a vacated tile's green_ha and biomass_t are `"source": "computed"` from the assigned land cover (a design assumption, never shown as measured); today's values stay receipts.
- **MW** = design capacity × solar_pvout (or wind_power_100m), source `"computed"`, with the yield's call_id.
- **events.jsonl:** primitives `vacate | move | land_use | asset`.

## Tests before the freeze (Sun 06:00)

Owned by A (A9) and run on both machines:
- Edge cases: an empty plan scores exactly today; a plan with every source tile vacated; ties broken by Rawls, then by fewest people moved.
- Lock violations: residents after ≠ today, a placed tile outside the boundary, a destination tile with zone_share > 0. Each must raise.
- Frozen re-run: replaying `runs/final/` from recorded LLM replies gives byte-identical `scoreboard.json` and `events.jsonl`.
- Receipts: every number in the README, twin and film maps to a call_id or a script step.
