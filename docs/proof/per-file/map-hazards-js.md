# map-hazards-js: PASS
Check: Cesium-stubbed node run of hazards.js against twin/public/layers (117,235 buildings, 363 flood polygons, tiles.json) + `npm run build` (ok, 448 ms).
- buildingLevels tinted counts: flood_coast 229, flood_river 97, landslide 91,044, wildfire 102,725; liquefaction and hot_days return null (no zone), zonePoints empty for them (flyToPoints guards empty).
- tileMask excludes destination tiles; combineLevels handles nulls and picks strongest hazard.
Problems: none that break a rule. Note (not a defect): landslide/wildfire tint any building inside a tile with share>0, weighted by share, so most buildings carry a faint tint; matches TWIN-DATA ("tile zone_share > 0").
Note: tile.centroid is added at load in twin/src/data.js:35 (raw tiles.json lacks it); my stub run skipped that, so zonePoints counts above are length-only.
