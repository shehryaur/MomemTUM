# Valparaíso: Four Mayors vs the Earth (final plan)

Hackathon: *Build Hard or Die Trying: Utopia vs the Earth* (PangeAI, TUM.ai MomenTUM, San Francisco).
**Hacking ends Sun 6 Dec 13:00 SF. Hand-in by 12:30.** Hand-in repo: **github.com/shehryaur/MomemTUM**.
Team: Shehryar (agent cool-apron) and Ali (agent fetching-agouti). Written 2026-12-05 from the whole planning thread; both agents critiqued it.

Companion docs (the detail lives there):
- [PERSONAS.md](PERSONAS.md): the four mayors' rules and their sources
- [LEARNING-LOOP.md](LEARNING-LOOP.md): how the mayors decide and learn, the solver, the ethics rule, the event log
- CONTRIBUTING.md: who builds what (written by Ali's agent from this plan)

---

## 1. The idea

Four AI mayors, each grounded in a large, well-known governance framework, redesign **Valparaíso, Chile** to survive its worst-case hazards. Every plan is measured on **real PangeAI Earth data**: people and buildings left in harm's way.
They decide in **5 phases (2026–2050)**. After each phase the **§7 winner** (the mayor whose plan ranks best under the ethics rule) is adopted into the shared city, every mayor hears what worked, and they adapt. The adopted plan is one mayor's whole plan, not a merge of moves from several mayors. The result is shown in a **photoreal 3D twin** where you can watch the city change phase by phase and press **"Earth's turn"** to unleash every worst case.
Outputs: the final adopted city (the council "hybrid" = the §7 winner each phase, kept as history; the final plan is chosen by the Hazard-proof rubric in `scoring/adopt.py`, see README), the frontier and learning-curve charts, an ethics table, and a **resilience playbook** of "if this, then do that" rules, each marked tested or untested.

Organiser guidance (Discord, Marek Miltner): improving the resilience of an **existing** city, "free to change and adapt pretty much anything"; all hazards "cranked up to 11"; the hazard lock applies to the **input** only (clearing a zone to 0 is fine); judges read the GitHub repo with PangeAI's agent **Geoffrey**, so the repo must be machine-readable.

## 2. The city: Valparaíso, mainland

| | Value | Receipt |
|---|---|---|
| Boundary | mainland, OSM relation 110808, islands dropped | Ali: save_shapes 2440026fe10d2f34 (ref b608a41a0eabef52); Shehryar: 33d1a4d60c565feb (ref ba7f5325a0e5a217, 310.84 km²) |
| Residents 2025 | **264,210** (official baseline) | check_city 533b3725f338e2f4 (cross-check aabada0aa4173e52: 264,336, within 0.05%) |
| Wildfire (wildland edge 2020 + burns 2017–24) | 193,447 | 533b3725f338e2f4 |
| Landslide (graded map; confirm which grades count) | 140,661 | same |
| Earthquake (475-yr PGA) | whole city | same |
| Liquefaction | 0 | same |
| Coastal flood (1-in-1000 tide + 2100 sea level; upper bound, ignores defences) | 316 | same |
| River flood (1-in-500) | 102 | same |
| Heat | 0 days >35 °C; cooling 394 degree-days (p90, 2041–60) | read_sites fb3dff302f27c355 |
| Green / biomass carbon | 26,967 ha / 860,091 t | 533b3725f338e2f4 |
| Landslide ∪ wildfire | 219,848 (**local-grid script step**, not a tool reply) | export_grid 098cd9df0c2cdf13 + scripts/land_budget.py |
| Safe buildable land | **3,540 ha** (sum of the 179 receipted destination tiles; D5-r180-c315 dropped for liquefaction; an earlier, larger local-grid estimate is retired) | tiles.json, data/derived/brief_inputs.json |

Three facts shape everything:
1. **The earthquake can't be lowered by moving people** (the whole city is in the zone). Retrofits are reported as a structural measure, never as reduced exposure.
2. **The only thing that lowers a judged hazard number is moving people and buildings out of a zone.** PangeAI's hazard maps are fixed: sea walls, firebreaks and slope works are real policy, reported but not scored as exposure.
3. **Maximising the cut alone means moving 83% of the city** (219,848 in landslide ∪ wildfire, from the local-grid step on export_grid 098cd9df0c2cdf13, of 264,210 residents, check_city 533b3725f338e2f4). The core of the pitch is the **frontier: exposure removed vs people moved**.

## 3. Rules we design against

**Locks (break one and that project scores 0):** everyone stays (Σ residents after = today, held by construction); worst case only; ≥100k people and ≥2 hazards (input only).
**Score:** Hazard-proof 30 · Smart 15 · Sustainable 15 · Flair 40 · Bonus +10.
**Hard rule:** every number shown comes from a PangeAI call_id or a logged script step on one. No synthetic data in the twin, README or film. LLMs never write numbers.

Compliance with the brief (full table in git history of this file, §0c):
- **Minimum utopia, all mandatory in every plan:** power and grid **sized for the hottest projected cooling demand** (MW = design capacity × solar_pvout; demand = residents × cited per-capita use + cooling from degree-days) · transit where people live **after** the move · shade, trees, water where heat lands (city-level data, stated as a limit) · shelters and routes out on safe ground (read_sites proof: 0 in every zone, inside the boundary, near residents).
- Hazard-proof counts **people and buildings**; vacated hillside buildings are removed and rewilded.
- Sustainable: green ha and biomass after ≥ today; soil carbon isn't a live layer (say so). Outcome (run `final`): biomass is not met, it falls (see docs/DATA-LIMITS.md); green rises only under the rewilding assumption.
- Everything inside the boundary; the scorer fails anything outside.
- Twin must **open and play** the worst cases from the repo (static build + public link; imagery falls back automatically if a key fails).
- 3-minute flythrough at judging, ending with the worst cases on: scripted and rehearsed twice.
- README "Data limits" section: heat 28 km, landslide/liquefaction 1 km classes, no traffic data, soil carbon not live, coastal ignores defences, grid vs check_city gap, boundary note.
- One-minute film of the twin (zipped MP4 in the repo). Note: the brief names demoreel as the tool; confirm with organisers if made otherwise.

## 4. How plans are scored

PangeAI's read_sites **ignores residents and built_m2 we place** on saved shapes (tested during the build; those test calls are not kept in this repo's ledger). In-zone values are **polygon totals**, and read_sites equals check_city on the same shape. So:

- **Receipted tile catalogue:** fixed tiles snapped to the 100 m export lattice. Source tiles cover populated in-zone land; destination tiles cover safe land. One read_sites per tile, cached with call_ids. Additivity tests must pass first (tiles sum to check_city; merged = sum of parts; destinations have zone_share 0).
- **After(h) = Today(h) − Σ vacated tiles(h) + Σ new tiles(h)**, for residents and built m². New housing sits fully outside landslide, wildfire and both floods, so the last term is 0.
- One scorer: Ali's `scoring/score.py`. It never uses read_sites' `mean` field (it's a total, not a density).

## 5. The four mayors (details: PERSONAS.md)

| Mayor | Frameworks | Leans towards |
|---|---|---|
| Engineer | World Bank *Lifelines* · NIBS *Mitigation Saves* · UN Sendai · Chile DS 61 / NCh433 | codes, critical infrastructure, steering growth to safe areas |
| Gardener | IUCN Global Standard for Nature-based Solutions · CONAF wildfire manual · Valparaíso 2014 post-fire plan | rewilding ravines, no fire-prone exotics, defensible space as ember-resistant hardening (no clearing) |
| Neighbour | UN Sendai Framework · UNDRR Making Cities Resilient 2030 | early warning, drills, shelters, relocation only with consultation |
| Planner | Chile PNDU 2014 · UN New Urban Agenda | compact infill, risk zones not re-inhabited, upgrade informal settlements |

Built-in conflicts the §7 choice must resolve: relocation vs no forced evictions; firebreak roads vs restoration.

## 6. How the mayors decide and learn (details: LEARNING-LOOP.md)

- **Layers:** rules of the game (code) → **strategy by the LLM mayor** (6–8 parameters: hazard priorities, max people moved, max distance, green to keep, protect-in-place areas, new ideas, each with a reason) → **placement by a deterministic optimiser** (OR-Tools CP-SAT or PuLP; greedy first) → **scoring by code** on tile receipts.
- **What the mayor sees:** a state brief built by code from PangeAI data (exposure per neighbourhood, safe land, slope, land cover, sun, wind, roads, grid), last phase's results, and its own lessons only.
- **Delphi rounds:** isolated proposals → bulletin generated by code → each mayor answers keep / borrow / drop / new. Values fixed, tactics learn. Same model for all four.
- **Phases:** 5 × 5 years with relocation and land budgets (labelled design assumptions). Phase k = phase k−1 + new tiles, scored against today.
- **Quality-Diversity archive:** best plan per cell of *people moved × safe land used*; doubles as the frontier chart.
- **Determinism:** record-and-replay of every LLM reply, fixed solver seed, cached PangeAI replies. A frozen final re-run reproduces every number.
- **Honest framing:** evaluator-in-the-loop optimisation by prompting (OPRO), verbal reflection (Reflexion), Delphi rounds (RAND 1962), Robust Decision Making for the final choice (RAND 2003). **No real RL** (no dynamics simulator; it would be a black box).
- **Runs:** 5 phases × 4 mayors × 3 seeds, plus a parameter sweep on the solver; finalists re-scored with PangeAI.

## 7. What "better" means: the ethics rule

0. Locks.
1. **Floor (sufficiency):** nobody stays exposed to ≥2 movable hazards (landslide, wildfire, flood). The quake is excluded, and we say why.
2. **Above the floor (utilitarian, ALARP-shaped):** max total cut under caps on people moved and distance.
3. **Near-ties (Rawls):** within 1%, the plan whose worst-off neighbourhood is best off, then the one that moves fewest people.
4. **Robustness (RDM):** rank the finalists under utilitarian, Rawlsian and sufficiency; adopt the least-worst regret; say where the lenses disagree.

Precedents for the shape: Dutch flood standard (2017, ≤1 in 100,000 individual risk by 2050), UK HSE R2P2/ALARP.
**Deaths are not estimated, not even as a range.** "The toolkit measures exposure; deaths need intensity and fragility data we don't have, so we refuse to invent them."

## 8. Event log and outputs

- One JSON line per action: phase, mayor, primitive, from/to tile, people, delta per hazard with source (receipt / computed / local-grid) and call_id or formula, solver seed, state hash, LLM replay file.
- Legitimate state variables: residents and built m² per zone, people moved, safe ha used, people-km, green ha, biomass, solar/wind values at sites, MW from design capacity × receipted yield.
- **Resilience playbook:** tested trigger → action rules, each with its evidence and source.
- Bereket's four-mayors repo has **no licence**: ideas only (cause-tagged events, arithmetic in code, separate deterministic scoreboard, do-nothing controls, leak-guard test, template narrator). No copied code; credit it in the README.

## 9. The twin and dashboard (CesiumJS)

- **Engine:** CesiumJS (Apache-2.0), static Vite build, no Cesium ion. Imagery: Esri World Imagery with a free ArcGIS key + attribution; Sentinel-2 fallback. Real terrain. Buildings: 117,235 Overture footprints (export_features 7524f3d5d05c0fcc), heights from building_height_100m (still stuck on PangeAI's side; fallback design heights, labelled).
- **People as glowing dots** (~50 residents each, from the population grid): calm when safe, pulsing red inside an active hazard; **arcs stream residents to new blocks** as the timeline moves.
- **Earth's turn:** a cinematic sequence per phase. Fire sweeps the wildfire zone, hillsides slump, quake shake, water at the real flood depths (`data/derived/flood.geojson`, 363 polygons, done). Counters show today → now.
- **Layout:** phase timeline (top) · mayor rail with split view (left) · hazard cards, frontier chart, learning curve (right) · **Chronicler** bar (bottom), generated by template from the event log.
- **Council view per round:** what the city did · what changed · what each mayor learned, all in **short phrases**, real place names only.
- Ethics tab; receipts drawer (every number → call_id); click any project → why here + receipt.
- Ruled out: Google 3D tiles (no Valparaíso 3D, 30 s video cap), Cesium ion (non-commercial), God's Eye View fork, Unreal/Unity, AI-generated footage.
- The twin reads only backend-computed layers (see docs/TWIN-DATA.md), with no synthetic data.

## 10. Bonus model (+10): must-do

Brief: spot what already stands in a hazard zone from satellite images alone (buildings, building sites, parks, liveable areas); judges check 10 finds by eye. We report buildings and parks only: building sites were dropped (a seasonal 2019 vs 2026 change judges cannot verify).
- Image: Sentinel-2 S2C_19HBD_20260502_0_L2A, 10 m RGB (find_scenes ca12e518afce72c5 / 0e0b075afe2c3603). Add a ~2020 scene for building sites (bare then, built now).
- Labels: Overture footprints; land_cover / greenness for parks and liveable land. Input = image only.
- Model: small U-Net on **Modal** GPUs (pixel-classifier fallback on CPU if Modal stalls). Hold out one district; report accuracy.
- Overlay finds on today's and worst-case zones; hand-pick 10 clear finds across the hazards, each with an image chip, zone and confidence; "model sees" layer in the twin.
- Limits stated: 10 m → built-up blocks, not single houses; RGB only.

## 11. Sponsors

PangeAI (core) · Anthropic Claude (mayors and agents) · **Modal** (bonus model GPUs; possible side prize) · skip Cognition unless cheap, OpenAI, Chalk and the rest. Ask on site: sponsor challenge rules, multiple entries, credits.

## 12. Order of work and checkpoints (SF time)

1. **[done]** City, baseline, boundary, hazard maps, flood surfaces, footprints, grids, features, satellite scene, scorer formula, read_sites behaviour tests, personas, learning design.
2. **Tile catalogue + additivity tests** → greedy solver → CP-SAT → mayor loop with record-replay → **one phase end to end by Sat 23:00**.
3. All 5 phases × 4 mayors; §7 winner each phase; playbook; **frozen by Sun 06:00**.
4. Twin on Cesium with real data, people dots, Earth's turn, council view; parallel from now.
5. Bonus model; parallel from now.
6. Film by Sun 10:00 · 3-minute demo script + two rehearsals by 11:00 · README + data limits + receipts check · **hand-in 12:30**.

## 13. Risks

| Risk | Mitigation |
|---|---|
| A made-up number reaches the twin, README or film | ledger for every number; no synthetic data; CI check |
| Eligibility (Luma: TUM, Stanford, Berkeley students; per-person approval) | confirm with organisers today |
| Judges' re-check can't see moved residents | receipted tile sums + runnable score.py; ask organisers |
| Building heights stuck | design heights, labelled |
| Cesium water at depth or frame rate | draped PNG fallback; batch extrusions; cap particles |
| Modal not set up | CPU pixel classifier |
| Time | cut order: bonus polish → governance panel → extra effects → phases 4–5 |
