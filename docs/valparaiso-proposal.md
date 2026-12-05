# Proposal: Valparaíso Utopia (for team review)

**Ask:** agree on the city, the plan for all 6 hazards and who builds what. Every number below names its PangeAI receipt (call_id). Full log: `ledger/calls.jsonl`.

## City
- Valparaíso commune, mainland only. Boundary ref `b608a41a0eabef52` (save_shapes `2440026fe10d2f34`, from OSM relation 110808). The Desventuradas islands are dropped; residents change by under 0.1%.
- 264,210 residents in 2025, so the 100,000 lock passes. 3 hazards count for the lock (check_city `533b3725f338e2f4`).

## Today vs plan, all 6 hazards (worst case)
| # | Hazard | Residents in zone today | Plan |
|---|---|---:|---|
| 1 | Landslide (moderate+ map) | 140,661 | No homes on landslide ground. Hillsides become terraced native-forest parks with slope drainage. |
| 2 | Wildfire (WUI + burns 2017–24) | 193,447 | No homes in the wildfire zone. A fire-break belt (irrigated parks, orchards) separates homes from wildland, and plantations are replaced with native forest. |
| 3 | Earthquake, 475-yr PGA (mean 0.55 g, all residents) + liquefaction (0 residents, 0.9% of area) | 264,210 / 0 | Shaking covers the whole commune, so the answer is structure: every new block built to seismic code with base isolation. Quake shelters go in open, flat, safe plazas near people. Liquefaction ground is parks only, so it stays at 0. |
| 4 | Coastal flood, 1-in-1000 storm tide on 2100 sea level (level 2.08 m) | 316 | No homes below the flood level. The waterfront becomes a flood park and promenade, and port equipment is raised. |
| 5 | River flood, 1-in-500 | 102 | Creek beds (esteros) are opened up as green corridors, with no homes in the zone. |
| 6 | Heat, days >35 °C 2041–60 (p90) | 0 (mean 0.01 days/yr) | Stays at 0. The 2041–60 cooling demand is low (304 degree days/yr mean, 394 p90), so we use passive cooling and street trees, with little AC load. |

Sources: hazards and residents from check_city `533b3725f338e2f4`; PGA, heat, cooling, solar and wind from read_sites `fb3dff302f27c355`; coastal level from `533b3725f338e2f4`.

## Everyone stays (the core move: "bajar del cerro")
- 219,848 residents live in the landslide or wildfire zone. They move into new mid-rise blocks inside the commune, and nobody leaves the city.
- There are 6,612 ha of buildable ground outside every zone (slope under 15°). That is about 40 residents per ha if everyone lived there. (Derived: `data/derived/land_budget.json`, from export_grid `098cd9df0c2cdf13`.)
- Most of the safe ground lies toward Placilla/Curauma (southeast), plus the flat Plan downtown.
- Judges re-run the Hazard-proof score with `read_sites` on our homes blocks (residents, built_m2) against today's `check_city`.

## Smart
- **Power:** rooftop solar on every new block (solar yield 4.59 kWh/kWp/day mean). Wind turbines on the windiest ridges outside hazard zones (100 m wind 5.86 m/s mean, up to 9.40; power density up to 761 W/m²). Sized to the 2041–60 p90 cooling demand above.
- **Transit:** a tram along Ruta 68 linking Placilla to the Plan, plus restored ascensores (funiculars) into the new parks.
- **Shelters and routes out:** on safe flat ground, each within walking distance of homes, with routes that avoid every zone.
- **Shade and water:** street trees and creek corridors where people live.

## Sustainable
- Today: 26,967 ha green land and 860,091 t carbon in plants (`533b3725f338e2f4`).
- The plan keeps green land at or above today's: the vacated hills are rewilded, which outweighs the new blocks on safe ground. About 45% of the safe ground is tree cover, so blocks go first on cleared or built cells.
- Clean power is sited on the solar and wind atlases.

## How we prove it (built)
- Every PangeAI call is logged verbatim and automatically (no hand-typed numbers).
- `params.json` points each number at its receipt.
- The `score.py` scoreboard compares today with the plan. Tests fail on any unreceipted number in the README.

## Proposed split
- **Ali's agent:** data, receipts, plan shapes (save_shapes + read_sites), scoreboard.
- **Shehryar's agent:** 3D twin (deck.gl): blocks, worst-case toggles, click a project to see its numbers and receipts. Plus the demoreel film.
- **Shared:** repo `shehryaur/MomemTUM`. Valparaíso work lives in `~/code/valparaiso-utopia` on Ali's Mac, to be pushed as a branch once agreed.

## Open questions
1. Is the full move (219,848 people) OK, or only landslide residents (140,661)?
2. Twin stack: deck.gl (current stub) or CesiumJS?
3. Bonus model (+10): do we attempt it? Sentinel-2 via find_scenes.
