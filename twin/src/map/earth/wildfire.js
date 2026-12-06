import * as Cesium from 'cesium'
import { clamp01, smooth, hash01, NOISE_GLSL } from './util'
import { paintMask, drapeSheet } from './sheet'

// Wildfire: a fire front sweeps west to east over the wildfire tiles. The fire is one shader sheet draped over the
// whole zone (flames with a noisy edge, then smouldering ground with ember veins), masked by a small texture of the
// tiles' wildfire share, so it reads as fire on the land, not as a square per tile. Embers and lit smoke rise
// off it, and patches keep flaming while the effect is held. Visual-only constants.
const FIRE_FRONT_SPAN = 0.7 // share of the intro the front needs to cross the zone; each place then burns for the rest
const FIRE_BURN = 0.3
const FIRE_COLOR = Cesium.Color.fromCssColorString('#ff4a05')
const FIRE_CORE = Cesium.Color.fromCssColorString('#ffd24a')
const FIRE_WHITE = Cesium.Color.fromCssColorString('#fff1b0') // the leading edge of the front, hottest
const SCORCH_RGB = '0.10, 0.055, 0.035' // burned ground: warm dark brown, broken up by noise and ember veins
const SCORCH_ALPHA = 0.66
const FIRE_ALPHA = 0.82
const MASK_PX_PER_TILE = 4 // mask texture resolution; linear filtering rounds the tile corners
const MASK_PAD_TILES = 2 // empty margin around the zone, so the sheet fades out before its own edge
const MASK_FLOOR = 0.45 // every tile in the zone is at least this strong in the mask; the rest follows its share
const STILL_BURNING = 0.36 // after the front has passed, about this share of the zone keeps flaming in drifting patches
const RISE_FROM_M = 25 // embers and smoke start this high above the ground
const EMBER_EMITTERS = 48 // biggest-share tiles keep throwing embers and smoke
const EMBER_MAX = 420
const EMBER_LIFE_S = [1.8, 3.8]
const EMBER_RISE_MPS = [40, 95]
const EMBER_DRIFT_MPS = 16 // eastward, with the front
const EMBER_PX = [3, 7]
const EMBER_RATE = 8 // embers per second per emitter tile
const EMBER_TILE_RATE = 1.8 // embers per second per burning tile
const SMOKE_MAX = 260
const SMOKE_LIFE_S = [2.6, 4.8]
const SMOKE_RISE_MPS = [18, 40]
const SMOKE_PX = [10, 24]
const SMOKE_RATE = 3 // smoke puffs per second per emitter tile
const SMOKE_ALPHA = 0.3
const SMOKE_LIT = Cesium.Color.fromCssColorString('#ff7a1c') // glowing from below
const SMOKE_DARK = Cesium.Color.fromCssColorString('#2a2522')

const rgb = (c) => `${c.red.toFixed(3)}, ${c.green.toFixed(3)}, ${c.blue.toFixed(3)}`

let fireMaterialId = 0
function fireMaterial(mask) {
  return new Cesium.Material({
    fabric: {
      type: `EarthWildfire${fireMaterialId++}`,
      uniforms: { image: mask, progress: 0, time: 0, west: 0, span: 1 },
      source: `${NOISE_GLSL}
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          vec2 st = materialInput.st;
          float big = 0.5 + 0.5 * earthFbm(st * vec2(46.0, 27.0) + vec2(0.0, time * 0.35));
          float fine = 0.5 + 0.5 * earthNoise(st * vec2(190.0, 110.0) + vec2(time * 0.9, -time * 1.6));
          float zone = texture(image, st + (vec2(big, fine) - 0.5) * 0.012).r;
          float body = smoothstep(0.16, 0.42, zone + (fine - 0.5) * 0.18); // ragged, rounded edge of the burn
          // u: below 0 not reached yet, 0..1 burning, above 1 burned out
          float u = (progress - ${FIRE_FRONT_SPAN.toFixed(2)} * (st.s - west) / span) / ${FIRE_BURN.toFixed(2)} + (big - 0.5) * 0.5;
          float lit = smoothstep(0.0, 0.07, u);
          float ablaze = smoothstep(${(1 - STILL_BURNING - 0.14).toFixed(2)}, ${(1 - STILL_BURNING + 0.14).toFixed(2)}, 0.5 + 0.8 * earthFbm(st * vec2(52.0, 30.0) + vec2(time * 0.12, -time * 0.2)));
          float out_ = smoothstep(0.55, 1.05, u) * (1.0 - ablaze); // burned out, except where a patch still flames
          float flick = 0.5 + 0.5 * sin(time * 15.0 + big * 30.0) * sin(time * 6.7 + fine * 12.0);
          vec3 flame = mix(vec3(${rgb(FIRE_COLOR)}), vec3(${rgb(FIRE_CORE)}), smoothstep(0.4, 0.95, 0.55 * fine + 0.3 * big + 0.3 * flick));
          flame = mix(flame, vec3(${rgb(FIRE_WHITE)}), (1.0 - smoothstep(0.0, 0.3, u)) * 0.85);
          float vein = smoothstep(0.66, 0.86, fine) * (0.45 + 0.55 * flick) * zone;
          vec3 scorch = mix(vec3(${SCORCH_RGB}), vec3(${rgb(FIRE_COLOR)}), vein);
          m.diffuse = mix(flame, scorch, out_); // drawn unlit (flat appearance): fire is its own light
          float scorchA = ${SCORCH_ALPHA.toFixed(2)} * (0.55 + 0.45 * big) + vein * 0.5;
          m.alpha = clamp(body * lit * mix(${FIRE_ALPHA.toFixed(2)} * (0.75 + 0.25 * flick), scorchA, out_), 0.0, 1.0);
          return m;
        }`,
    },
  })
}

// ctx: { scene, heightsAt, alive }; prep from prepareTiles('wildfire') in earth.js
export function wildfire(ctx, prep, ms, still) {
  const { scene, heightsAt, alive } = ctx
  const { tiles } = prep
  const xs = tiles.map((x) => x.c[0])
  const x0 = Math.min(...xs)
  const span = Math.max(...xs) - x0 || 1
  for (const x of tiles) x.start = FIRE_FRONT_SPAN * ((x.c[0] - x0) / span)
  const maxShare = Math.max(...tiles.map((x) => x.s)) || 1
  const tileDeg = Math.abs(tiles[0].t.ring[2][0] - tiles[0].t.ring[0][0])
  const { canvas, box } = paintMask(scene.canvas.ownerDocument, tiles.map((x) => ({ ring: x.t.ring, value: MASK_FLOOR + (1 - MASK_FLOOR) * clamp01(x.s / maxShare) })),
    { pxPerDeg: MASK_PX_PER_TILE / tileDeg, padDeg: MASK_PAD_TILES * tileDeg })
  const material = fireMaterial(canvas)
  material.uniforms.west = (x0 - box.west) / (box.east - box.west)
  material.uniforms.span = span / (box.east - box.west)
  const sheet = drapeSheet(scene, box, material)
  const emitters = [...tiles].sort((a, b) => b.s - a.s).slice(0, EMBER_EMITTERS)
  const embers = new Cesium.PointPrimitiveCollection()
  const smoke = new Cesium.PointPrimitiveCollection()
  if (!still) for (const col of [smoke, embers]) scene.primitives.add(col) // smoke under embers
  const live = []
  const puffs = []
  const frames = new Map()
  const frameOf = (x) => {
    if (!frames.has(x.i)) frames.set(x.i, Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(x.c[0], x.c[1], x.e ?? 0)))
    return frames.get(x.i)
  }
  heightsAt?.(tiles.map((x) => x.c)).then((h) => { // ride the real ground: the city is hundreds of metres above the ellipsoid
    if (!alive?.()) return
    tiles.forEach((x, i) => { x.e = h[i] })
    frames.clear()
  }).catch(() => {})
  const c = new Cesium.Color()
  const c2 = new Cesium.Color()
  const p3 = new Cesium.Cartesian3()
  let last = 0
  let seed = 1
  const rnd = () => hash01(seed++)
  const between = (r, [a, b]) => a + r * (b - a)
  const spawnEmber = (x) => {
    if (live.length >= EMBER_MAX) return
    const pt = embers.add({
      position: Cesium.Cartesian3.ZERO, pixelSize: between(rnd(), EMBER_PX), color: Cesium.Color.ORANGE, show: false,
      outlineColor: Cesium.Color.fromAlpha(FIRE_COLOR, 0.35), outlineWidth: 1, disableDepthTestDistance: Number.POSITIVE_INFINITY,
    })
    live.push({
      pt, x, age: 0, life: between(rnd(), EMBER_LIFE_S),
      ox: (rnd() - 0.5) * 320, oy: (rnd() - 0.5) * 320, vz: between(rnd(), EMBER_RISE_MPS),
      vx: EMBER_DRIFT_MPS * (0.5 + rnd()), vy: (rnd() - 0.5) * 8,
    })
  }
  const spawnSmoke = (x) => {
    if (puffs.length >= SMOKE_MAX) return
    const pt = smoke.add({ position: Cesium.Cartesian3.ZERO, pixelSize: between(rnd(), SMOKE_PX), color: SMOKE_DARK, show: false })
    puffs.push({
      pt, x, age: 0, life: between(rnd(), SMOKE_LIFE_S), size: pt.pixelSize,
      ox: (rnd() - 0.5) * 260, oy: (rnd() - 0.5) * 260, vz: between(rnd(), SMOKE_RISE_MPS), vx: EMBER_DRIFT_MPS * (0.8 + rnd()),
    })
  }
  // Run a particle list one step; place(e, k) sets the colour/size, returns nothing.
  const step = (list, col, dt, place) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i]
      e.age += dt
      if (e.age >= e.life) { col.remove(e.pt); list.splice(i, 1); continue }
      Cesium.Matrix4.multiplyByPoint(frameOf(e.x), Cesium.Cartesian3.fromElements(e.ox + e.vx * e.age, e.oy + (e.vy ?? 0) * e.age, RISE_FROM_M + e.vz * e.age, p3), p3)
      e.pt.position = p3
      e.pt.show = true
      place(e, e.age / e.life)
    }
  }
  const effect = {
    t0: performance.now(), ms, live: !still,
    update(now) {
      const p = clamp01((now - this.t0) / ms)
      const secs = (now - this.t0) / 1000
      material.uniforms.progress = still ? 2 : p
      material.uniforms.time = secs
      for (const x of tiles) x.burning = still || p >= x.start
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      if (still || !dt) return
      for (const x of emitters) {
        if (p < x.start) continue
        if (Math.random() < EMBER_RATE * dt) spawnEmber(x) // visual randomness only
        if (Math.random() < SMOKE_RATE * dt) spawnSmoke(x)
      }
      for (const x of tiles) if (x.burning && Math.random() < EMBER_TILE_RATE * dt) spawnEmber(x)
      step(live, embers, dt, (e, k) => {
        Cesium.Color.lerp(FIRE_WHITE, FIRE_COLOR, smooth(0, 0.6, k), c)
        c.alpha = 1 - smooth(0.55, 1, k)
        e.pt.color = c
        e.pt.outlineColor = Cesium.Color.fromAlpha(FIRE_COLOR, 0.35 * c.alpha, c2)
      })
      step(puffs, smoke, dt, (e, k) => {
        Cesium.Color.lerp(SMOKE_LIT, SMOKE_DARK, smooth(0, 0.5, k), c)
        c.alpha = SMOKE_ALPHA * smooth(0, 0.15, k) * (1 - smooth(0.5, 1, k))
        e.pt.color = c
        e.pt.pixelSize = e.size * (1 + 1.2 * k)
      })
    },
    dispose() {
      if (!scene.isDestroyed()) {
        scene.primitives.remove(sheet)
        for (const col of [smoke, embers]) if (!col.isDestroyed()) scene.primitives.remove(col)
      }
    },
  }
  return effect
}
