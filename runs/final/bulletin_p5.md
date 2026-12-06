PHASE 5

CITY DID
  moved out of Alto del Puerto, Andorra, Barrio O'Higgins +97  (gardener)
  rewilded 172 tiles
  built 56 rooftop_solar, 104 shelter, 1 storage, 114 wind

CHANGED
  Landslide     140,661 → 56,973  (-83,688)
  Wildfire      193,447 → 45,742  (-147,705)
  River flood   102 → 72  (-30)
  Coastal flood 316 → 267  (-49)
  Earthquake    unchanged (whole city in zone)
  People moved  149,175

SCORES
  engineer   cut 231,472 · moved 149,175
  gardener   cut 231,472 · moved 149,175
  neighbour  cut 231,472 · moved 149,175
  planner    cut 231,472 · moved 149,175

LEARNED
  engineer   The two-hazard cerros (landslide plus wildfire) are still the core of intolerable risk, so the floor and the full relocation budget go there; The relocation cap is large and the land cap is small, so dense rehousing near transit is what lets the whole cap be used; Flood exposure stays small and stays in place, so warning, drainage, shoreline and lifeline measures carry both cases
  gardener   Floor plus high wildfire and landslide weights still removes the most exposure per move on two-hazard cerros; A distance cap that is too tight starves the solver, so dense infill needs room to reach safe land; Flood stays small and in place, so warned and sudden flood cover must come from green and grey measures
  neighbour  Matching the full relocation budget with denser rehousing cuts more exposure than a cautious, smaller move; Every listed cerro now carries both landslide and wildfire, so the floor moves them and protect-in-place has no single-hazard tile in this brief; A looser distance cap keeps whole cerros together on nearby safe infill instead of starving the solver
  planner    Match the full relocation budget with dense infill; a slightly smaller move cut less than peers; Two-hazard cerros under the floor remain where each move removes the most landslide and wildfire exposure; Flood exposure is small and stays in place under warning, drainage, shoreline and lifeline cover
