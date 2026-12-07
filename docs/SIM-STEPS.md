# Sim steps: what one step means, how long it is, and its budget

This note fixes the time step and the per-step limits of the step simulation
(`mayors/sim.py`). The hazard layers are fixed worst cases, so a step never changes a
hazard: it only changes who and what stands in it. The step is a **delivery period**, and
the only thing it can run out of is liveable land, not people.

## Choice

- **step_years = 4.** One step is one four-year municipal term: an agent sets one term's
  strategy, and the step delivers its moves and land within that term.
- **max_steps = 18**, so the horizon runs from 2026 to 2098 (2026 + 18 × 4). 2100 is the
  furthest hazard year (sea level), so the last whole term before it is the horizon.
- **people_per_step = none.** There is no cap on how many people move in a step (below).
- **land_ha_per_step = 194.36 ha** (kind `assumption`: 3,498.56 free ha ÷ 18 steps), so the
  full horizon can open the receipted safe-land stock at most once.
- **density ≤ 169.5459 people/ha**, the densest tile that exists today (below).
- **built share ≤ 0.4036** of a tile, the largest built share observed today (below).

## Why four years

Chile elects its municipal heads (alcaldes) to a four-year term, with no term limit, so a term is the unit in
which a municipal head decides and is judged (Elections in Chile, Wikipedia). The reconstruction
evidence says a real programme takes several terms, not one year: after the 2014
Valparaíso fire, MINVU reports 26 planned works with 22 finished and two still in
execution as of 28 February 2023, roughly nine years after the fire; after the February
2024 fire the regional MINVU balance reports 52% housing progress with 481 homes
delivered or finished and the rest in execution about two years on. A one-year step would
change nothing inside a term and would multiply model calls by four; a longer adaptive-planning
cycle (the Dutch Delta Programme reviews its pathways on a long cycle) would not match Chile's
political clock. Four years is the shortest step that matches a decision term and keeps
the recorded run inside the deadline.

The step length is a policy clock, not a claim that the hazards change: landslides,
wildfire, river and coastal flood and sea level are the worst-case layers in
`data/derived/tiles.json`, fixed for every step.

## There is no people cap

The brief's premise is "You have total control over a city… Unlimited money, zero
committees." Money and committees are what used to cap a step, so the final brief removes
the cap: *There is NO cap on how many people move per step: money and committees are
removed by the brief. But every new neighbourhood must be liveable, with every limit taken
from Valparaíso's own receipted data* (FINAL-BRIEF). `mayors/sim.py` therefore records
`people_per_step` as `{"value": null, "kind": "none"}` and never passes a
`relocation_cap` to the solver. What paces a world instead is liveability:

- **Density.** A new neighbourhood may not be denser than the densest tile that exists in
  Valparaíso today: `max residents / area_ha` over `data/derived/tiles.json`, which is
  **169.5459 people/ha** on D5-r025-c135 (3,543.51 residents on 20.9 ha). It is computed in
  `engine/limits.py`, never typed in. Agents may still ask for 20–300
  (`mayors/strategy.py` RANGES), because their recorded replies must replay; `mayors/sim.py`
  clamps the value to the computed cap and logs a `density_clamp` event with its reason.
- **Building share.** New floors are storeys, and a tile's built share after the new homes
  may not exceed the largest share observed in today's tiles: `max built_m2 / (area_ha ×
  10,000)` = **0.4036** on D5-r020-c135 (84,357.8 m² of 209,000 m²). One function,
  `engine.limits.new_home_footprint`, gives that footprint to the solver, the scoreboard,
  the metrics and the export, so `built_m2` means one thing everywhere: footprint, not
  floor space. Floor space per resident today is **47.165276 m²** (check_city
  `533b3725f338e2f4` `quake_pga`: 12,461,514.16 m² built / 264,209.50 residents), and homes are at least four
  storeys, so enough storeys always fit in any positive room under the cap.
- **Services.** Shelters within walking distance, tram stops, power sized for peak cooling:
  unchanged, checked as before.

An agent may still move fewer people than it could, and once a sandbox has no exposed
residents left its call is skipped with a recorded "no further moves" reason.

## Why 194.36 ha per step

The safe land is receipted: destination tiles total 3,539.78 ha, of which 412,166 m²
(41.2166 ha) is already built, leaving 3,498.5634 free ha (sums over
`data/derived/tiles.json`). Splitting the free land over the full horizon gives
**194.3646 ha per step** (3,498.5634 ÷ 18); over 18 steps a world can open at most
3,498.56 ha, so safe land is used at most once. This is a planning assumption (a city can
prepare one term's worth of land in a term), not a market forecast. At the density cap
169.5459 people/ha, one step's land could house about 32,952 people, far above what any
recorded world actually moves, so land is not binding in practice either: the cap that
binds is density on each destination tile.

## Sources

- Elections in Chile, Wikipedia (municipal heads elected for four years, no term limits):
  https://en.wikipedia.org/wiki/Elections_in_Chile
- MINVU, Incendio Valparaíso 2014 (2,900+ homes destroyed; USD 510M multisectoral
  2014–2021): https://www.minvu.gob.cl/reconstruccion/incendio-valparaiso-2014/
- MINVU, Reporte Incendio Valparaíso 2014, data to 28 Feb 2023 (26 works, 22 finished):
  https://www.minvu.gob.cl/wp-content/uploads/2019/05/Reporte-WEB-Incendio-Valparaiso-2014-feb-2023.pdf
- MINVU Seremi balance of the 2024 megafire reconstruction, as reported
  (52% housing progress, 481 delivered/finished, the rest in execution):
  https://www.quintavisionahora.cl/2026/03/06/balance-reconstruccion-megaincendio-valparaiso-minvu/
- Residential red zone, Christchurch, Wikipedia (8,000+ properties bought out; last
  demolition October 2021): https://en.wikipedia.org/wiki/Residential_red_zone
- Nationaal Deltaprogramma (long-cycle, adaptive planning; the site fetched does not
  state a number, so no step length is claimed for it):
  https://www.deltacommissaris.nl/en/delta-programme
- Haasnoot et al. (2013), Dynamic adaptive policy pathways, Global Environmental Change
  23(2): https://doi.org/10.1016/j.gloenvcha.2012.12.006

## Labelled assumptions

- `assumption`: 194.3646 ha per step = 3,498.5634 free safe ha ÷ 18 steps. The use of safe
  land at most once over the horizon is a planning choice, stated here.
- `computed`: density cap 169.5459 people/ha and built-share cap 0.4036, both the maximum
  observed in today's tiles; floor space 47.165276 m² per resident from check_city.
- No people cap: the brief removes money and committees, so none is invented.
- `assumption`: the four-year term is treated as the delivery period; real programmes
  straddle terms, so steps are not budget years.
- `assumption`: steps are term-length periods counted from 2026 (the present), not aligned to
election dates.
