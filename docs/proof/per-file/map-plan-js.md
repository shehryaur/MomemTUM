# twin/src/map/plan.js: PASS (one minor problem)
Checks: esbuild parse ok. Evaluated geometry against twin/public/layers/plan.json + tiles.json: all 64 placed tiles resolve, all have footprint_m2>0 and height_m>0. `npm run build` failed in vite prepareOutDir/emptyDir (output dir, not plan.js; no source error).
Problems:
1. plan.js:7-8,21-22: comment says the 9 blocks' total area is the plan's footprint_m2, but sx/sy are capped at 0.9*cell. Tile D5-r165-c145 (cell 139.5 x 40.6 m, block side 45.06 m) draws only 81% of its 63k-ish footprint; the other 63 tiles draw 100%. Fix: reword comment to "capped at 90% of a grid cell, so a narrow tile shows less than footprint_m2", or when capped, scale height to keep volume (do not).
