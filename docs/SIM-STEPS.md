# Sim steps: what one step means, how long it is, and its budget

This note fixes the time step and per-step delivery budget of the step simulation
(`mayors/sim.py`). The hazard layers are fixed worst cases, so a step never changes a
hazard: it only changes who and what stands in it. The step is therefore a **delivery
period**, and its length and budget come from how fast rehousing is actually delivered,
not from how fast a hazard changes.

## Choice

- **step_years = 4.** One step is one four-year mayoral term: a mayor sets one term's
  strategy, and the step delivers at most its rehousing and land budget within that term.
- **max_steps = 18**, so the horizon runs from 2026 to 2098 (2026 + 18 × 4). 2100 is the
  furthest hazard year (sea level), so the last whole term before it is the horizon.
- **people_per_step = 5,000** (kind `assumption`, reasoning below).
- **land_ha_per_step = 196** (kind `computed`: 3,540 safe ha ÷ 18 steps = 196.67, floored),
  so the full horizon can open the receipted safe-land stock at most once.

## Why four years

Chile elects mayors to a four-year term, with no term limit, so a term is the unit in
which a mayor decides and is judged (Elections in Chile, Wikipedia). The reconstruction
evidence says a real programme takes several terms, not one year: after the 2014
Valparaíso fire, MINVU reports 26 planned works with 22 finished and two still in
execution as of 28 February 2023, roughly nine years after the fire; after the February
2024 fire the regional MINVU balance reports 52% housing progress with 481 homes
delivered or finished and 938 in execution about two years on. A one-year step would
change nothing inside a term and would multiply model calls by four; a longer adaptive-planning
cycle (the Dutch Delta Programme reviews its pathways on a long cycle) would not match Chile's
political clock. Four years is the shortest step that matches a decision term and keeps
the recorded run inside the deadline.

The step length is a policy clock, not a claim that the hazards change: landslides,
wildfire, river and coastal flood and sea level are the worst-case layers in
`data/derived/tiles.json`, fixed for every step.

## Why 5,000 people per step

Delivery, not planning, is the limit. Comparable programmes delivered:

- Valparaíso 2024 fire: 481 homes delivered or finished in about two years (≈240 a year).
- Valparaíso 2014 fire: 2,900+ homes destroyed, 26 housing/urban works planned over the
  reconstruction, 22 finished by 2023 (≈320 homes a year if all 2,900 are counted over
  nine years).
- Christchurch red zone, New Zealand: over 8,000 properties bought and cleared, with the
  last demolition completed in October 2021, about ten years after the 2011 earthquake
  (≈800 properties a year).

So observed delivery is 240 to 800 homes a year. Converting homes to people needs a
household size, which no source fetched here states: **assumption: 3.3 people per home**,
a round mid-range figure. That gives 790 to 2,640 people a year, or 3,200 to 10,600 per
four-year step. 5,000 per step (1,250 a year, about 380 homes a year at 3.3) sits in the
lower half of that range, because Valparaíso's own delivery is the slow end, and because
the city also has to build the non-housing works (shelters, measures) inside the same
budget. Over 18 steps the cap is 90,000 people, about 41% of the 219,848 people in the
union of the four movable hazard zones, so the horizon matters: a longer slider rehouses
more, never less.

The budget is a cap, not a quota: a mayor may move fewer people, and once a sandbox has
no exposed residents left its call is skipped with a recorded "no further moves" reason.

## Why 196 ha per step

The safe land is receipted: 3,540 ha of destination tiles (`brief_inputs.json`,
`computed: sum of destination tile area_ha`). Splitting it over the full horizon gives
196 ha per step (3,540 ÷ 18, floored); over 18 steps the worlds can open at most 3,528 ha,
so safe land is used at most once. This is a computed planning limit, not a market
forecast. At the 5,000-person budget it implies an average density of about 25 people
per hectare, inside the solver's allowed 20–300 band, so a mayor that clusters densely
leaves land unused, and one that sprawls is held to a finite stock.

## Sources

- Elections in Chile, Wikipedia (mayors elected for four years, no term limits):
  https://en.wikipedia.org/wiki/Elections_in_Chile
- MINVU, Incendio Valparaíso 2014 (2,900+ homes destroyed; USD 510M multisectoral
  2014–2021): https://www.minvu.gob.cl/reconstruccion/incendio-valparaiso-2014/
- MINVU, Reporte Incendio Valparaíso 2014, data to 28 Feb 2023 (26 works, 22 finished):
  https://www.minvu.gob.cl/wp-content/uploads/2019/05/Reporte-WEB-Incendio-Valparaiso-2014-feb-2023.pdf
- MINVU Seremi balance of the 2024 megafire reconstruction, as reported
  (52% housing progress, 481 delivered/finished, 938 in execution):
  https://www.quintavisionahora.cl/2026/03/06/balance-reconstruccion-megaincendio-valparaiso-minvu/
- Residential red zone, Christchurch, Wikipedia (8,000+ properties bought out; last
  demolition October 2021): https://en.wikipedia.org/wiki/Residential_red_zone
- Nationaal Deltaprogramma (long-cycle, adaptive planning; the site fetched does not
  state a number, so no step length is claimed for it):
  https://www.deltacommissaris.nl/en/delta-programme
- Haasnoot et al. (2013), Dynamic adaptive policy pathways, Global Environmental Change
  23(2): https://doi.org/10.1016/j.gloenvcha.2012.12.006

## Labelled assumptions

- `assumption`: 3.3 people per home, used only to turn observed homes-per-year into
  people-per-step. No fetched source states it.
- `assumption`: 5,000 people per step, the lower-middle of the observed range, as argued
  above.
- `computed`: 196 ha per step = 3,540 safe ha ÷ 18 steps. The use of safe land at most
  once over the horizon is a planning choice, stated here.
- `assumption`: the four-year term is treated as the delivery period; real programmes
  straddle terms, so steps are not budget years.
- `assumption`: steps are term-length periods counted from 2026 (the present), not aligned to
election dates.
