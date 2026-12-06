"""Engine: state brief, solver, lock checks, bulletin and event log (CONTRIBUTING.md, machine S).

The engine never invents a number. Every count comes from tiles.json (receipted per tile)
or from the scoreboard that scoring/score.py writes.
"""

MOVABLE_HAZARDS = ("landslide", "wildfire", "flood_river", "flood_coast")

# Quake is scored through liquefaction (PangeAI on Discord, 2026-12-05): new homes and assets stay out of it.
# Tiles carry it as a top-level field {"residents", "zone_share"}.

# Footprint per resident for new homes: check_city 533b3725f338e2f4 built_m2_in_zone for quake_pga
# (city-wide) 12,461,514 m² / 264,210 residents = 47.17 m²; source "computed". Floors are a separate property.
BUILT_M2_PER_RESIDENT = 47.17
