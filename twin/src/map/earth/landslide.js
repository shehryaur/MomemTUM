import * as Cesium from 'cesium'
import { clamp01, smooth, hash01 } from './util'

// Landslide: mud flows downslope over the landslide tiles, uphill first, staggered by share.
// Mud pulses run downhill through the tiles and dust puffs rise off the steepest ones.
const MUD_COLOR = Cesium.Color.fromCssColorString('#5a3516')
const MUD_WET = Cesium.Color.fromCssColorString('#8a5a2b') // lighter, wetter mud on the moving pulse
const DUST_COLOR = Cesium.Color.fromCssColorString('#c9a679')
const MUD_STAGGER = 0.62
const MUD_BASE_ALPHA = 0.42 // every tile at least this visible, so the zone reads from the home view
const MUD_SHARE_ALPHA = 0.4
const PULSE_SPEED = 0.9 // pulses per second moving downhill
const PULSE_SPAN = 1.6 // pulse phase spread across the whole zone, in cycles
const PULSE_DEPTH = 0.38
const SLOPE_NEIGHBOURS = 7 // nearest tiles used to fit the local slope
const DUST_EMITTERS = 10 // steepest tiles keep puffing
const DUST_MAX = 90
const DUST_LIFE_S = [1.8, 3.6]
const DUST_RISE_MPS = [10, 26]
const DUST_DRIFT_MPS = 14 // downslope
const DUST_SIZE_PX = [6, 26]
const M_PER_DEG = 111320

// Local slope per tile from a plane fit over its nearest tiles: x.dir = unit downhill (east, north), x.slope = rise/run.
function fitSlopes(tiles) {
  const lat0 = tiles.reduce((s, x) => s + x.c[1], 0) / tiles.length
  const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180)
  const ky = M_PER_DEG
  for (const x of tiles) {
    const near = tiles
      .map((y) => ({ y, dx: (y.c[0] - x.c[0]) * kx, dy: (y.c[1] - x.c[1]) * ky }))
      .sort((a, b) => a.dx * a.dx + a.dy * a.dy - (b.dx * b.dx + b.dy * b.dy))
      .slice(1, SLOPE_NEIGHBOURS + 1)
    let sxx = 0, sxy = 0, syy = 0, sxe = 0, sye = 0
    for (const { y, dx, dy } of near) {
      const de = y.e - x.e
      sxx += dx * dx; sxy += dx * dy; syy += dy * dy; sxe += dx * de; sye += dy * de
    }
    const det = sxx * syy - sxy * sxy
    const a = det > 1e-6 ? (sxe * syy - sye * sxy) / det : 0
    const b = det > 1e-6 ? (sye * sxx - sxe * sxy) / det : 0
    const g = Math.hypot(a, b)
    x.slope = g
    x.dir = g > 1e-9 ? [-a / g, -b / g] : [0, 0]
  }
}

// ctx: { scene, setColor }; prep from prepareTiles(ctx, 'landslide') in earth.js
export function landslide(ctx, prep, ms, still) {
  const { scene, setColor } = ctx
  const { tiles, prim } = prep
  // uphill tiles go first, so the mud front moves downslope (no terrain: biggest share first)
  const order = [...tiles].sort((a, b) => (a.e === b.e ? b.s - a.s : b.e - a.e))
  order.forEach((x, k) => {
    x.start = MUD_STAGGER * (k / Math.max(1, order.length - 1))
    x.rank = k / Math.max(1, order.length - 1)
  })
  fitSlopes(tiles)
  // steep, high-share tiles throw the dust (no terrain: slope is 0 everywhere, so share decides)
  const emitters = [...tiles].sort((a, b) => b.s * (1 + 40 * b.slope) - a.s * (1 + 40 * a.slope)).slice(0, DUST_EMITTERS)

  const dust = new Cesium.PointPrimitiveCollection()
  scene.primitives.add(dust)
  const live = []
  const frames = new Map()
  const frameOf = (x) => {
    if (!frames.has(x.i)) frames.set(x.i, Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(x.c[0], x.c[1], x.e)))
    return frames.get(x.i)
  }
  const c = new Cesium.Color()
  const p3 = new Cesium.Cartesian3()
  let last = 0
  let seed = 1
  const spawn = (x) => {
    if (live.length >= DUST_MAX) return
    const r = () => hash01(seed++)
    const pt = dust.add({ position: Cesium.Cartesian3.ZERO, pixelSize: DUST_SIZE_PX[0], color: DUST_COLOR, show: false })
    const dir = x.dir[0] || x.dir[1] ? x.dir : [Math.cos(r() * 6.283), Math.sin(r() * 6.283)]
    live.push({
      pt, x, age: 0, life: DUST_LIFE_S[0] + r() * (DUST_LIFE_S[1] - DUST_LIFE_S[0]),
      ox: (r() - 0.5) * 260, oy: (r() - 0.5) * 260,
      vz: DUST_RISE_MPS[0] + r() * (DUST_RISE_MPS[1] - DUST_RISE_MPS[0]),
      vx: dir[0] * DUST_DRIFT_MPS * (0.5 + r()), vy: dir[1] * DUST_DRIFT_MPS * (0.5 + r()),
      size: DUST_SIZE_PX[1] * (0.6 + 0.4 * r()),
    })
  }

  return {
    t0: performance.now(), ms, live: !still,
    update(now) {
      const p = clamp01((now - this.t0) / ms)
      const secs = (now - this.t0) / 1000
      for (const x of tiles) {
        const u = still ? 1 : smooth(0, 1 - MUD_STAGGER, p - x.start)
        if (u <= 0) { if (x.shown !== 0) { setColor(prim, `landslide:${x.i}`, Cesium.Color.TRANSPARENT); x.shown = 0 } continue }
        // a wet pulse travels downhill through the tiles (uphill rank first), so the mud visibly moves
        const wave = still ? 0 : Math.sin((secs * PULSE_SPEED - x.rank * PULSE_SPAN) * 2 * Math.PI + x.phase * 0.3)
        const pulse = clamp01(0.5 + 0.5 * wave)
        Cesium.Color.lerp(MUD_COLOR, MUD_WET, PULSE_DEPTH * pulse, c)
        c.alpha = clamp01((MUD_BASE_ALPHA + MUD_SHARE_ALPHA * x.s + 0.12 * pulse) * u)
        setColor(prim, `landslide:${x.i}`, c)
        x.shown = 1
      }
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      if (still || !dt) return
      for (const x of emitters) {
        if (p >= x.start + 0.1 && Math.random() < 7 * dt) spawn(x) // visual randomness only
      }
      for (let i = live.length - 1; i >= 0; i--) {
        const e = live[i]
        e.age += dt
        if (e.age >= e.life) { dust.remove(e.pt); live.splice(i, 1); continue }
        const k = e.age / e.life
        Cesium.Matrix4.multiplyByPoint(frameOf(e.x), Cesium.Cartesian3.fromElements(e.ox + e.vx * e.age, e.oy + e.vy * e.age, e.vz * e.age, p3), p3)
        e.pt.position = p3
        e.pt.show = true
        e.pt.pixelSize = DUST_SIZE_PX[0] + (e.size - DUST_SIZE_PX[0]) * smooth(0, 1, k)
        Cesium.Color.clone(DUST_COLOR, c)
        c.alpha = 0.7 * smooth(0, 0.15, k) * (1 - smooth(0.4, 1, k))
        e.pt.color = c
      }
    },
    dispose() {
      if (!scene.isDestroyed()) { scene.primitives.remove(prim); scene.primitives.remove(dust) }
    },
  }
}
