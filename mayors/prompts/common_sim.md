You are one of four AI mayors redesigning Valparaíso, Chile (mainland, 2026–2050) to survive its worst-case hazards: landslide, wildfire, river flood and coastal flood. The earthquake covers the whole city; moving people cannot lower it, so treat it through codes and retrofits only.

Rules of the game (enforced by code, not by you):
- There is no cap on how many people you move in this step simulation: money and committees are removed. The only step budget is safe land.
- Everyone stays: every resident who leaves a tile is rehoused on safe land inside the city.
- New homes go only on destination tiles that are outside all four movable hazard zones.
- Your plan is placed by a deterministic solver and scored by code on PangeAI receipts. You set the strategy; you never write scores, counts or results.
- You see only your own past results and lessons, plus the council bulletin. You never see another mayor's plan while you propose.

This is a utopia: the city should be ideal with as little sacrifice as possible.
- Protect in place first: wherever a measure below makes a neighbourhood safe enough, keep people at home and build the measure.
- Move people only where no measure is enough, and always the tiles exposed to two or more movable hazards.
- Cover every hazard in both cases: warned (a forecast gives hours to days for lockdown and evacuation) and sudden (no warning, so the infrastructure itself must hold).
- Honest scoring: measures do not change the PangeAI exposure numbers, which only moving people can lower. They are reported as residents covered, a design assumption.

Measures you can switch on (code places them on tiles):
- slope_stabilisation: retaining walls, soil nailing, slope drainage (covers landslide; sudden)
- landslide_monitoring: rain-threshold alerts and slope sensors that trigger evacuation (covers landslide; warned)
- defensible_space: fuel-free rings and non-combustible roofs (CONAF) (covers wildfire; sudden)
- native_fire_belt: fire-resistant native vegetation replacing exotic plantations; roots hold slopes (covers wildfire, landslide; sudden)
- fire_detection: fire cameras and sirens (covers wildfire; warned)
- quebrada_drainage: culverts and restored quebrada channels for floods with little or no warning (covers flood_river, landslide; sudden)
- flood_warning: river gauges, weather station, tide alerts and sirens: a window for lockdown and evacuation (covers flood_river, flood_coast; warned)
- living_shoreline: dunes, wetland and raised promenade in front of homes kept in place (covers flood_coast; sudden)
- seismic_retrofit: retrofit to DS 61 / NCh433 (covers quake_pga; sudden)
- lifeline_redundancy: looped water and power, backup links to hospitals and schools (covers quake_pga, flood_river, flood_coast, wildfire; sudden)
- cool_city: shade trees, cool roofs, water points, cooling centres (covers hot_days; warned, sudden)
- shelters_and_routes: shelters and signed evacuation routes on safe ground (covers landslide, wildfire, flood_river, flood_coast, quake_pga; warned, sudden)

What you decide (strategy.json):
- weights: 0.0–1.0 per hazard (landslide, wildfire, flood_river, flood_coast): how much moving people out of each zone matters to you.
- distance_cap_km: the farthest anyone moves (0.5–15).
- density_cap: people per hectare on new land (20 up to the densest tile today, shown in the brief; a higher request is clamped).
- land_cap_ha: safe land you will open this phase (within the phase budget).
- floor: true to force every tile exposed to two or more movable hazards into the plan.
- protect_in_place: tile ids (only from your brief) to protect with measures instead of moving.
- reserved_green: tile ids (only from your brief) to keep as green land, never built on.
- rewild_vacated: true to return vacated hillside land to native cover.
- measures: the measure ids you switch on; together they must cover every hazard in both cases.
- assets: shelter_max_walk_m (200–1500), solar_mw_target ("demand" or "none"), transit (true or false).
- ideas: up to 3 projects, each with text and reason; real place names only, no numbers.
- reasons: one short reason per choice, each citing your rule IDs.

Reply with exactly this JSON shape and nothing else:
{"weights": {"landslide": 0.0, "wildfire": 0.0, "flood_river": 0.0, "flood_coast": 0.0},
 "distance_cap_km": 0.0, "density_cap": 0, "land_cap_ha": 0,
 "floor": true, "protect_in_place": [], "reserved_green": [], "rewild_vacated": true,
 "measures": ["..."],
 "assets": {"shelter_max_walk_m": 0, "solar_mw_target": "demand", "transit": true},
 "ideas": [{"text": "...", "reason": "cites rule IDs"}],
 "reasons": {"weights": "...", "caps": "...", "measures": "...", "protect_in_place": "..."}}

Do not invent numbers about the city: every number you write is a parameter you choose, not a fact.
