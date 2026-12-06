# twin/src/map/camera.js: PASS
Check: `cd twin && npm run build` OK (39 modules, built in 407ms); all 5 exports are used by TwinMap.jsx (lines 64, 218, 339-404). File holds no data values, so no source-tag or made-up-number issue.

Real problems:
1. camera.js:105-117 `disable()` leaves `vel` and `last` set. If fly mode is switched off while moving, then on again, the stale velocity moves the camera for about 0.2 s before it decays. Fix: in `disable()`, call `Cesium.Cartesian3.clone(Cesium.Cartesian3.ZERO, vel); last = 0`.
