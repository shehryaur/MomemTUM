# Data limits and design assumptions

The brief: *"Say where your plan hits these limits; it counts toward proof."* This page lists what the PangeAI data can and can't prove, and every assumption we made on top of it.

## What the numbers measure

- **Exposure, not deaths.** Every hazard number counts people (and building footprint) living inside a worst-case zone. Deaths would need shaking intensity, building fragility and warning-time data we don't have, so **we don't estimate deaths**, not even as a range.
- **Worst case only.** River flood 1-in-500, storm tide 1-in-1000 on 2100 sea level, heat 2041–2060 (high emissions), the design earthquake (GEM PGA), liquefaction and landslide maps. Lower return periods (1-in-10, 1-in-100) are never quoted as results.
- **Earthquake is scored through liquefaction** (a PangeAI Discord message from the organisers, 5 Dec; recorded only as a comment in `engine/__init__.py`, no reply or log in the repo). The shaking zone covers the whole city, so moving people inside it changes nothing; liquefaction (0 residents today, 0.9% of the area; the check_city reply marks it "not modelled for 0.17% of residents", about 461 people) is kept at 0. Seismic retrofits are reported as a structural measure, never as reduced exposure.
- **Zones are fixed in the re-run.** Per the organisers, the wildfire zone (2020 WUI + 2017–2024 burns) and the flood zones don't move: sea walls, firebreaks and slope works don't redraw a zone in the scored numbers. Only moving people and buildings out lowers a judged number. A defence can still be argued separately with data, outside the re-run (see the coastal case below). Where we show "within reach of a measure", it is a design assumption, not measured protection.
- **Coastal defence, argued case.** The toolkit's worst-case coastal water level is 2.084 m (1.338 m storm tide + 0.746 m sea level 2100; check_city `533b3725f338e2f4`), and every coastal polygon in `data/derived/flood.geojson` has `surface_m` 2.084 on EGM2008. A living shoreline or barrier must keep its crest above that to hold the water out. The data has no wave run-up or freeboard, so this is a minimum, and the re-run still counts the coastal residents shown in the README results.
- **Green and biomass have a tile-sum gap.** The per-tile green and biomass fields sum slightly below check_city's city totals (the grid-geometry mask drops boundary slivers), so today's green land and biomass are read from the receipted `data/derived/brief_inputs.json`, and the tile fields are used only for the twin and for per-tile loss. The two figures differ by well under 2%.
- **Biomass falls under any relocation.** New homes cover green land and no biomass growth is claimed, so every plan that moves people loses biomass; the exact numbers are in the README results, not here. Green land rises only because rewilded vacated hillsides are counted as green, a design assumption.
- **No fire clearing.** `defensible_space` is ember-resistant hardening of homes (non-combustible roofs, ember-proof vents, clean gutters), with vegetation kept. The recorded agent prompt (`mayors/prompts/common.md`) and some recorded agent ideas (shown in the twin) still say "fuel-free rings"; they stay as recorded so replay is byte for byte, but nothing in the plan or its scores clears vegetation. Firebreaks never count as green.

## Resolution

| Layer | Resolution | Consequence |
|---|---|---|
| Heat, cooling demand | ~28 km | City-level only; shade and cooling can't be placed "where the heat lands" street by street |
| Liquefaction, landslide | 1 km classes | Tile-level decisions; a 1 km landslide cell can include safe streets |
| Earthquake (PGA) | 5 km | The whole city sits in one zone |
| Population, built-up | 100 m | People dots in the twin are placed inside their tile; position is visual only |
| Building height | 100 m cell mean (GHSL) | Heights in the twin are the cell mean at each footprint, not per building; cells reading 0 are drawn at 3 m |
| Source / destination tiles | 1 km / 500 m | Distances (moves, walking to shelters and tram stops) are between tile centres, so "within 600 m" is approximate |

## Gaps in the data

- **No tsunami layer.** Valparaíso has real tsunami risk (SHOA inundation maps); PangeAI has no layer for it. Escape routes go to shelters on safe tiles only.
- **No traffic, sensor or live data.** Transit is placed by where people live after the move, not by travel demand.
- **Soil carbon is not a live layer.** Sustainable is tracked with green land and above-ground biomass only.
- **Coastal flood ignores existing defences** so 316 is an upper bound.
- **Wildfire** is the 2020 wildland–urban interface plus 2017–2024 burns; it doesn't grow when new homes create new edges.

## Counting choices

- **Grid vs check_city.** Tile sums differ from check_city by at most 1 resident per hazard; scores start from the check_city receipt.
- **Mainland boundary.** OSM relation 110808 (`read_sites` fb3dff302f27c355) with islands dropped. It is not a strict subset of the full-commune polygon (the two boundary sources differ by a few cells at the edges), so only the mainland check_city `533b3725f338e2f4` figures are used.
- **Destination residents** (people already living on safe tiles) are counted once, inside the source tiles; the twin draws people from source tiles only.
- **New homes' footprint** = floor space ÷ floors, with floor space per resident = 47.17 m² (check_city city-wide built area ÷ residents); `built_m2` everywhere means footprint only.
- **Whole tiles only.** A tile is vacated entirely or not at all; fractional residents are rounded per tile in both the solver and the scorer.

## Design assumptions (not PangeAI numbers)

| Assumption | Where |
|---|---|
| Land opened per term and the floors rule | `mayors/sim.py`, `engine/export_plan.py` |
| Rewilded vacated hillsides count as regained green land (firebreaks don't); no biomass growth is claimed | `engine/metrics.py` |
| Power: per-capita electricity (World Bank/IEA 2023), rooftop share, panel and wind densities, storage sizing, contracted imports from curtailed Chilean solar and wind (Ember 2024) | `mayors/power.py` |
| Walking distances for shelters and tram stops | strategy `assets` |
| The hybrid world's plan each step is the §7 winner among the four sandbox worlds (not a merge of their moves); the Utopia is the judges' rubric winner at the final step | `docs/PLAN.md` §7 |

## What the AI does and doesn't do

The LLM agents choose strategy (priorities, caps, which neighbourhoods to protect in place, ideas with reasons). A deterministic solver places every move, and code computes every number. Every LLM reply is recorded and replayed, so a re-run reproduces every number byte for byte.
