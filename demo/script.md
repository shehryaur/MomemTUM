# Demo script (3 minutes)

Every number has a footnote to a saved reply (`data/raw/replies/<call_id>.json`) or a committed
file. The final plan is the adopted one (`runs/final/adopted_*.json`, README results).

## 0:00 to 0:25 - The problem
Valparaíso, mainland. 264,210 people live here.[^1] 193,447 of them live in the wildfire zone,[^2]
140,661 in the landslide zone.[^2] Together, 219,848 people are in at least one of the two.[^3]
And the whole city sits in the design earthquake zone.[^2]

## 0:25 to 0:50 - The baseline
Coastal flood: 316 people, an upper bound with no defences.[^2] River flood: 102.[^2]
Safe buildable land: 3,540 hectares.[^4] That's all the room we have to move people into.

## 0:50 to 1:20 - Four mayors
Four AI mayors, each from a real governance framework (docs/PERSONAS.md). Same model, same data.
The LLM picks strategy only; a solver places the moves; code does every sum.

## 1:20 to 1:55 - Learning, step by step
Eighteen four-year steps, 2026 to 2098, in four sandboxes plus the hybrid. After each step every mayor
hears what worked. The step-by-step record is in the twin; the earlier five-phase council run is kept in the README as history. The final plan is chosen by the
judges' rubric: fewer people and buildings in each of landslide, wildfire, river flood and coastal flood, then most cells won.[^5]
Power: 130.4 MW average demand, 229.6 MW clean design capacity, 40.1% of demand met locally; the rest
depends on bought curtailed power (an assumption).[^6]

## 1:55 to 2:20 - Why this plan
The sidebar's 'Why this plan' table shows which mayor won each of the 8 cells.[^5]

## 2:20 to 2:40 - The ethics choice
We never count a quake retrofit as fewer people exposed: moving people can't lower the earthquake.
It's reported as a structural measure only (docs/PLAN.md, section 2).

## 2:40 to 3:00 - Earth's turn
Press "Earth's turn": every worst case at once. Coast flood, river flood, landslide and wildfire each in its zone, then all four at once.[^7] The sidebar shows today against the adopted plan: landslide 140,661 to 25,295 people, wildfire 193,447 to 9,091.[^5]

## Rehearsal notes
1. Timing: aim for 2:45 spoken; the twin's Earth's turn runs about 11 s, so start it at 2:40.
   Rehearse twice with a stopwatch; cut the power line first if over time.
2. Clicks: Utopia view -> Tour (3 min) or the Coastal flood, River flood, Landslide and Wildfire chips (of six; the others are Liquefaction and Heat days) -> click a project -> Earth's turn at 2:40.
   Warm the tile cache before going on stage.

[^1]: check_city `533b3725f338e2f4` (cross-check `aabada0aa4173e52`: 264,336).
[^2]: check_city `533b3725f338e2f4`.
[^3]: Local-grid script step: export_grid `098cd9df0c2cdf13` + land_budget.py.
[^4]: Sum of the 179 receipted destination tiles, `data/derived/tiles.json`.
[^5]: `runs/final/adopted_scoreboard.json` and `adoption.json`, computed by `scoring/adopt.py`.
[^6]: `runs/final/adopted_scoreboard.json` (demand_mw, clean_mw, clean_share_local); the curtailed-power assumption is in `README.md:69`.
[^7]: `data/derived/flood.geojson`, served to the twin as `twin/public/layers/flood.json` (built by `twin/scripts/build_layers.py`).
