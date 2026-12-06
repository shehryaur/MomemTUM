# Utopia plan: every hazard, every case, least sacrifice

Our reading of the brief (source not recorded in the repo; the organiser guidance we do cite is in PLAN §1): take a qualifying city, assume the worst case, build the adaptation. Use warnings where they exist (or build the station that gives them) for a lockdown window; where hazards come with little or no warning, the infrastructure itself must be ready.

## The rule
1. **Protect in place first, within the §7 floor and the frontier choice.** Mayors may lean towards keeping people home with measures, but the hybrid (§7 council) world still picks each step's plan by PLAN §7 (floor first, then the largest cut under the distance cap and the computed density, coverage and land limits). "Least sacrifice" is one end of the frontier, not a rule that overrides it.
2. **Move only where no measure is enough**, and put the tiles exposed to two or more movable hazards first (the PLAN §7 floor; how many people are left there, `floor_left`, is reported in the results).
3. **Cover every hazard in both cases:** *warned* (a forecast gives hours to days) and *sudden* (no warning). The mayor's reply is rejected if any pair is uncovered, or if a sudden case has no physical measure besides shelters (`mayors/strategy.py`).
4. **Honest scoring.** Measures never change a PangeAI exposure number; only moving people does. Each hazard shows two figures: *in zone* (receipt) and *in zone but covered by measure X* (computed from tile receipts, a design assumption). Covered means: the tile is in the zone (receipt), the measure sits on the tile or within its cited reach, and for shelters, residents are within walking distance and shelter capacity covers them. Reach and capacity are cited constants.
5. **Who decides what:** the sandboxes follow their personas, the hybrid uses §7, and the final **Utopia** is the judges' Hazard-proof rubric winner at the final step (README).

## Hazard × case → measures
Closed menu in `mayors/infra.json`; mayors switch items on, code places them on tiles.

| Hazard (PangeAI layer) | Warned | Sudden |
|---|---|---|
| Landslide | landslide_monitoring, shelters_and_routes | slope_stabilisation, native_fire_belt, quebrada_drainage, shelters_and_routes |
| Wildfire | fire_detection, shelters_and_routes | defensible_space, native_fire_belt, lifeline_redundancy, shelters_and_routes |
| River flood | flood_warning, shelters_and_routes | quebrada_drainage, lifeline_redundancy, shelters_and_routes |
| Coastal flood | flood_warning, shelters_and_routes | living_shoreline, lifeline_redundancy, shelters_and_routes |
| Earthquake (whole city) | shelters_and_routes | seismic_retrofit, lifeline_redundancy, shelters_and_routes |
| Heat (hot_days) | cool_city | cool_city |
| Liquefaction | 0 residents today (check_city 533b3725f338e2f4): no new homes on it | same |

## Compound cases (design intent; Earth's turn in the twin plays each hazard alone, then all at once, not these sequences)
- **Quake, then fire:** retrofit and looped water and power (lifeline_redundancy); ember-hardened homes (defensible_space: non-combustible roofs, vents, gutters; no clearing) hold.
- **Fire, then landslide:** burned slopes slide in the next rain; native_fire_belt and quebrada_drainage on burned tiles.
- **Storm tide plus river flood:** living_shoreline and quebrada_drainage together; flood_warning gives the lockdown window.

## Data limits
- Tsunami has no PangeAI layer: routes end at shelters on safe tiles only.
- Warning lead times and measure capacities are not PangeAI numbers. Any figure shown is a cited constant.
