import * as Cesium from 'cesium'
import { clamp01, smooth, hash01 } from './util'

// Wildfire: a fire front sweeps west to east over the wildfire tiles with a bright flickering glow,
// embers and glowing smoke rise off it, and the burned tiles are left charred. Visual-only constants.
const FIRE_FRONT_SPAN = 0.7 // share of the intro the front needs to cross the zone; each tile then burns for the rest
const FIRE_BURN = 0.3
const FIRE_COLOR = Cesium.Color.fromCssColorString('#ff4a05')
const FIRE_CORE = Cesium.Color.fromCssColorString('#ffd24a')
const FIRE_WHITE = Cesium.Color.fromCssColorString('#fff1b0') // the leading edge of the front, hottest
const CHAR_COLOR = Cesium.Color.fromCssColorString('#120c09')
const FIRE_ALPHA = [0.72, 0.9] // burning tile alpha, by [lowest, highest] share
const CHAR_ALPHA = [0.5, 0.82] // charred tile alpha, by [lowest, highest] share
const GLOW_PX = [46, 84] // glow halo size above a burning tile, by share
const GLOW_HEIGHT_M = 25
const EMBER_EMITTERS = 14 // biggest-share tiles keep throwing embers
const EMBER_MAX = 420
const EMBER_LIFE_S = [1.8, 3.8]
const EMBER_RISE_MPS = [40, 95]
const EMBER_DRIFT_MPS = 16 // eastward, with the front
const EMBER_PX = [9, 18]
const EMBER_RATE = 26 // embers per second per emitter tile
const EMBER_TILE_RATE = 1.8 // embers per second per burning tile
const SMOKE_MAX = 160
const SMOKE_LIFE_S = [2.6, 4.8]
const SMOKE_RISE_MPS = [18, 40]
const SMOKE_PX = [26, 60]
const SMOKE_RATE = 6 // smoke puffs per second per emitter tile
const SMOKE_ALPHA = 0.5
const SMOKE_LIT = Cesium.Color.fromCssColorString('#ff7a1c') // glowing from below
const SMOKE_DARK = Cesium.Color.fromCssColorString('#2a2522')

// ctx: { scene, setColor, heightsAt, alive }; prep from prepareTiles(ctx, 'wildfire') in earth.js
export function wildfire(ctx, prep, ms, still) {
  const { scene, setColor, heightsAt, alive } = ctx
  const { tiles, prim } = prep
  const xs = tiles.map((x) => x.c[0])
  const x0 = Math.min(...xs)
  const span = Math.max(...xs) - x0 || 1
  for (const x of tiles) x.start = FIRE_FRONT_SPAN * ((x.c[0] - x0) / span)
  const maxShare = Math.max(...tiles.map((x) => x.s)) || 1
  const emitters = [...tiles].sort((a, b) => b.s - a.s).slice(0, EMBER_EMITTERS)
  const embers = new Cesium.PointPrimitiveCollection()
  const smoke = new Cesium.PointPrimitiveCollection()
  const glows = new Cesium.PointPrimitiveCollection()
  if (!still) for (const col of [smoke, glows, embers]) scene.primitives.add(col) // smoke under glow under embers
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
      outlineColor: Cesium.Color.fromAlpha(FIRE_COLOR, 0.35), outlineWidth: 3, disableDepthTestDistance: Number.POSITIVE_INFINITY,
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
      Cesium.Matrix4.multiplyByPoint(frameOf(e.x), Cesium.Cartesian3.fromElements(e.ox + e.vx * e.age, e.oy + (e.vy ?? 0) * e.age, GLOW_HEIGHT_M + e.vz * e.age, p3), p3)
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
      for (const x of tiles) {
        const u = still ? 1 : (p - x.start) / FIRE_BURN
        if (u <= 0) { if (x.shown !== 0) { setColor(prim, `wildfire:${x.i}`, Cesium.Color.TRANSPARENT); x.shown = 0 } continue }
        const sh = clamp01(x.s / maxShare)
        if (u >= 1) {
          if (x.shown === 2) continue
          if (x.glow) { glows.remove(x.glow); x.glow = null }
          Cesium.Color.clone(CHAR_COLOR, c)
          c.alpha = Cesium.Math.lerp(CHAR_ALPHA[0], CHAR_ALPHA[1], sh)
          setColor(prim, `wildfire:${x.i}`, c)
          x.shown = 2
          continue
        }
        const char = smooth(0.5, 1, u)
        const flick = 0.5 + 0.5 * Math.sin(secs * 17 + x.phase) * Math.sin(secs * 7.3 + x.phase * 2)
        const edge = 1 - smooth(0, 0.25, u) // freshly ignited: white-hot front edge
        Cesium.Color.lerp(FIRE_COLOR, FIRE_CORE, 0.25 + 0.6 * flick, c)
        Cesium.Color.lerp(c, FIRE_WHITE, edge * 0.8, c)
        Cesium.Color.lerp(c, CHAR_COLOR, char, c)
        c.alpha = Cesium.Math.lerp(Cesium.Math.lerp(FIRE_ALPHA[0], FIRE_ALPHA[1], sh), Cesium.Math.lerp(CHAR_ALPHA[0], CHAR_ALPHA[1], sh), char) * smooth(0, 0.08, u)
        setColor(prim, `wildfire:${x.i}`, c)
        x.shown = 1
        if (!x.glow) {
          x.glow = glows.add({
            position: Cesium.Matrix4.multiplyByPoint(frameOf(x), Cesium.Cartesian3.fromElements(0, 0, GLOW_HEIGHT_M, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
            pixelSize: Cesium.Math.lerp(GLOW_PX[0], GLOW_PX[1], sh), color: FIRE_COLOR, disableDepthTestDistance: Number.POSITIVE_INFINITY,
          })
        } else if (x.e !== x.glowE) { // ground heights arrived after the glow was placed
          x.glow.position = Cesium.Matrix4.multiplyByPoint(frameOf(x), Cesium.Cartesian3.fromElements(0, 0, GLOW_HEIGHT_M, p3), p3)
        }
        x.glowE = x.e
        Cesium.Color.lerp(FIRE_COLOR, FIRE_CORE, 0.3 + 0.6 * flick, c2)
        c2.alpha = (0.3 + 0.4 * flick) * (1 - char) * (0.6 + 0.4 * sh)
        x.glow.color = c2
        x.glow.pixelSize = Cesium.Math.lerp(GLOW_PX[0], GLOW_PX[1], sh) * (0.85 + 0.3 * flick)
      }
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      if (still || !dt) return
      for (const x of emitters) {
        if (p < x.start) continue
        if (Math.random() < EMBER_RATE * dt) spawnEmber(x) // visual randomness only
        if (Math.random() < SMOKE_RATE * dt) spawnSmoke(x)
      }
      for (const x of tiles) if (x.shown === 1 && Math.random() < EMBER_TILE_RATE * dt) spawnEmber(x)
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
        scene.primitives.remove(prim)
        for (const col of [smoke, glows, embers]) if (!col.isDestroyed()) scene.primitives.remove(col)
      }
    },
  }
  return effect
}
