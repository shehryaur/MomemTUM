# Demo script (3 minutes)

Every number has a footnote to a saved reply (`data/raw/replies/<call_id>.json`) or a committed
file. TBD means the number is not committed yet; do not say it on stage until it is filled in.

## 0:00 to 0:25 - The problem
Valparaíso, mainland. 264,210 people live here.[^1] 193,447 of them live in the wildfire zone,[^2]
140,661 in the landslide zone.[^2] Together, 219,848 people are in at least one of the two.[^3]
And the whole city sits in the 475-year earthquake zone.[^2]

## 0:25 to 0:50 - The baseline
Coastal flood: 316 people, an upper bound with no defences.[^2] River flood: 102.[^2]
Safe buildable land: 3,561 hectares.[^4] That's all the room we have to move people into.

## 0:50 to 1:20 - Four mayors
Four AI mayors, each from a real governance framework (docs/PERSONAS.md). Same model, same data.
The LLM picks strategy only; a solver places the moves; code does every sum.

## 1:20 to 1:55 - Learning, phase by phase
Five phases, 2026 to 2050. After each one the best moves join the shared city and every mayor
hears what worked. People in harm's way by phase: TBD.[^5] Hybrid result: TBD.[^5]
Power: demand TBD MW, clean supply TBD MW.[^6]

## 1:55 to 2:20 - The frontier
Click the frontier chart: people protected against people moved. Frontier points: TBD.[^5]

## 2:20 to 2:40 - The ethics choice
We never count a quake retrofit as fewer people exposed: moving people can't lower the earthquake.
It's reported as a structural measure only (docs/PLAN.md, section 2).

## 2:40 to 3:00 - Earth's turn
Press "Earth's turn": every worst case at once. Fire, landslides, the quake, floods at real depths
(363 flood polygons).[^7] Counters show today against the plan: TBD.[^5]

## Rehearsal notes
1. Timing: aim for 2:45 spoken; the twin's Earth's turn runs about 15 s, so start it at 2:40.
   Rehearse twice with a stopwatch; cut the power line first if over time.
2. Clicks: open twin at phase 1 → step the phase timeline 1 to 5 during 1:20 → open the frontier
   chart at 1:55 → press Earth's turn at 2:40. Warm the tile cache before going on stage.

[^1]: check_city `533b3725f338e2f4` (cross-check `aabada0aa4173e52`: 264,336).
[^2]: check_city `533b3725f338e2f4`.
[^3]: Local-grid script step: export_grid `098cd9df0c2cdf13` + land_budget.py.
[^4]: Sum of 180 receipted destination tiles, `data/derived/brief_inputs.json`.
[^5]: TBD, from runs/ outputs (owner: a5, hybrid and phases).
[^6]: TBD, demand_mw / clean_mw (owner: power).
[^7]: `data/derived/flood.geojson`.
