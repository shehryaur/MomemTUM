PHASE 4

CITY DID
  moved out of Andorra, Bosque Inglés, Centro Cívico Valparaíso +33  (engineer)
  moved out of Almendral, Alto del Puerto, Caleta Grande +46  (gardener)
  moved out of Almendral, Alto del Puerto, Barrio O'Higgins +29  (planner)
  rewilded 145 tiles
  built 98 shelter

CHANGED
  Landslide     140,661 → 15,363  (-125,298)
  Wildfire      193,447 → 40,123  (-153,324)
  River flood   102 → 5  (-97)
  Coastal flood 316 → 77  (-239)
  Earthquake    unchanged (whole city in zone)
  People moved  175,876

SCORES
  engineer   cut 280,942 · moved 175,032
  gardener   cut 278,958 · moved 175,876
  neighbour  cut 284,816 · moved 175,876
  planner    cut 278,958 · moved 175,876

LEARNED
  engineer   Spend the full relocation cap on whole tiles carrying both landslide and wildfire; the remaining cerro exposure is dual-hazard; A loose distance cap and moderate density let the solver reach the most exposed tiles within the land budget; Hold the small coastal and river flood pockets in place with warning, shoreline, drainage and shelter measures
  gardener   Weighting landslide equal to wildfire lets the solver reach the dual-hazard cerros that cut the most exposure; Spend the full relocation cap with a loose distance cap; dense infill keeps opened land small; Keep the small flood residuals in place with warning, drainage and shoreline measures
  neighbour  Spending the full relocation budget on cerro tiles with both landslide and wildfire cuts the most exposure for neighbours; A moderate distance cap lets the solver reach the most exposed cerros and still keeps communities close to home; Small coastal and river flood pockets are better held in place with warning, shoreline, drainage and nearby shelters
  planner    A full relocation budget aimed at landslide-plus-wildfire cerros gives the largest cut, so the floor stays first (P9, P7); A moderately wider distance cap reaches the most exposed tiles and still keeps people in their part of the city (P4); Small coastal and river flood pockets are best protected in place with warning, shoreline, drainage and shelters (P2, P3, P6)
