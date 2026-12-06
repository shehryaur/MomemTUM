# twin/src/data.js: FAIL

Check: node evaluation of data.js logic against twin/public/layers/*.json. All 9 files load, keys match what data.js and App use, 880 project ids unique, adoption.adopted="planner" resolves in runs.final['5']. `npm run build` failed with ENOENT chmod on dist/cesium/... (dist race, not this file; unverified).

Problems
1. data.js:29-34 centroid: tile rings are closed (5 points, last == first, e.g. D5-r015-c135). Summing all 5 counts the first corner twice, so the centroid is biased toward the SW corner. Got [-71.6370506, -33.0256632]; true centre is [-71.6366015, -33.025214] (about 45 m lon, 50 m lat off on a ~400 m tile). It drives new-home boxes, move flows, tour targets and land use in map/plan.js and TwinMap.jsx, and disagrees with the backend centroid used for project lon/lat. Fix: average ring.slice(0, -1), or use the tile's backend centroid.
2. data.js:12 getOptional (`.catch(() => null)`) swallows every error, including HTTP 500 and bad JSON, not only a missing file. finds, projects, adoption or plan then silently vanish (App hides the chip, the sidebar or the Utopia view with no message). Violates "no swallowed errors". Fix: return null only on 404; rethrow everything else.
