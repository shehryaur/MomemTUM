"""Engine: state brief, solver, lock checks, bulletin and event log (CONTRIBUTING.md, machine S).

The engine never invents a number. Every count comes from tiles.json (receipted per tile)
or from the scoreboard that scoring/score.py writes.
"""

MOVABLE_HAZARDS = ("landslide", "wildfire", "flood_river", "flood_coast")
