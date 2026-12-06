import * as Cesium from 'cesium'
import { clamp01, NOISE_GLSL } from './util'
import { paintMask, drapeSheet } from './sheet'

// Landslide: brown debris pours over the landslide tiles in streaks that keep sliding, with lighter rubble riding
// on it. One shader sheet over the whole zone, masked by the tiles' landslide share. The slide direction is
// ILLUSTRATIVE: one bearing for the whole zone (north, toward the bay), not a slope model. Visual-only constants.
const MUD_DARK = Cesium.Color.fromCssColorString('#3d2410')
const MUD_WET = Cesium.Color.fromCssColorString('#a8713a')
const RUBBLE = Cesium.Color.fromCssColorString('#d9b98c')
const MUD_ALPHA = 0.84
const SLIDE_SPEED = 0.9 // streak lengths per second
const MASK_PX_PER_TILE = 4
const MASK_PAD_TILES = 2
const MASK_FLOOR = 0.45 // every tile in the zone is at least this strong in the mask; the rest follows its share

const rgb = (c) => `${c.red.toFixed(3)}, ${c.green.toFixed(3)}, ${c.blue.toFixed(3)}`

let mudMaterialId = 0
function mudMaterial(mask) {
  return new Cesium.Material({
    fabric: {
      type: `EarthLandslide${mudMaterialId++}`,
      uniforms: { image: mask, progress: 0, time: 0 },
      source: `${NOISE_GLSL}
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          vec2 st = materialInput.st;
          float slide = time * ${SLIDE_SPEED.toFixed(2)};
          float big = 0.5 + 0.5 * earthFbm(st * vec2(40.0, 23.0));
          // long streaks along the slide direction (t = north), moving that way
          float streak = 0.5 + 0.5 * earthNoise(vec2(st.s * 170.0 + big * 4.0, st.t * 26.0 - slide));
          float fine = 0.5 + 0.5 * earthNoise(vec2(st.s * 420.0, st.t * 240.0 - slide * 5.0));
          float zone = texture(image, st + (vec2(big, streak) - 0.5) * 0.012).r;
          float body = smoothstep(0.16, 0.42, zone + (streak - 0.5) * 0.2); // ragged, rounded edge
          float poured = smoothstep(0.0, 0.18, progress * 1.25 - big * 0.8 - (1.0 - zone) * 0.2); // breaks loose in patches, strongest share first
          vec3 mud = mix(vec3(${rgb(MUD_DARK)}), vec3(${rgb(MUD_WET)}), smoothstep(0.3, 0.8, streak));
          mud = mix(mud, vec3(${rgb(RUBBLE)}), smoothstep(0.78, 0.9, fine) * 0.8);
          m.diffuse = mud; // drawn unlit (flat appearance)
          m.alpha = body * poured * ${MUD_ALPHA.toFixed(2)} * (0.72 + 0.28 * streak);
          return m;
        }`,
    },
  })
}

// ctx: { scene }; prep from prepareTiles('landslide') in earth.js
export function landslide(ctx, prep, ms, still) {
  const { scene } = ctx
  const { tiles } = prep
  const maxShare = Math.max(...tiles.map((x) => x.s)) || 1
  const tileDeg = Math.abs(tiles[0].t.ring[2][0] - tiles[0].t.ring[0][0])
  const { canvas, box } = paintMask(scene.canvas.ownerDocument, tiles.map((x) => ({ ring: x.t.ring, value: MASK_FLOOR + (1 - MASK_FLOOR) * clamp01(x.s / maxShare) })),
    { pxPerDeg: MASK_PX_PER_TILE / tileDeg, padDeg: MASK_PAD_TILES * tileDeg })
  const material = mudMaterial(canvas)
  const sheet = drapeSheet(scene, box, material)
  return {
    t0: performance.now(), ms, live: !still,
    update(now) {
      material.uniforms.progress = still ? 1 : clamp01((now - this.t0) / ms)
      material.uniforms.time = still ? 0 : (now - this.t0) / 1000
    },
    dispose() {
      if (!scene.isDestroyed()) scene.primitives.remove(sheet)
    },
  }
}
