# twin/src/map/buildings.js: PASS (2 minor problems)
Checks: `cd twin && npm run build` OK (built in 336ms). Read public/layers/buildings.json: 117235 rings, h.length 117235, no ring <6 coords, no non-finite h, h range 3..38 (= min_height_m 3), lon span -71.739..-71.424 (inside city). Decode math (origin + r*1/scale) matches build_layers.py. Indices stay aligned with TwinMap callers (tint/hide guard missing attrs).
Problems:
1. buildings.js:58 `Number.isFinite(fp.h[i]) ? fp.h[i] : 3` is a hardcoded untagged 3 m default. Data never hits it (dead branch) and it duplicates min_height_m. Fix: use `fp.h[i]` directly (or pass min_height_m through decodeBuildings), so a bad height fails loudly.
2. buildings.js:39 sampleGround silently maps any non-finite or out-of-range terrain sample to 0 m. A building then renders at sea level with no warning (TwinMap only warns if the whole call throws). Fix: count the fallbacks and console.warn the number, or throw when any sample is missing.
