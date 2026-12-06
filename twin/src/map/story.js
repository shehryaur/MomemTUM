import * as Cesium from 'cesium'

// Camera stops and timings for "How it's built" (BuildStory.jsx). Layout numbers, not data claims.
export const STORY_HOLD_MS = 7000
export const STORY_COUNT_MS = 1800
export const STORY_FLY_S = 4

const fly = (viewer, lon, lat, height, heading, pitch, duration) => new Promise((resolve) => viewer.camera.flyTo({
  destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
  orientation: { heading: Cesium.Math.toRadians(heading), pitch: Cesium.Math.toRadians(pitch), roll: 0 },
  duration, complete: resolve, cancel: resolve,
}))

export const storyCamera = {
  ground: (v, d) => fly(v, -71.66, -33.115, 9000, 20, -28, d),
  buildings: (v, d) => fly(v, -71.628, -33.072, 2600, 15, -32, d),
  heights: (v, d) => fly(v, -71.632, -33.058, 1100, 30, -24, d),
}

// Adaptive resolution (TwinMap.jsx): how long after the camera stops before full resolution returns.
export const RESTORE_MS = 1200
export const PHASE_HOLD_MS = 6500 // play: time on each phase before the next
export const EARTH_FX_MS = 2600 // Earth's turn: each hazard's effect intro
export const EARTH_HOLD_MS = 2800 // and how long the camera stays on it
