PHASE 5

CITY DID
  moved out of Andorra, Bosque Inglés, Brisas de Curauma I +47  (engineer)
  moved out of Almendral, Alto del Puerto, Caleta Grande +46  (gardener)
  moved out of Almendral, Alto del Puerto, Barrio O'Higgins +29  (planner)
  rewilded 168 tiles
  built 130 rooftop_solar, 111 shelter, 1 storage, 56 tram_stop, 103 wind

CHANGED
  Landslide     140,661 → 13,631  (-127,030)
  Wildfire      193,447 → 4,392  (-189,055)
  River flood   102 → 5  (-97)
  Coastal flood 316 → 61  (-255)
  Earthquake    unchanged (whole city in zone)
  People moved  219,845

SCORES
  engineer   cut 316,437 · moved 219,845
  gardener   cut 320,685 · moved 219,845
  neighbour  cut 294,920 · moved 195,876
  planner    cut 313,379 · moved 210,319

LEARNED
  engineer   Weight landslide equal to wildfire so the solver clears both hazards on the same cerro tiles; Spend the whole relocation cap: the residual exposure sits almost entirely on dual-hazard cerros; Keep the tiny flood residuals in place under warning, drainage, shoreline and shelters, with lifelines looped
  gardener   Weight wildfire just above landslide: the remaining cerro exposure is dual-hazard and wildfire is the larger residual; Spend the full relocation cap with a moderate distance cap; dense infill keeps opened land small and communities near home; Hold the small flood residuals in place with warning, quebrada drainage, shoreline and shelters
  neighbour  Once most dual-hazard cerro residents have moved, the floor alone should set relocation and the rest stay protected in place; Wildfire-only exposure on the cerros can be held at home with defensible space, fire detection, native fire belts and nearby shelters; Small coastal and river flood pockets stay in place with warning, shoreline, drainage and shelters within a short walk
  planner    Wildfire is now the larger residual on the cerros, so even weights must still reach wildfire-only tile edges (P7, P9); A moderate distance cap with dense infill near the Plan keeps people in their part of the city and holds opened land below budget (P4); Tiny coastal and river flood pockets stay protected in place with warning, shoreline, drainage and shelters (P2, P3, P6)
