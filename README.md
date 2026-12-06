# Valparaíso: Four Mayors vs the Earth

*Build Hard or Die Trying: Utopia vs the Earth* (PangeAI · TUM.ai MomenTUM, San Francisco).

Four AI mayors, each grounded in a large, well-known governance framework, redesign **Valparaíso, Chile** to survive every worst-case hazard in PangeAI's data. Every plan is scored on **real PangeAI numbers**: people and buildings left in harm's way. Over **5 phases (2026–2050)** the best moves are adopted into a shared city, each mayor hears what worked and adapts, and a deterministic solver places every move. The result is shown in a **3D twin** where you can press **"Earth's turn"**.

**Every number below comes from a PangeAI call (call_id in `data/ledger/` and `data/raw/replies/`) or a committed script step on one. No synthetic data.**

## The city (today, worst case)

| | Value | Receipt |
|---|---|---|
| City | Valparaíso, mainland comuna (OSM relation 110808, islands dropped) | save_shapes `2440026fe10d2f34` |
| Residents 2025 | **264,210** | check_city `533b3725f338e2f4` |
| Wildfire zone | 193,447 | same |
| Landslide zone | 140,661 | same |
| Earthquake | scored through liquefaction: **0** residents in liquefaction zones | same |
| Coastal flood (1-in-1000 storm tide + 2100 sea level; upper bound) | 316 | same |
| River flood (1-in-500) | 102 | same |
| Heat (days > 35 °C, 2041–60) | 0; cooling 394 degree-days (p90) | read_sites `fb3dff302f27c355` |
| Green land / biomass carbon | 26,967 ha / 860,091 t | check_city `533b3725f338e2f4` |
| Safe buildable land | 3,540 ha (179 receipted destination tiles) | `data/derived/tiles.json` |

## Results

<!-- results:start -->
Run `final` (5 phases; regenerate with `python3 scripts/readme_results.py`).

| Hazard (worst case) | Today | 2050, adopted plan | Change |
|---|---|---|---|
| Landslide | 140,661 | 13,697 | -90% |
| Wildfire | 193,447 | 3,697 | -98% |
| River flood | 102 | 2 | -98% |
| Coastal flood | 316 | 114 | -64% |
| Earthquake (scored through liquefaction) | 0 | 0 | kept at 0 |

People moved by 2050: **219,845**, all rehoused inside the city on safe land.

| Phase | Adopted (§7 winner) | Moved (cumulative) | Landslide | Wildfire |
|---|---|---|---|---|
| 1 | gardener | 43,969 | 96,687 | 149,474 |
| 2 | planner | 87,938 | 58,306 | 106,937 |
| 3 | engineer | 131,907 | 34,106 | 63,725 |
| 4 | gardener | 175,876 | 15,446 | 39,411 |
| 5 | engineer | 219,845 | 13,697 | 3,697 |
<!-- results:end -->

### Sustainable: what the plan costs in green and biomass

- **Biomass falls 3.7%**: 860,091 t today → 828,286 t in 2050 (31,805 t lost), because new homes cover green land (`runs/final/p5_hybrid_scoreboard.json`). The goal in `docs/PLAN.md` (biomass after ≥ today) is **not met**. We add no offsets; the data has no growth rate for rewilded land.
- **Green land rises only under an assumption**: 26,967 ha → 29,657.5 ha, which is 913.6 ha lost under homes plus 3,604 ha from counting rewilded vacated hillsides as green. That rewilding gain is a design assumption, not a PangeAI measurement.
- **No vegetation is cleared for fire.** `defensible_space` means ember-resistant hardening of homes kept in place (non-combustible roofs, ember-proof vents, clean gutters), not fuel-free rings. Firebreaks are not counted as green (`engine/metrics.py`).

### Coastal defence: an argued case (not in the re-run)

The organisers keep flood zones fixed in the re-run; a defence can be argued separately with data. Ours, for the 5 `living_shoreline` measures (dunes, wetland, raised promenade):

- **Worst-case water level: 2.084 m** = 1.338 m storm tide (1-in-1000) + 0.746 m sea-level rise to 2100 (check_city `533b3725f338e2f4`, `coastal` block). Every coastal polygon in `data/derived/flood.geojson` has `surface_m` 2.084 (datum EGM2008).
- **So a barrier or living shoreline must keep a crest above 2.084 m (EGM2008)** to hold that water out. The toolkit gives no wave run-up or freeboard, so this is the minimum, not a design height, and we don't claim the measure reaches it.
- **Scored numbers don't change:** 114 residents stay in the coastal zone in the re-run; 113.48 of them are within reach of a living shoreline (a design assumption). The toolkit notes that defences are not modelled.

## How it works

1. **Tiles with receipts.** The city is cut into 445 source tiles (1 km) and 179 safe destination tiles (500 m). Each tile has its own `read_sites` receipt. Tile sums match check_city (264,209 vs 264,210 residents). Recipe: `data/build_tiles.py`.
2. **Four mayors** (`docs/PERSONAS.md`): **Engineer** (World Bank *Lifelines*, NIBS, Sendai, Chile NCh433), **Gardener** (IUCN Nature-based Solutions, CONAF, Valparaíso 2014 plan), **Neighbour** (UN Sendai, UNDRR MCR2030), **Planner** (Chile PNDU 2014, UN New Urban Agenda). Same model for all four; each sees only its own brief and lessons.
3. **The LLM decides strategy; a solver decides placement.** Each mayor returns a strategy (hazard priorities, caps, protect-in-place, measures, ideas with reasons). `engine/cpsat.py` (OR-Tools CP-SAT, fixed seed) places whole tiles under the caps. `engine/locks.py` rejects any plan that breaks a lock. **The LLM never writes a number.**
4. **Scoring** (`scoring/score.py`): after(h) = today(h) − vacated tiles(h) + new homes × zone share(h), for residents and building footprint. New homes and assets go only on tiles outside every zone, liquefaction included.
5. **Delphi rounds, 5 phases.** Isolated proposals → scored → the §7 winner is adopted → a bulletin (generated by code) goes to all four → keep / borrow / drop / new. Every LLM reply is recorded and replayed byte for byte (`mayors/replies/`).
6. **What "better" means** (`docs/PLAN.md` §7): a floor first (nobody left in two or more movable hazards), then the largest cut under caps on people moved and distance, ties to the worst-off neighbourhood, and the ranking shown under utilitarian, Rawlsian and sufficiency lenses. Deaths are not estimated.
7. **Minimum utopia**: shelters and escape routes on safe ground (`read_sites` receipts in `mayors/asset_receipts.json`), tram stops where people live after the move, rooftop solar + wind sized against the hot-year demand with storage for the evening peak (`data/derived/power_inputs.json`), and green land and biomass tracked against today.

## Re-run everything

```bash
# tests (engine, scoring, mayors, A9 pipeline checks)
uv run --with ortools --with pytest --with rasterio --with shapely --with numpy python -m pytest -q

# one phase for one mayor from a recorded strategy
uv run --with ortools python -m engine.run_phase --tiles data/derived/tiles.json \
    --strategy runs/final/p1_engineer_strategy.json --out /tmp/out

# score a plan against today (check_city receipt)
python3 scoring/score.py data/derived/tiles.json runs/final/p5_hybrid_plan.json data/raw/replies/533b3725f338e2f4.json

# the twin
python3 twin/scripts/build_layers.py && cd twin && npm install && npm run dev
```

## Where everything is

| Path | What |
|---|---|
| `data/derived/` | tiles.json, brief_inputs.json, flood.geojson, buildings.geojson, heights.json, power_inputs.json, manifests |
| `data/raw/replies/`, `data/ledger/` | every PangeAI reply and its ledger line (tool, args, call_id, data version) |
| `engine/` | solvers, locks, measures, events, bulletin, brief, metrics, receipts |
| `scoring/` | the single scorer |
| `mayors/` | persona prompts, strategy parser, infrastructure menu, recorded replies |
| `runs/final*` | the frozen runs: plans, scoreboards, events, bulletins, playbook |
| `twin/` | the CesiumJS 3D twin |
| `demo/` | demo script and film |
| `docs/` | PLAN, PERSONAS, LEARNING-LOOP, UTOPIA, DATA-LIMITS |

## Honest limits

See **[docs/DATA-LIMITS.md](docs/DATA-LIMITS.md)**: what the data can and can't prove, and every design assumption.

## Credits

The idea of comparing AI mayors that differ only in how they learn comes from [four-mayors](https://github.com/Bereket-Belachew/four-mayors) by Bereket Belachew (no licence: ideas only, no code copied). Data: PangeAI toolkit (JRC GHSL, Copernicus, IPCC AR6, GEM, NASA, ESA WorldCover, Global Solar and Wind Atlases, Overture Maps, OpenStreetMap contributors). 3D: CesiumJS (Apache-2.0).
