# Valparaíso: Four Mayors vs the Earth

*Build Hard or Die Trying: Utopia vs the Earth* (PangeAI · TUM.ai MomenTUM, San Francisco).

**Live 3D twin:** https://momentum-valparaiso-twin.vercel.app

Four AI mayors, each grounded in a large, well-known governance framework, redesign **Valparaíso, Chile** to survive every worst-case hazard in PangeAI's data. Every plan is scored on **real PangeAI numbers**: people and buildings left in harm's way. Over **5 phases (2026–2050)** the best moves are adopted into a shared city, each mayor hears what worked and adapts, and a deterministic solver places every move. The result is shown in a **3D twin** where you can press **"Earth's turn"**.

## For judges / Geoffrey

Every claim maps to a file and a receipt. Numbers are in the sections below; `data/check_receipts.py` traces each one to a call_id or a committed script step.

| Criterion | What proves it | Where |
|---|---|---|
| **Live twin** | Open it in a browser: Tour, Earth's turn, hazard chips, Drone 3D, Council. | https://momentum-valparaiso-twin.vercel.app |
| **Hazard-proof** (30) | People and building footprint in the worst-case zone, today vs the adopted plan, for landslide, wildfire, river flood and coastal flood. Earthquake and heat are city-wide and reported, not gated. | Results below; `runs/final/adopted_scoreboard.json`, `runs/final/adoption.json`, `scoring/score.py`, `scoring/adopt.py`; receipts in `data/ledger/` and `data/raw/replies/` |
| **Smart** (15) | LLM picks strategy only; a fixed-seed solver places whole tiles; code does every sum; every reply is recorded and replayed. Four mayors learn across 5 phases. | How it works below; `engine/cpsat.py`, `engine/locks.py`, `mayors/replies/`, `docs/PERSONAS.md`, `docs/LEARNING-LOOP.md` |
| **Sustainable** (15) | Biomass, green land and clean power, with assumptions labelled. Biomass falls (31,716 t lost); we say so. | "Sustainable and power" in Results; `engine/metrics.py`, `data/derived/power_inputs.json`, `docs/DATA-LIMITS.md` |
| **Flair** (40) | 3D twin: phase timeline, council panel, citizen dots, Earth's turn, "How it's built", drone 3D. Every number on screen carries its source. | "What you'll see in the twin" below; `twin/`, `demo/script.md` |
| **Bonus** (+10) | U-Net on one Sentinel-2 image, trained on Modal GPUs, out-of-fold scores, precision-first finds in the hazard zones, 10 picks each checked with `read_sites`. | `bonus/README.md`, `bonus/metrics.json`, `bonus/finds.geojson`, `bonus/finds_top10.geojson`, `bonus/finds.py`; shown in the twin as "Satellite model finds" |
| **Lock: everyone stays** | Residents after = residents today (264,210), held by construction. All 219,321 moved people are rehoused inside the city. | `scoring/score.py`, `engine/locks.py`, `runs/final/plan_city.geojson` (104 shapes, 264,210 residents) |
| **Lock: worst case only** | Hazard maps are PangeAI's fixed worst case (1-in-500 river, 1-in-1000 coast + 2100 sea level, 475-year quake). Nothing is escalated or softened per phase. | `data/derived/flood.geojson`, check_city `533b3725f338e2f4`, `docs/DATA-LIMITS.md` |
| **Lock: at least 100k people and 2 hazards** | 264,210 residents; landslide (140,661) and wildfire (193,447) each exceed 100k. | The city table below; check_city `533b3725f338e2f4` |

## What you'll see in the twin

Run it: `cd twin && npm install && npm run dev`. It works with no key (keyless imagery, no terrain). Keys are optional, see `twin/README.md`.

- **Phase timeline.** Today, then 2030, 2035, 2040, 2045, 2050. Click a stop or press play. Phases 1 to 4 show the council's pick for that phase; the last stop shows the adopted plan. Data: `twin/public/layers/phases.json`, built by `scoring/export_phases.py`.
- **Mayors' Council.** Four square live 2D sandboxes, one per mayor, for the chosen phase. Hover a mayor to see its step-by-step thinking and decision, read from its real data. A star marks the plan that won; "adopt" sets the 3D city to that phase.
- **How we fight it.** For each hazard, 3 to 5 creative fixes (prevent, protect, recover), each with the mayor who backs it and a tag: "in the plan" or "idea". Fixes carry no numbers: we only show numbers with receipts. Data: `twin/src/hazardFixes.js`, sourced to `twin/public/layers/projects.json` and the mayors' prompt rules.
- **Numbers panel.** The panel on the right can be closed with × and reopened with the "Numbers" button.
- **Citizen dots.** One dot is about 50 residents. It is a picture, not a count: the people numbers on screen come from the scoreboards. Dots move from vacated tiles to new homes as the phases advance, and pulse red while still inside a shown hazard.
- **Earth's turn.** Every worst case plays over the real zones in 3D: coastal flood, river flood, landslide, wildfire, then heat and earthquake over the whole city. The sidebar shows today against the adopted plan. Game-style effects (flames and smoke on buildings, water over flood zones, debris) are illustrative, drawn on PangeAI's zones.
- **Hazard chips, relocation routes, projects.** One hazard at a time; click any project for its sourced numbers. Design assumptions are tagged `assumption`.
- **How it's built.** A short story that stacks the twin layer by layer (ground, buildings, heights, hazards, 25 years, plan, drone), each step with its source.
- **Drone 3D.** Six Gaussian splats of Valparaíso trained on Modal from a 4K drone video (`splat/train_modal.py`, `splat/publish.py`), shown inside the twin from `twin/public/splats/index.json` (inside the 3D city via Cesium ion when the ion token is set; the iframe viewer is the keyless fallback), and uploaded as six Cesium ion assets (IDs in `docs/progress.md`). Their map positions are placed by hand and tagged `assumption`; the splats show real streets, not plan changes.
- **Fixes as 3D models (in progress).** The fixes appear as 3D models in the Utopia view; `twin/src/map/fixes3d.js` is being built and is not wired yet.
- **Photoreal (optional).** Google Photorealistic 3D Tiles through Cesium ion. It needs a key; without one the button is hidden.
- **Satellite model finds.** The bonus model's finds drawn in the hazard zones.

**The final plan** is chosen by the judges' own rubric (`scoring/adopt.py`): a plan must have fewer people and fewer buildings in harm's way than today in each of landslide, wildfire, river flood and coastal flood (heat and earthquake shaking cover the whole city and are not gated); then the plan that wins the most cells (4 hazards x people, buildings) is adopted, and ties go to the least biomass lost. The adoption table below shows how many of the 8 cells each candidate won. The council's own "hybrid" history (the per-phase winners that built phases 1 to 4) is kept unchanged under `runs/final/p*_hybrid_*`.

**Every number below comes from a PangeAI call (call_id in `data/ledger/` and `data/raw/replies/`) or a committed script step on one. No synthetic data.**

## The city (today, worst case)

| | Value | Receipt |
|---|---|---|
| City | Valparaíso, mainland comuna (OSM relation 110808, islands dropped) | boundary refs `b608a41a0eabef52` (call `2440026fe10d2f34`) and `ba7f5325a0e5a217` (call `33d1a4d60c565feb`), see Hand-in |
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
Adopted plan: **planner**'s phase-5 plan (`runs/final/adopted_plan.json`). Regenerate with `uv run --with shapely --with numpy python scripts/readme_results.py`.

**People in the worst-case zone** (people)

| Hazard | Today | Plan, repo count | Change | Plan, area-share count | Change |
|---|---|---|---|---|---|
| Landslide | 140,661 | 10,260 | -93% | 10,313 | -93% |
| Wildfire | 193,447 | 3,468 | -98% | 3,333 | -98% |
| River flood | 102 | 0 | -100% | 0 | -100% |
| Coastal flood | 316 | 122 | -61% | 119 | -62% |

**Building footprint in the worst-case zone** (m2)

| Hazard | Today | Plan, repo count | Change | Plan, area-share count | Change |
|---|---|---|---|---|---|
| Landslide | 5,643,432 | 402,544 | -93% | 409,209 | -93% |
| Wildfire | 9,976,801 | 113,303 | -99% | 119,812 | -99% |
| River flood | 10,094 | 14 | -100% | 28 | -100% |
| Coastal flood | 33,527 | 10,853 | -68% | 10,832 | -68% |

Earthquake (scored through liquefaction): 0 people in liquefaction zones today, 0 in the plan (nothing to cut, kept at 0). Heat is city-wide, so moving people does not change it.

*Repo count* adds the `read_sites` zone totals of each tile (`scoring/score.py`). *Area-share count* is the organisers' described method (our implementation): each saved shape's residents (or footprint) times the share of the shape inside the zone (floods from `flood.geojson`). For landslide and wildfire there are no zone polygons in the repo, so each tile's zone share is spread evenly over its shapes: that is **our assumption**, not the organisers' exact method. They differ because the shapes are cut from tiles and clipped to the boundary, so area shares are not exactly the zone populations.

**Adoption** (`scoring/adopt.py`, `runs/final/adoption.json`): brief Hazard-proof rubric: gate fewer people and buildings than today in each of landslide, wildfire, river flood and coastal flood; then most hazard x (people, buildings) cells won; then least biomass lost.

| Candidate (phase 5) | Passes gate | Cells won of 8 | Biomass lost (t) |
|---|---|---|---|
| planner (adopted) | yes | 6 | 31,716 |
| engineer | yes | 2 | 31,805 |
| gardener | yes | 2 | 29,275 |
| neighbour | yes | 0 | 28,077 |

**People moved: 219,321**, all rehoused inside the city on safe land (64 destination tiles, 192 tiles vacated). Why whole tiles: a tile is vacated entirely or not at all. In the vacated tiles, between 7,597 and 13,753 of the 219,321 people (3.5% to 6.3%) lived outside all four zones; the range exists because tiles report zone totals, not per person, and zones can overlap.

**Sustainable and power**

- Biomass: 860,091 t today, 828,375 t in the plan: **31,716 t lost** (3.7%), the second-highest loss of the four candidates (engineer 31,805 t, gardener 29,275 t, neighbour 28,077 t). No growth is claimed.
- Green land: 26,967 ha today, 29,731 ha after: 907 ha lost under homes, 3,670 ha gained by counting rewilded vacated hillsides as green (**assumption**).
- Clean power sized for the hottest year: demand 130.4 MW average, 170.6 MW peak; design capacity 491.1 MW (426.4 MW rooftop solar, 64.7 MW wind, 105.9 MW / 423.5 MWh storage).
- **Local clean share: 77.2%** of demand. Reaching 100% depends on buying 271,607 MWh/yr of Chile's curtailed solar and wind (4.8% of 5,642 GWh curtailed in 2024, Ember) (**assumption**), on a wind capacity factor of 0.36 (IRENA 2023, **assumption**) and rooftop ratios from `data/derived/power_inputs.json` (**assumptions**).
- Shelters within 500 m of 96.5% of residents; tram stops within 600 m of 100%. The plan lists 351 assets; the receipt count in the scoreboard (315) excludes the 36 tram stops, which are added after the receipts are counted.
- Whole-city export: 104 shapes, 264,210 residents (`runs/final/plan_city.geojson`); 229 empty pieces (no people, no buildings) left out (0.36 people and 68 m2 of buildings in total; their few people are added to the new-home shapes by the rounding, never to a zone).

**Council history** (the recorded hybrid run; phases 1 to 4 built the adopted plan, phase 5 is superseded by the adoption above):

| Phase | Council winner | Moved (cumulative) | Landslide | Wildfire |
|---|---|---|---|---|
| 1 | gardener | 43,969 | 96,687 | 149,474 |
| 2 | planner | 87,938 | 58,306 | 106,937 |
| 3 | engineer | 131,907 | 34,106 | 63,725 |
| 4 | gardener | 175,876 | 15,446 | 39,411 |
| 5 | engineer (not adopted: the rubric picked planner) | 219,845 | 13,697 | 3,697 |
<!-- results:end -->

### Sustainable and assumptions

The biomass, green-land and power numbers are generated above. Three things are design assumptions, not PangeAI measurements: the green gain from rewilding vacated hillsides (no biomass growth is claimed), the 100% clean share (it needs bought curtailed national power, a wind capacity factor of 0.36 and the rooftop ratios), and "within reach of a measure". No vegetation is cleared for fire: `defensible_space` means ember-resistant hardening of homes kept in place, and firebreaks are not counted as green (`engine/metrics.py`).

### Coastal defence: an argued case (not in the re-run)

The organisers keep flood zones fixed in the re-run; a defence can be argued separately with data. Ours, for the 5 `living_shoreline` measures (dunes, wetland, raised promenade):

- **Worst-case water level: 2.084 m** = 1.338 m storm tide (1-in-1000) + 0.746 m sea-level rise to 2100 (check_city `533b3725f338e2f4`, `coastal` block). Every coastal polygon in `data/derived/flood.geojson` has `surface_m` 2.084 (datum EGM2008).
- **So a barrier or living shoreline must keep a crest above 2.084 m (EGM2008)** to hold that water out. The toolkit gives no wave run-up or freeboard, so this is the minimum, not a design height, and we don't claim the measure reaches it.
- **Scored numbers don't change:** the coastal row above is what the re-run counts. How many of those residents are within reach of a living shoreline is `within_reach.flood_coast` in `runs/final/adopted_scoreboard.json` (a design assumption). The toolkit notes that defences are not modelled.

## How it works

1. **Tiles with receipts.** The city is cut into 445 source tiles (about 1 km) and 179 safe destination tiles (about 500 m). Each tile has its own `read_sites` receipt. Tile sums match check_city to within one resident. Recipe: `data/build_tiles.py`.
2. **Four mayors** (`docs/PERSONAS.md`): **Engineer** (World Bank *Lifelines*, NIBS, Sendai, Chile NCh433), **Gardener** (IUCN Nature-based Solutions, CONAF, Valparaíso 2014 plan), **Neighbour** (UN Sendai, UNDRR MCR2030), **Planner** (Chile PNDU 2014, UN New Urban Agenda). Same model for all four; each sees only its own brief and lessons.
3. **The LLM decides strategy; a solver decides placement.** Each mayor returns a strategy (hazard priorities, caps, protect-in-place, measures, ideas with reasons). `engine/cpsat.py` (OR-Tools CP-SAT, fixed seed) places whole tiles under the caps. `engine/locks.py` rejects any plan that breaks a lock. **The LLM never writes a number.**
4. **Scoring** (`scoring/score.py`): after(h) = today(h) − vacated tiles(h) + new homes × zone share(h), for residents and building footprint. New homes and assets go only on tiles outside every zone, liquefaction included.
5. **Delphi rounds, 5 phases.** Isolated proposals → scored → the §7 winner is adopted → a bulletin (generated by code) goes to all four → keep / borrow / drop / new. Every LLM reply is recorded and replayed byte for byte (`mayors/replies/`).
6. **What "better" means** (`docs/PLAN.md` §7, used for the council's phases 1 to 4; the final plan then uses the adoption rubric above): a floor first (nobody left in two or more movable hazards), then the largest cut under caps on people moved and distance, ties to the worst-off neighbourhood, and the ranking shown under utilitarian, Rawlsian and sufficiency lenses. Deaths are not estimated.
7. **Minimum utopia**: shelters and escape routes on safe ground (`read_sites` receipts in `mayors/asset_receipts.json`), tram stops where people live after the move, rooftop solar + wind sized against the hot-year demand with storage for the evening peak (`data/derived/power_inputs.json`), and green land and biomass tracked against today.

## Re-run everything

```bash
# tests (engine, scoring, mayors, A9 pipeline checks)
uv run --with ortools --with pytest --with rasterio --with shapely --with numpy --with scipy --with pillow python -m pytest -q

# one phase for one mayor from a recorded strategy
uv run --with ortools python -m engine.run_phase --tiles data/derived/tiles.json \
    --strategy runs/final/p1_engineer_strategy.json --out /tmp/out

# score the adopted plan against today (check_city receipt)
python3 scoring/score.py data/derived/tiles.json runs/final/adopted_plan.json data/raw/replies/533b3725f338e2f4.json

# rebuild the whole-city shapes and the README results
uv run --with shapely --with numpy python -m scoring.export_plan
uv run --with shapely --with numpy python scripts/readme_results.py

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
| `runs/final*` | the frozen council runs (plans, scoreboards, events, bulletins, playbook), plus `adopted_*.json`, `adoption.json` and `plan_city.geojson` |
| `twin/` | the CesiumJS 3D twin |
| `bonus/` | the bonus U-Net model, its finds and metrics |
| `splat/` | drone Gaussian-splat training (Modal) and publishing |
| `demo/` | demo script and film capture script (film not yet recorded) |
| `docs/` | PLAN, PERSONAS, LEARNING-LOOP, UTOPIA, DATA-LIMITS, TWIN-DATA |

## Tool-call log

Every PangeAI call is logged with tool, full arguments, call_id and data version in `data/ledger/*.jsonl`; each reply is saved byte for byte in `data/raw/replies/<call_id>.json`. Every number in this README, the twin and the film cites a call_id or a committed script step on one (`data/check_receipts.py` checks it). The exceptions are labelled "assumption".

## Hand-in

| Item | Where |
|---|---|
| Code | this repo: `engine/`, `scoring/`, `mayors/`, `data/`, `twin/` |
| Data | `data/derived/` (tiles, flood zones, buildings, power inputs), raw replies in `data/raw/replies/` |
| City boundary | `data/boundary/valparaiso_mainland.geojson` (source polygon; the headline numbers use its simplified copy, 1.6 km² symmetric difference, see the file's note); PangeAI refs `b608a41a0eabef52` (save_shapes call `2440026fe10d2f34`, in `data/ledger/calls_valparaiso_utopia.jsonl`) and `ba7f5325a0e5a217` (call `33d1a4d60c565feb`, in `data/ledger/calls.jsonl`) |
| Tool-call log | `data/ledger/*.jsonl` and `data/raw/replies/` |
| Twin | `cd twin && npm install && npm run dev` (runs without a key on keyless imagery, with no terrain; an ArcGIS key adds terrain and Esri imagery; a Cesium ion token adds Photoreal) |
| Film (1 min) | to be added (local only for now; includes a short Blender-rendered wildfire clip, an illustrative render) |
| Plan shapes | `runs/final/plan_city.geojson` (whole city: `residents`, `built_m2` = footprint, `floors`); final upload pending: the reworked plan (113 shapes) is uploaded once it lands on main. History: an earlier plan was saved as ref `aac3a1aaf6c6dc96` (104 features, 32.0 km²; calls `98b5a2aff4904f45` → `3ec0567bf05050bf` → `7d3507ddaabd872a`; PangeAI repaired 4 self-crossing pieces, listed in that call's caveats) |
| Team | MomenTUM: Shehryar Hassan and Ali (Muhammadali) per `docs/PLAN.md` and git history. TODO Ali: confirm full names and the organisation name. |

## Honest limits

See **[docs/DATA-LIMITS.md](docs/DATA-LIMITS.md)**: what the data can and can't prove, and every design assumption.

## Credits

The idea of comparing AI mayors that differ only in how they learn comes from [four-mayors](https://github.com/Bereket-Belachew/four-mayors) by Bereket Belachew (no licence: ideas only, no code copied). Data: PangeAI toolkit (JRC GHSL, Copernicus, IPCC AR6, GEM, NASA, ESA WorldCover, Global Solar and Wind Atlases, Overture Maps, OpenStreetMap contributors). 3D: CesiumJS (Apache-2.0).
