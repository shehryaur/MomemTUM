# map-base-js (twin/src/map/base.js): FAIL

Checks run (did not read .env.local):
- `npm run build` ok. Keyless build (`VITE_ARCGIS_KEY= vite build`): public tile URL present, no ArcGIS key pattern in app bundle (only Cesium's own default token in cesium/Cesium.js). Keyless path = removeAll + public UrlTemplate provider, returns null: correct. Key is never logged by base.js itself; dist is gitignored.
- Node check: `new Resource({url, queryParameters}).setQueryParameters({token:'SECRET'})` stringifies as `...?token=SECRET&f=json`, and Cesium builds its failure messages from that string.

Real problems:
1. base.js:24,28 (+ TwinMap.jsx:82): with a key set, Cesium's `metadataFailure` (imagery, throws RuntimeError "An error occurred while accessing <url?token=KEY>") and the terrain provider's `TileProviderError.reportError` (console.log of the same URL) put the key in the console. TwinMap.jsx:82 `console.error('Base layers failed', e)` and base.js:33 `console.warn(..., e)` print it too. Fix: wrap both calls, and log only a fixed message: `catch (e) { console.warn('Esri keyed imagery unavailable (check VITE_ARCGIS_KEY), using public imagery:', String(e.message).replaceAll(ARCGIS_KEY, '***')) }`. The same redaction goes on the terrain catch.
2. base.js:14-26: `layers.removeAll()` runs before the keyed imagery awaits. A bad, expired or offline key makes `fromBasemapType` throw and leaves a blank globe (TwinMap only logs). That breaks "the twin always opens". Fix: on keyed imagery failure, fall back to the public provider (extract `addPublicImagery(layers)` and call it from both the keyless branch and the catch).
