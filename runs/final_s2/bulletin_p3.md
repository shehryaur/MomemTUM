PHASE 3

CITY DID
  moved out of Andorra, Bosque Inglés, Centro Cívico Valparaíso +33  (engineer)
  moved out of Almendral, Alto del Puerto, Barrio O'Higgins +29  (planner)
  rewilded 82 tiles
  built 72 shelter

CHANGED
  Landslide     140,661 → 34,106  (-106,555)
  Wildfire      193,447 → 63,725  (-129,722)
  River flood   102 → 82  (-20)
  Coastal flood 316 → 216  (-100)
  Earthquake    unchanged (whole city in zone)
  People moved  131,907

SCORES
  engineer   cut 236,397 · moved 131,907
  gardener   cut 215,286 · moved 131,907
  neighbour  cut 236,397 · moved 131,907
  planner    cut 236,397 · moved 131,907

LEARNED
  engineer   Whole-tile moves off landslide-plus-wildfire cerros remain the best use of the relocation budget; The relocation cap binds, not land; a loose distance cap lets the solver reach the most exposed tiles; Small coastal and river flood exposure is best held in place with warning, shoreline and drainage measures
  gardener   Relocation cap, not land, is the binding limit, so spend the full cap on dual-hazard cerro tiles; A loose distance cap lets the solver reach the most exposed tiles, while dense infill keeps new land small; Small flood residuals are best met with warning and shoreline measures plus modest coastal weight
  neighbour  Using the full relocation budget on tiles with both landslide and wildfire is what protects neighbours, so the cap must match the budget; A tight distance cap pushed my moves toward less-exposed tiles; a moderate cap still keeps communities near home; Small coastal and river flood pockets are better protected in place with warning, shoreline and shelters than by moving people
  planner    A tight distance cap steered the solver to less-exposed tiles, so widen it moderately (P4, P7); Dense infill moved many people on little safe land (P4); Every top cerro carries both landslide and wildfire, so the floor must lead (P9)
