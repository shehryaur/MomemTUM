# Demo script (3 minutes)

Every number has a footnote to a saved reply (`data/raw/replies/<call_id>.json`) or a committed
file. The final plan is the adopted one (`runs/final/adopted_*.json`, README results).

## 0:00 to 0:25 - The problem
Valparaíso, mainland. 264,210 people live here.[^1] 193,447 of them live in the wildfire zone,[^2]
140,661 in the landslide zone.[^2] Together, 219,848 people are in at least one of the two.[^3]
And the whole city sits in the 475-year earthquake zone.[^2]

## 0:25 to 0:50 - The baseline
Coastal flood: 316 people, an upper bound with no defences.[^2] River flood: 102.[^2]
Safe buildable land: 3,540 hectares.[^4] That's all the room we have to move people into.

## 0:50 to 1:20 - Four sandbox worlds
Click **Council**. Four simulated worlds in different sandboxes, each run by an AI agent, each from a real governance framework (docs/PERSONAS.md). Same model, same data.
Each plan has its own small sandbox; the star marks the plan that won the phase. The LLM picks strategy only; a solver places the moves; code does every sum.

## 1:20 to 1:55 - Learning, phase by phase
Press **play** on the timeline: Today, then 2030, 2035, 2040, 2045, 2050. Watch the citizen dots move out of the hazard zones to new homes (a picture, one dot is about 50 residents; the numbers come from the scoreboards). After each phase the best moves join the shared city and every agent
hears what worked. The council's per-phase record is in the README (council history). The final plan is chosen by the
judges' rubric: fewer people and buildings in each of landslide, wildfire, river flood and coastal flood, then most cells won.[^5]
Power: 130.4 MW average demand, 491.1 MW clean design capacity, 77.2% of demand met locally; the rest
depends on bought curtailed power (an assumption).[^6]

## 1:55 to 2:15 - Earth's turn
Press "Earth's turn" on the 2050 city. Every worst case plays in 3D over its real zone: coast flood, river flood, landslide, wildfire, then heat and earthquake over the whole city.[^7] Hazards are the worst case in every phase; only the city changes.

## 2:15 to 2:35 - Result and ethics
The sidebar shows today against the adopted plan: landslide 140,661 to 10,260 people, wildfire 193,447 to 3,468.[^5] 'Why this plan' shows which agent won each of the 8 cells.[^5]
We never count a quake retrofit as fewer people exposed: moving people can't lower the earthquake.
It's reported as a structural measure only (docs/PLAN.md, section 2).

## 2:35 to 3:00 - Drone 3D close-up
Click **Drone 3D** and open one of the six spots. These are real streets of Valparaíso rebuilt from drone video. They show the ground we are protecting; they do not show plan changes. Their map positions are placed by hand (an assumption).

## Rehearsal notes
1. Timing: aim for 2:45 spoken. Earth's turn now runs about 35 to 40 s in the twin (every worst case, one by one). Start it at 1:55 and talk over it; cut the power line first if over time. Time the whole run with a stopwatch, twice.
2. Clicks: Utopia view -> Council (four sandbox worlds) -> play the timeline 2030 to 2050 -> Earth's turn -> read the sidebar -> Drone 3D. The hazard chips (Coastal flood, River flood, Landslide, Wildfire) are the backup if play stalls.
3. Warm the tile cache and the splats before going on stage. Works keyless; Photoreal is optional and needs a Cesium ion token.
4. The twin labels may change slightly; describe by what it does.

[^1]: check_city `533b3725f338e2f4` (cross-check `aabada0aa4173e52`: 264,336).
[^2]: check_city `533b3725f338e2f4`.
[^3]: Local-grid script step: export_grid `098cd9df0c2cdf13` + land_budget.py.
[^4]: Sum of the 179 receipted destination tiles, `data/derived/tiles.json`.
[^5]: `runs/final/adopted_scoreboard.json` and `adoption.json`, computed by `scoring/adopt.py`.
[^6]: `runs/final/adopted_scoreboard.json` (demand_mw, clean_mw, clean_share_local); the curtailed-power assumption is in `README.md:69`.
[^7]: `data/derived/flood.geojson`, served to the twin as `twin/public/layers/flood.json` (built by `twin/scripts/build_layers.py`).
