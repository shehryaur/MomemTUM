<p align="center">
  <img src="docs/readme/hero.jpg" alt="Valparaíso: Four Mayors vs the Earth. Earth's turn, wildfire worst case, in the 3D twin" width="100%">
</p>

<h1 align="center">Valparaíso: Four Mayors vs the Earth</h1>

<p align="center">
  <b>Four AI mayors redesign a real city of 264,210 people to survive every worst-case hazard. Then the Earth hits back.</b><br>
  <i>Build Hard or Die Trying: Utopia vs the Earth</i> · PangeAI × TUM.ai MomenTUM, San Francisco · Team <b>Pangetir</b>
</p>

<p align="center">
  <a href="https://momentum-valparaiso-twin.vercel.app"><img alt="Live 3D twin" src="https://img.shields.io/badge/Live_3D_twin-open-5fd3a0?style=for-the-badge"></a>
  <a href="demo/slides/Pangetir-slides.pdf"><img alt="Slides" src="https://img.shields.io/badge/Slides-PDF-e8c36a?style=for-the-badge"></a>
  <a href="demo/film/pangetir_film_v3.mp4"><img alt="Film" src="https://img.shields.io/badge/Film-57_s-e86a5f?style=for-the-badge"></a>
  <img alt="PangeAI plan ref" src="https://img.shields.io/badge/PangeAI_plan-bd55b2ca53a2f0f0-1f3530?style=for-the-badge">
</p>

<p align="center">
  <a href="#at-a-glance">At a glance</a> ·
  <a href="#see-it">See it</a> ·
  <a href="#run-it-locally-best-for-the-gaussian-splats">Run it locally</a> ·
  <a href="#the-four-mayors">The four mayors</a> ·
  <a href="#creative-solutions-and-why">Creative solutions</a> ·
  <a href="#how-the-city-adapts">How the city adapts</a> ·
  <a href="#results">Results</a> ·
  <a href="#hand-in">Hand-in</a>
</p>

> [!TIP]
> **Gaussian splats run best locally.** The drone splats (the *Drone 3D* view) are heavy to stream and render. For the smoothest flythrough, clone the repo and run the twin on your own machine instead of the Vercel link:
> ```bash
> cd twin && npm install && npm run dev   # then open the local address it prints
> ```
> Splats in the 3D city need a Cesium ion token in `twin/.env.local` (`VITE_CESIUM_ION_TOKEN=...`); an ArcGIS key (`VITE_ARCGIS_KEY`) adds terrain and Esri imagery. Without keys the twin still runs on keyless imagery. Details: [Run it locally](#run-it-locally-best-for-the-gaussian-splats).

## At a glance

| | Today | Our plan |
|---|---:|---:|
| People in the **wildfire** zone | 193,447 | **9,091** (−95%) |
| People in the **landslide** zone | 140,661 | **25,295** (−82%) |
| People in the **coastal flood** zone | 316 | **162** (−49%) |
| People in the **river flood** zone | 102 | **48** (−53%) |
| People moved / people housed | | **192,089** moved · **all 264,210** housed |
| Clean power | | **229.6 MW** (166.0 MW rooftop solar + 63.7 MW wind), storage 106.9 MW / 427.7 MWh |
| Residents within 500 m of a shelter · 600 m of a tram stop | | **89.0%** · **100%** |

The **hybrid council** wins **6 of 8** cells of the judges' Hazard-proof rubric (4 hazards × people and buildings); next best, the Planner, wins 2. Every number comes from a PangeAI call (`data/ledger/`, `data/raw/replies/`) or a committed script step on one; anything else is labelled *assumption*. Full tables: [Results](#results).

## See it

<table>
  <tr>
    <td width="50%"><img src="docs/readme/1-hillside-homes-splat.jpg" alt="Drone Gaussian splat of hillside homes"><br><b>Drone splats.</b> Real drone footage of Valparaíso's cerros turned into Gaussian splats (splatfacto-big, 30,000 iterations on rented A100s; 6 splats).</td>
    <td width="50%"><img src="docs/readme/2-wildfire-solutions.jpg" alt="Wildfire solutions panel in the twin"><br><b>How we fight it.</b> Pick a hazard and see each measure, the mayor who owns it and whether it is in the plan.</td>
  </tr>
  <tr>
    <td><img src="docs/readme/3-simulation.jpg" alt="Step simulation in the twin"><br><b>18 terms, 2026 → 2098.</b> Replay four sandbox worlds and the hybrid, one four-year mayoral term per step.</td>
    <td><img src="docs/readme/4-earths-turn.jpg" alt="Earth's turn: wildfire worst case"><br><b>Earth's turn.</b> One button unleashes every worst case on the adopted city.</td>
  </tr>
  <tr>
    <td><img src="docs/readme/5-drone-splat.jpg" alt="Drone splat standing in the 3D city"><br><b>Splats in the city.</b> The six splats stand at their drone spots inside the 3D twin (placement set by hand: assumption).</td>
    <td><img src="docs/readme/6-unet-finds.jpg" alt="U-Net finds on satellite imagery"><br><b>Our own model (bonus).</b> A U-Net trained on Modal GPUs finds buildings and parks in harm's way; picks are re-checked with PangeAI.</td>
  </tr>
</table>

## Run it locally (best for the Gaussian splats)

```bash
git clone https://github.com/shehryaur/MomemTUM && cd MomemTUM/twin
npm install
npm run dev            # open the local address it prints
```

- **Why local:** Gaussian splats are drawn splat by splat on your GPU every frame. Running the dev server on your own machine (Chrome, a laptop with a decent GPU) gives the smoothest *Drone 3D* view; the hosted link works but can stutter there.
- **Keys (optional), in `twin/.env.local`:** `VITE_CESIUM_ION_TOKEN` shows the splats inside the 3D city; `VITE_ARCGIS_KEY` adds terrain and Esri imagery. With no keys the twin runs on keyless imagery and the splat gallery keeps its own viewer.
- **Static build:** `npm run build` writes `twin/dist`. Rebuild the layers from the data with `python3 twin/scripts/build_layers.py`.

## The four mayors

<p align="center"><img src="docs/readme/slide-mayors.jpg" alt="Four AI mayors built from 19 policy documents" width="100%"></p>

Each mayor is the same model with a different brief, built from **19 real policy and planning documents** (World Bank, UN, IUCN, Chile) into **37 decision rules**, each tied to a clause in its source (`docs/PERSONAS.md`).

| Mayor | Rules | Grounded in | Instinct |
|---|---:|---|---|
| **Engineer** | 9 | World Bank *Lifelines*, NIBS *Mitigation Saves*, UN Sendai, Chile DS 61 + NCh433 | codes, retrofit, lifelines |
| **Gardener** | 10 | IUCN NbS Global Standard, CONAF wildfire manual, Valparaíso 2014 fire plan, IPCC AR6 | nature-based defences |
| **Neighbour** | 9 | UN Sendai, UNDRR MCR2030, IFRC community resilience | warnings, drills, shelters, consent |
| **Planner** | 9 | Chile PNDU 2014, UN New Urban Agenda, OECD Urban Principles, Leipzig Charter | where the city grows |

**Learning by reward, term by term:** mayor proposes → a solver builds it → PangeAI scores it (the reward) → each mayor reflects: keep · borrow · drop → next term, ×18. It is a reinforcement-style loop in the prompt (OPRO + Reflexion + Delphi rounds; `docs/LEARNING-LOOP.md`). All **144** mayor replies are recorded and replay byte for byte (`mayors/replies/`).

## Creative solutions, and why

<p align="center"><img src="docs/readme/slide-solutions.jpg" alt="36 measures across 6 hazards" width="100%"></p>

**36 measures across 6 hazards: 20 in the adopted plan, 16 new ideas** (`twin/src/hazardFixes.js`). The rule of thumb: **nature first where people can leave, engineering where people stay.** A few favourites:

- **Native fire belts** (Gardener, in plan): fire-resistant native plants replace pine and eucalyptus at the urban edge, so fire has less to burn.
- **Rewild what we vacate** (Planner, in plan): the 189 vacated hillside tiles go back to native forest, not new building.
- **Living shoreline** (Gardener, in plan): 5 dune, wetland and promenade measures in front of homes that stay.
- **Seismic retrofit** (Engineer, in plan): moving people can't lower a quake, so homes are strengthened to Chilean code.
- **Vertical evacuation towers** (Neighbour, idea): raised decks on the flat port strip, where there is no hill to run to.
- **Wind-catcher towers** (Engineer, idea): roof scoops push breezes through homes, cooling without electricity.

## How the city adapts

<p align="center"><img src="docs/readme/slide-adapts.jpg" alt="The city tests its own rules" width="100%"></p>

The run writes a **resilience playbook** of *if this, then that* rules and tests each one: 60 sandbox steps over 3 seeds, with and without the rule, scored by exposure cut per person moved (`runs/final/playbook.json`). Rules that pay are kept (**weight landslide above wildfire** where both threaten: 1.55–1.69 vs 1.33–1.37); rules that don't are dropped (**halve the distance cap**: 1.22–1.24 vs 1.45–1.46); untested ones say so (**rewild vacated tiles**: on by design, an assumption).

## The method in one paragraph

> [!TIP]
> **Best way to see it: run the twin on your own machine.** The Gaussian-splat drone views (**Drone 3D**) stream heavy 3D data. They load faster and play smoother locally than on the public Vercel link.
>
> ```bash
> cd twin && npm install && npm run dev
> ```
>
> Then open the address Vite prints. No key needed. The live link still works for a quick look.

<p align="center"><img src="docs/img/hero-earths-turn.jpg" alt="Earth's turn: the worst-case wildfire sweeps the twin" width="100%"></p>
<p align="center"><sub><b>Earth's turn.</b> One button plays every worst case on the city: here, the wildfire. Effects are drawn on PangeAI's hazard zones.</sub></p>

### What you'll see

| | | |
|:-:|:-:|:-:|
| <img src="docs/img/3-simulation.jpg" alt="Simulation view"> | <img src="docs/img/2-wildfire-solutions.jpg" alt="Utopia view, wildfire"> | <img src="docs/img/4-earths-turn.jpg" alt="Earth's turn"> |
| **Simulation.** Four mayors, four sandboxes and the hybrid, replayed term by term to 2098. | **Utopia.** Pick a hazard: today vs the plan, and "How we fight it" with each measure and its mayor. | **Earth's turn.** Every worst case at once, on the adopted plan. |
| <img src="docs/img/1-hillside-homes-splat.jpg" alt="Gaussian splat of hillside homes"> | <img src="docs/img/5-drone-splat.jpg" alt="Drone splat inside the twin"> | <img src="docs/img/6-unet-finds.jpg" alt="Satellite model finds"> |
| **Drone 3D.** Real drone footage turned into Gaussian splats of the cerros. | **Splats in the city.** Six splats stand in the 3D twin where they were filmed. | **Our own model.** A U-Net finds what already stands in the hazard zones, from space. |

Four AI mayors, each grounded in a large, well-known governance framework, redesign **Valparaíso, Chile** to survive every worst-case hazard in PangeAI's data. Every plan is scored on **real PangeAI numbers**: people and buildings left in harm's way. Each mayor plays alone in its **own sandbox** on a copy of the city, step by step; a fifth world, the **hybrid (§7 council)**, adopts one proposal per step by the §7 rule. **One step is one four-year Chilean mayoral term** (2026–2098, 18 steps; the evidence for the step is in `docs/SIM-STEPS.md`). At the final step the judges' Hazard-proof rubric picks the **Utopia** among the four sandboxes and the hybrid; that plan feeds the export, the results below and the twin. A deterministic solver places every move. The result is shown in a **3D twin** where you can press **"Earth's turn"**.

**The Utopia** is chosen at the final step by the judges' own rubric (`scoring/adopt.py`): a plan must have fewer people and fewer buildings in harm's way than today in each of landslide, wildfire, river flood and coastal flood (heat and earthquake shaking cover the whole city and are not gated); then the plan that wins the most cells (4 hazards x people, buildings) is adopted, and ties go to the least biomass lost. The adoption table below shows how many of the 8 cells each candidate won. The older five-phase shared-city council run (`runs/final/p1`–`p5`) is kept as **history: the earlier shared-city council run**; it is no longer the plan.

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
Adopted plan: the **hybrid** world's step-18 plan from the step simulation (`runs/final/adopted_plan.json`, from `runs/sim` step 18). Regenerate with `uv run --with shapely --with numpy python scripts/readme_results.py`.

**People in the worst-case zone** (people)

| Hazard | Today | Plan, repo count | Change | Today, area share | Plan, area share | Change |
|---|---|---|---|---|---|---|
| Landslide | 140,661 | 25,295 | -82% | 142,118 | 26,493 | -81% |
| Wildfire | 193,447 | 9,091 | -95% | 191,875 | 9,567 | -95% |
| River flood | 102 | 48 | -53% | 369 | 153 | -58% |
| Coastal flood | 316 | 162 | -49% | 305 | 158 | -48% |

**Building footprint in the worst-case zone** (m2)

| Hazard | Today | Plan, repo count | Change | Today, area share | Plan, area share | Change |
|---|---|---|---|---|---|---|
| Landslide | 5,643,432 | 853,713 | -85% | 5,746,910 | 870,308 | -85% |
| Wildfire | 9,976,801 | 264,154 | -97% | 9,779,148 | 274,086 | -97% |
| River flood | 10,094 | 3,787 | -62% | 24,926 | 9,107 | -63% |
| Coastal flood | 33,527 | 15,574 | -54% | 33,508 | 15,553 | -54% |

Earthquake (scored through liquefaction): 0 people in liquefaction zones today, 0 in the plan (nothing to cut, kept at 0). Heat is city-wide, so moving people does not change it.

*Repo count* adds the `read_sites` zone totals of each tile (`scoring/score.py`). *Area-share count* is the organisers' described method (our implementation): each saved shape's residents (or footprint) times the share of the shape inside the zone (floods from `flood.geojson`). For landslide and wildfire there are no zone polygons in the repo, so each tile's zone share is spread evenly over its shapes: that is **our assumption**, not the organisers' exact method. They differ because the shapes are cut from tiles and clipped to the boundary, so area shares are not exactly the zone populations: the area-share columns compare like with like (today's shapes against the plan's), not against the repo count.

**Adoption** (`scoring/adopt.py`, `runs/final/adoption.json`): brief Hazard-proof rubric: gate fewer people and buildings than today in each of landslide, wildfire, river flood and coastal flood; then most hazard x (people, buildings) cells won; then least biomass lost.

| Candidate (step-18 world) | Passes gate | Cells won of 8 | Biomass lost (t) |
|---|---|---|---|
| hybrid (adopted) | yes | 6 | 7,708 |
| planner | yes | 2 | 7,179 |
| gardener | yes | 1 | 7,589 |
| engineer | yes | 0 | 7,219 |
| neighbour | yes | 0 | 6,147 |

People still in two or more movable-hazard zones (floor): 47,387.

**People moved: 192,089**, all rehoused inside the city on safe land (67 destination tiles, 189 tiles vacated). Why whole tiles: a tile is vacated entirely or not at all. In the vacated tiles, between 829 and 2,454 of the 192,089 people (0.4% to 1.3%) lived outside all four zones; the range exists because tiles report zone totals, not per person, and zones can overlap.

**Sustainable and power**

- Biomass: 860,091 t today, 852,383 t in the plan: **7,708 t lost** (0.9%), the highest loss of the 5 candidates (engineer 7,219 t, gardener 7,589 t, neighbour 6,147 t, planner 7,179 t). No growth is claimed.
- Green land: 26,967 ha today, 30,158 ha after: 226 ha lost under homes, 3,416 ha gained by counting rewilded vacated hillsides as green (**assumption**).
- Clean power sized for the hottest year: demand 130.4 MW average, 170.6 MW peak; design capacity 229.6 MW (166.0 MW rooftop solar, 63.7 MW wind, 106.9 MW / 427.7 MWh storage).
- **Local clean share: 40.1%** of demand. Reaching 100% depends on buying 715,634 MWh/yr of Chile's curtailed solar and wind (12.7% of 5,642 GWh curtailed in 2024, Ember) (**assumption**), on a wind capacity factor of 0.36 (IRENA 2023, **assumption**) and rooftop ratios from `data/derived/power_inputs.json` (**assumptions**).
- Shelters within 500 m of 89.0% of residents; tram stops within 600 m of 100%. The plan lists 320 assets, 39 of them tram stops (added last, so not in the asset receipts).
- Whole-city export: 113 shapes, 264,210 residents (`runs/final/plan_city.geojson`); 228 empty pieces (no people, no buildings) left out (0.0 people and 2 m2 of buildings in total; their few people are added to the new-home shapes by the rounding, never to a zone).

**Council history** (the earlier shared-city council run, kept as history; it is not the adopted plan):

| Phase | Council winner | Moved (cumulative) | Landslide | Wildfire |
|---|---|---|---|---|
| 1 | gardener | 43,969 | 96,687 | 149,474 |
| 2 | planner | 87,938 | 58,306 | 106,937 |
| 3 | engineer | 131,907 | 34,106 | 63,725 |
| 4 | gardener | 175,876 | 15,446 | 39,411 |
| 5 | engineer | 219,845 | 13,697 | 3,697 |
<!-- results:end -->

### Sustainable and assumptions

The biomass, green-land and power numbers are generated above. Three things are design assumptions, not PangeAI measurements: the green gain from rewilding vacated hillsides (no biomass growth is claimed), the 100% clean share (it needs bought curtailed national power, a wind capacity factor of 0.36 and the rooftop ratios), and "within reach of a measure". No vegetation is cleared for fire: `defensible_space` means ember-resistant hardening of homes kept in place, and firebreaks are not counted as green (`engine/metrics.py`).

### Coastal defence: an argued case (not in the re-run)

The organisers keep flood zones fixed in the re-run; a defence can be argued separately with data. Ours, for the 5 `living_shoreline` measures (dunes, wetland, raised promenade):

- **Worst-case water level: 2.084 m** = 1.338 m storm tide (1-in-1000) + 0.746 m sea-level rise to 2100 (check_city `533b3725f338e2f4`, `coastal` block). Every coastal polygon in `data/derived/flood.geojson` has `surface_m` 2.084 (datum EGM2008).
- **So a barrier or living shoreline must keep a crest above 2.084 m (EGM2008)** to hold that water out. The toolkit gives no wave run-up or freeboard, so this is the minimum, not a design height, and we don't claim the measure reaches it.
- **Scored numbers don't change:** the coastal row above is what the re-run counts. How many of those residents are within reach of a living shoreline is `within_reach.flood_coast` in `runs/final/adopted_scoreboard.json` (a design assumption). The toolkit notes that defences are not modelled.

## Creative solutions, and why

Every hazard gets measures from the mayor whose sources back them: nature first where people can leave, engineering where people stay. Each one says whether it is in the adopted plan or a new idea, and where it comes from (`twin/src/hazardFixes.js`, shown in the twin under "How we fight it").

<p align="center"><img src="docs/img/slide-creative-solutions.jpg" alt="Creative solutions across six hazards" width="90%"></p>

## How the city adapts

Each term the mayors re-plan and hear what worked. The playbook (`runs/final/playbook.json`) then tests its own "if this, then that" rules against the scoreboards, with and without each rule, and keeps only the ones that pay. Untested rules are marked as assumptions.

<p align="center"><img src="docs/img/slide-city-adapts.jpg" alt="How the city adapts: rules tested with and without" width="90%"></p>

## Drone 3D: Gaussian splats

We turned drone footage of Valparaíso's hillsides into Gaussian splats, trained on rented GPUs, and stream them into the twin through Cesium ion (`twin/src/map/splats3d.js`). Their placement in the city was set by hand (an assumption). Press **Drone 3D** in the twin; they run best locally (see the tip above).

<p align="center"><img src="docs/img/1-hillside-homes-splat.jpg" alt="Gaussian splat of hillside homes" width="49%"> <img src="docs/img/5-drone-splat.jpg" alt="Drone splat in the twin" width="49%"></p>

## Bonus: our own satellite model

A small U-Net reads one Sentinel-2 image and finds built-up blocks and parks that already stand in the hazard zones. Ten picks are re-checked by PangeAI `read_sites` on their own polygons. Method, scores and every pick: [`bonus/README.md`](bonus/README.md).

<p align="center"><img src="bonus/chips/01_building_landslide.png" alt="building in landslide zone" width="19%"> <img src="bonus/chips/02_building_wildfire.png" alt="building in wildfire zone" width="19%"> <img src="bonus/chips/04_park_wildfire.png" alt="park in wildfire zone" width="19%"> <img src="bonus/chips/05_park_landslide.png" alt="park in landslide zone" width="19%"> <img src="bonus/chips/07_building_wildfire.png" alt="building in wildfire zone" width="19%"></p>

## How it works

1. **Tiles with receipts.** The city is cut into source tiles (about 1 km) and 179 safe destination tiles (about 500 m). Each tile has its own `read_sites` receipt. Tile sums match check_city to within one resident. Recipe: `data/build_tiles.py`.
2. **Four mayors** (`docs/PERSONAS.md`): **Engineer** (World Bank *Lifelines*, NIBS, Sendai, Chile NCh433), **Gardener** (IUCN Nature-based Solutions, CONAF, Valparaíso 2014 plan), **Neighbour** (UN Sendai, UNDRR MCR2030), **Planner** (Chile PNDU 2014, UN New Urban Agenda). Same model for all four; each sees only its own brief and lessons.
3. **The LLM decides strategy; a solver decides placement.** Each mayor returns a strategy (hazard priorities, caps, protect-in-place, measures, ideas with reasons). `engine/cpsat.py` (OR-Tools CP-SAT, fixed seed) places whole tiles under the computed limits: the density cap is today's densest tile (counting the residents already there), plus a coverage cap and the free land per term (a labelled assumption). A mayor's own cap is clamped to the computed one in code, and the clamp is logged with its reason. `engine/locks.py` rejects any plan that breaks a lock. **Mayors only choose their own strategy settings (weights, caps, priorities); every measured number comes from code on PangeAI receipts.**
4. **Scoring** (`scoring/score.py`): after(h) = today(h) − vacated tiles(h) + new homes × zone share(h), for residents and building footprint. New homes and assets go only on tiles outside every zone, liquefaction included.
5. **Steps, sandboxes and the hybrid (§7 council).** One step is one four-year mayoral term (`docs/SIM-STEPS.md`). In each sandbox the mayor proposes on its own state; in the hybrid the four propose on the hybrid's state and the §7 rule adopts one; a bulletin generated by code goes to all four, who answer keep / borrow / drop / new. Every LLM reply is recorded and replayed byte for byte (`mayors/replies/`).
6. **What "better" means** (`docs/PLAN.md` §7): the hybrid (§7 council) uses §7, floor first and then the largest cut; each sandbox follows its persona. There is **no cap on how many people move**: the brief says "Unlimited money, zero committees". Pace and liveability come from computed limits: the density cap (today's densest tile, counting existing residents), the coverage cap, and free land per term (a labelled assumption). Ties go to the worst-off neighbourhood, and the ranking is shown under utilitarian, Rawlsian and sufficiency lenses. The Utopia is then picked by the judges' rubric above. The number of people left in two or more movable hazards (`floor_left`) is reported in the results. Deaths are not estimated.
7. **Minimum utopia**: shelters and escape routes on safe ground (`read_sites` receipts in `mayors/asset_receipts.json`), tram stops where people live after the move, rooftop solar + wind sized against the hot-year demand with storage for the evening peak (`data/derived/power_inputs.json`), and green land and biomass tracked against today.

<p align="center"><img src="docs/img/slide-mayors.jpg" alt="Four AI mayors, built from real policy documents" width="90%"></p>

## Re-run everything

```bash
# tests (engine, scoring, mayors, A9 pipeline checks)
uv run --with ortools --with pytest --with rasterio --with shapely --with numpy --with scipy --with pillow python -m pytest -q

# replay the recorded step run (four sandboxes + hybrid; no key needed)
uv run --with ortools python -m mayors.sim --run sim --seed 0 --replay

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
| `runs/final*` | history: the earlier shared-city council run (plans, scoreboards, events, bulletins, playbook), plus `adopted_*.json`, `adoption.json` and `plan_city.geojson` |
| `twin/` | the CesiumJS 3D twin |
| `demo/` | the film (`demo/film/`), the slides (`demo/slides/`), demo script and film capture script |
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
| Twin | `cd twin && npm install && npm run dev` (runs without a key on keyless imagery, with no terrain; an ArcGIS key adds terrain and Esri imagery); public link: **https://momentum-valparaiso-twin.vercel.app** |
| Film (1 min) | `demo/film/pangetir_film_v3.mp4` (57 s; zipped copy `demo/film/pangetir_film_v3.mp4.zip`): real twin footage, captions use the adopted hybrid numbers above; music "Titans" (CC BY 4.0, credited in the film) |
| Plan shapes | `runs/final/plan_city.geojson` (whole city: `residents`, `built_m2` = footprint, `floors`); floor space = footprint × floors; PangeAI save_shapes ref **`bd55b2ca53a2f0f0`** (113 shapes from commit 9dc7a13; calls in `data/ledger/calls_valparaiso_utopia.jsonl`; the earlier ref `aac3a1aaf6c6dc96` is the superseded old plan, kept as history) |
| Team | **Pangetir** (Shehryar and Ali) |

## Honest limits

See **[docs/DATA-LIMITS.md](docs/DATA-LIMITS.md)**: what the data can and can't prove, and every design assumption.

## Credits

The idea of comparing AI mayors that differ only in how they learn comes from [four-mayors](https://github.com/Bereket-Belachew/four-mayors) by Bereket Belachew (no licence: ideas only, no code copied). Data: PangeAI toolkit (JRC GHSL, Copernicus, IPCC AR6, GEM, NASA, ESA WorldCover, Global Solar and Wind Atlases, Overture Maps, OpenStreetMap contributors). 3D: CesiumJS (Apache-2.0).

Film music: "Strength of the Titans" by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/); source: Wikimedia Commons. See [demo/music/CREDITS.md](demo/music/CREDITS.md).
