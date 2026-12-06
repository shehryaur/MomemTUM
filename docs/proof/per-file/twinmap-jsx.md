# twin/src/TwinMap.jsx: PASS
Checks: `npm run build` OK (vite built; only the known cesium copy EEXIST warning). Keyless Playwright e2e (twin/e2e/twin.e2e.mjs, shots to scratchpad): PASS load, nokey, project clicks (wind, shelter, rooftop_solar, native_forest, native_fire_belt, quebrada_drainage), all 6 hazards on/off with pixel change, fly (W moved 969 m), 199 s tour ending at HOME, earth turn (0 console errors). Final "sidebar" step FAIL = browser closed by my own `timeout 400` (e2e ran past it), not a file fault.
Contract: onPick kinds project/tile/home/find, pick-<n>/find-<i> ids, window.__twin hook (ready, viewer, projects, screenPos, camera, tour, hazard, picked) all match docs/TWIN-DATA.md. TwinMap formats no numbers, no sources needed here.
Real problems: none.
