import * as Cesium from 'cesium'

// "Earth's turn": the worst case of each hazard played over the real 3D city, driven only by the real layers.
//   floods     water polygons rise to the polygon's real water surface (flood.json surface_m)
//   wildfire   a fire front sweeps west to east over the tiles with a wildfire share, then leaves them smouldering
//   quake      the camera shakes and ground waves cross the city (the whole city is in the zone); waves repeat while held
//   landslide  brown debris pours over the landslide tiles and keeps sliding
//   heat       shimmer and drifting haze over the whole view (heat is city-wide, ~28 km)
//   liquefaction has no residents in the zone in the data: nothing is drawn (the quake itself is `quake`).
//
// const fx = addEarthFx(viewer, data, ground)
//   ground: optional (lon, lat) => height in the scene's vertical frame; when omitted, heights come from the
//           scene's terrain provider (0 on the ellipsoid).
//   fx.play(h, { ms })  h: flood_coast | flood_river | landslide | wildfire | quake | heat (hot_days) | liquefaction.
//                       Resolves when the intro finishes (default 3000 ms); the effect then holds until clear().
//   fx.playAll({ ms })  every effect at once, for the finale.
//   fx.clear() / fx.destroy()  remove everything, restore the camera.

// Visual constants (colours, timings, sizes): none of them is a data value.
import { share, centroidOf, reducedMotion } from './earth/util'
import { prepareFlood, flood } from './earth/flood'
import { wildfire } from './earth/wildfire'
import { landslide } from './earth/landslide'
import { quake } from './earth/quake'
import { heat } from './earth/heat'
import { zoneHero, makeGrade, GRADES } from './earth/fxkit'

const DEFAULT_MS = 3000
export const EARTH_STAGE_HOLD_MS = 4600 // Earth's turn: how long the camera stays on each hazard after flying to it
export const HIT_COLOR = '#ef4444' // buildings in the zone of the hazard being played, today
const SAMPLE_LEVEL = 13 // terrain level the twin already samples buildings at

const FLOODS = ['flood_coast', 'flood_river']
const TILE_HAZARDS = ['wildfire', 'landslide']
const ALIASES = { hot_days: 'heat' }
const ORDER = ['flood_coast', 'flood_river', 'landslide', 'wildfire', 'quake', 'heat']

// Where the camera goes for a hazard's worst case: its hero spot (see zoneHero), close enough for flames, water and
// debris to read. Returns { points, opts } for flyToPoints, or null when the hazard has no zone.
const FOCUS_VIEW = {
  flood_coast: { heading: 62, pitch: -24, minRange: 1500 },
  flood_river: { heading: 30, pitch: -26, minRange: 1100 },
  landslide: { heading: 200, pitch: -24, minRange: 2100 },
  wildfire: { heading: 20, pitch: -20, minRange: 2300 },
}
export function zoneFocus(h, data, fp) {
  const hero = zoneHero(h, data, fp)
  return hero && FOCUS_VIEW[h] ? { points: hero.points, opts: FOCUS_VIEW[h] } : null
}

export function addEarthFx(viewer, data, ground) {
  const scene = viewer.scene
  const alive = () => !viewer.isDestroyed() && !scene.isDestroyed()
  const effects = new Map() // key -> { update(now, p), dispose(), live }
  const pending = new Set() // resolvers of play() promises still waiting
  let raf = 0
  let destroyed = false
  let grade = null // the shared colour grade of whichever hazard plays (earth/fxkit.js)
  let last = 0
  let t0 = 0

  // Heights in the scene's frame (the frame the buildings sit in): ground() when given, else terrain, else 0.
  async function heightsAt(points) {
    const out = new Float64Array(points.length)
    if (typeof ground === 'function') {
      points.forEach(([x, y], i) => { out[i] = ground(x, y) ?? 0 })
      return out
    }
    const terrain = scene.terrainProvider
    if (!terrain || terrain instanceof Cesium.EllipsoidTerrainProvider || !points.length) return out
    const carto = points.map(([x, y]) => Cesium.Cartographic.fromDegrees(x, y))
    try {
      await Cesium.sampleTerrain(terrain, SAMPLE_LEVEL, carto)
    } catch (e) {
      window.console.warn('Earth fx: terrain sampling failed, using 0 m ground', e)
      return out
    }
    carto.forEach((c, i) => { out[i] = Number.isFinite(c.height) ? c.height : 0 })
    return out
  }
  const hasTerrain = () => typeof ground === 'function' || (scene.terrainProvider && !(scene.terrainProvider instanceof Cesium.EllipsoidTerrainProvider))

  // One frame loop for everything live; requestRenderMode needs the explicit requestRender.
  function loop() {
    raf = 0
    if (!alive()) return
    const now = performance.now()
    grade?.update(last ? Math.min(0.1, (now - last) / 1000) : 0, (now - t0) / 1000)
    last = now
    const running = [...effects.values()].filter((e) => e.live) // finished effects stay (to be cleared), but stop ticking
    for (const e of running) e.update(now)
    scene.requestRender()
    if ([...effects.values()].some((e) => e.live)) raf = window.requestAnimationFrame(loop)
  }
  const kick = () => { if (!raf && alive()) raf = window.requestAnimationFrame(loop) }

  function register(key, effect) {
    effects.get(key)?.dispose()
    effects.set(key, effect)
    effect.update(effect.t0)
    kick()
  }

  // ---------------------------------------------------------------- wildfire / landslide tiles
  function prepareTiles(h) {
    const tiles = data.tiles.filter((t) => share(t, h) > 0).map((t) => ({ t, s: share(t, h), c: centroidOf(t.ring) }))
    if (!tiles.length) return null
    tiles.forEach((x, i) => { x.i = i; x.e = 0 })
    return { tiles }
  }

  const ctx = { viewer, scene, data, heightsAt, hasTerrain, alive }

  // ---------------------------------------------------------------- public
  // opts (all optional): { fp, levels, hidden, utopia } = the twin's buildings (decoded footprints), their level in
  // this hazard's zone, the ones hidden in the plan, and whether the plan is shown. Without them the effect still
  // plays on the ground.
  async function build(h, ms, still, opts) {
    if (FLOODS.includes(h)) {
      const prep = await prepareFlood(ctx, h)
      return prep && flood(ctx, prep, ms, still, { ...opts, h })
    }
    if (TILE_HAZARDS.includes(h)) {
      const prep = prepareTiles(h)
      return prep && (h === 'wildfire' ? wildfire(ctx, prep, ms, still, opts) : landslide(ctx, prep, ms, still, opts))
    }
    if (h === 'quake') return quake(ctx, ms, still)
    if (h === 'heat') return heat(ctx, ms, still)
    return null // liquefaction (0 residents in the zone) and anything unknown: nothing to draw
  }

  function play(h, { ms = DEFAULT_MS, ...opts } = {}) {
    const key = ALIASES[h] ?? h
    if (destroyed || !alive()) return Promise.resolve()
    effects.get(key)?.dispose()
    effects.delete(key)
    const still = reducedMotion()
    return new Promise((resolve) => {
      const done = () => { pending.delete(done); resolve() }
      pending.add(done)
      build(key, ms, still, opts).then((effect) => {
        if (!effect || destroyed || !alive() || !pending.has(done)) { effect?.dispose(); return done() }
        effect.t0 = performance.now()
        if (GRADES[key] && !opts.finale) { // the finale shows every hazard at once: no single hazard's grade
          grade ??= makeGrade(scene, still)
          grade.set(key)
          t0 = effect.t0
        }
        register(key, effect)
        if (still) return done()
        window.setTimeout(done, ms)
      }).catch((e) => {
        window.console.warn('Earth fx failed', key, e)
        done()
      })
    })
  }

  const playAll = ({ ms = DEFAULT_MS } = {}) => Promise.all(ORDER.map((h) => play(h, { ms }))).then(() => undefined)

  function clear() {
    for (const done of [...pending]) done()
    for (const e of effects.values()) e.dispose()
    effects.clear()
    grade?.remove()
    grade = null
    last = 0
    if (raf) window.cancelAnimationFrame(raf)
    raf = 0
    if (alive()) scene.requestRender()
  }

  function destroy() {
    clear()
    destroyed = true
  }

  return { play, playAll, clear, destroy, focus: (h, fp) => zoneFocus(ALIASES[h] ?? h, data, fp) }
}
