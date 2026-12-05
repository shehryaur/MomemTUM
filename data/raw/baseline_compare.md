# Mainland boundary: check_city vs Ali's baseline

- **New:** check_city `aabada0aa4173e52` on ref `ba7f5325a0e5a217` (saved from `data/boundary/valparaiso_mainland_simplified.geojson`, 310.84 km², 1,660 vertices, simplify tol 0.0001°). data_version 2026-12-02b.
- **Baseline:** Ali's check_city on ref `533b3725f338e2f4` (figures as given in the job brief, rounded).

| Metric | Baseline (533b3725f338e2f4) | New (ba7f5325a0e5a217) | Δ | Δ % |
|---|---:|---:|---:|---:|
| Residents 2025 | 264,210 | 264,336 | +126 | +0.05% |
| Landslide residents in zone | 140,661 | 140,643 | −18 | −0.01% |
| Wildfire residents in zone | 193,447 | 193,445 | −2 | −0.00% |
| Coastal flood residents in zone | 316 | 297 | −19 | −6.0% |
| River flood residents in zone | 102 | 102 | 0 | 0% |
| Green land (ha) | 26,967 | 26,965 | −2 | −0.01% |
| Biomass carbon (t) | 860,091 | 860,102 | +11 | +0.00% |

New values rounded from the reply: population 264,336.27; landslide 140,642.52; wildfire 193,445.31; flood_coast 297.42; flood_river 101.89; green 26,965.48 ha; biomass 860,101.77 t.

## Reading

- All metrics agree within 0.05%, except coastal flood: 297 vs 316 (−19 residents, −6%). Coastal exposure is a thin strip at the shoreline, so the simplified coastline (tol 0.0001°, ≈10 m) dropping or moving small slivers there is the likely cause. That is an inference; this run did not test it.
- Hazard lock and population lock are unchanged: 264,336 ≥ 100,000; 3 of 6 hazards meet the threshold (quake_pga city-wide, landslide, wildfire), 2 needed.
- Other new-run values (no baseline given): quake_pga zone covers all residents; liquefaction 0 residents in zone (not modelled for 0.17% of residents); hot_days 0. Coastal level 2.084 m (storm tide 1.338 + sea level 0.746).
- Conclusion: the simplified mainland boundary can stand in for Ali's baseline. For a coastal-flood figure, cite one call_id and say which one.
