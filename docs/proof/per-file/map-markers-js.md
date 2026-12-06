# twin/src/map/markers.js: PASS
Check: `npm run build` OK (built in 639ms). Node script against public/layers/projects.json (880 projects) and tiles.json:
- all 18 kind:type combos have a colour and (assets) a glyph; no unused colours (no dead code)
- 0 non-land_use projects with bad lon/lat; 0 land_use projects whose tile or ring is missing
- imports used only by TwinMap.jsx (addMarkers, addLandUse, FOREST, FOREST_PICKED), all exist
No numbers displayed, so no sourcing issue.
Real problems: none.
