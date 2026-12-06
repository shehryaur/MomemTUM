import * as Cesium from 'cesium'

// "Earth's turn": the worst case of each hazard played over the real 3D city, driven only by the real layers.
//   floods     water polygons rise to the polygon's real water surface (flood.json surface_m)
//   wildfire   a fire front sweeps west to east over the tiles with a wildfire share, then leaves them charred
//   quake      the camera shakes and settles (the whole city is in the zone)
//   landslide  mud tints the landslide tiles, uphill first, staggered by share
//   heat       a warm haze over the whole view (heat is city-wide, ~28 km)
//   liquefaction has no residents in the zone in the data: nothing is drawn.
//
// const fx = addEarthFx(viewer, data, ground)
//   ground: optional (lon, lat) => height in the scene's vertical frame; when omitted, heights come from the
//           scene's terrain provider (0 on the ellipsoid).
//   fx.play(h, { ms })  h: flood_coast | flood_river | landslide | wildfire | quake | heat (hot_days) | liquefaction.
//                       Resolves when the intro finishes (default 3000 ms); the effect then holds until clear().
//   fx.playAll({ ms })  every effect at once, for the finale.
//   fx.clear() / fx.destroy()  remove everything, restore the camera.

// Visual constants (colours, timings, sizes): none of them is a data value.
import { share, hash01, centroidOf, reducedMotion } from './earth/util'
import { prepareFlood, flood } from './earth/flood'
import { wildfire } from './earth/wildfire'
import { landslide } from './earth/landslide'
import { quake } from './earth/quake'
import { heat } from './earth/heat'

const DEFAULT_MS = 3000
const SAMPLE_LEVEL = 13 // terrain level the twin already samples buildings at

const FLOODS = ['flood_coast', 'flood_river']
const TILE_HAZARDS = ['wildfire', 'landslide']
const ALIASES = { hot_days: 'heat' }
const ORDER = ['flood_coast', 'flood_river', 'landslide', 'wildfire', 'quake', 'heat']

export function addEarthFx(viewer, data, ground) {
  const scene = viewer.scene
  const alive = () => !viewer.isDestroyed() && !scene.isDestroyed()
  const effects = new Map() // key -> { update(now, p), dispose(), live }
  const pending = new Set() // resolvers of play() promises still waiting
  let raf = 0
  let destroyed = false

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
      console.warn('Earth fx: terrain sampling failed, using 0 m ground', e)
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
    const running = [...effects.values()].filter((e) => e.live) // finished effects stay (to be cleared), but stop ticking
    for (const e of running) e.update(now)
    scene.requestRender()
    if ([...effects.values()].some((e) => e.live)) raf = requestAnimationFrame(loop)
  }
  const kick = () => { if (!raf && alive()) raf = requestAnimationFrame(loop) }

  function register(key, effect) {
    effects.get(key)?.dispose()
    effects.set(key, effect)
    effect.update(effect.t0)
    kick()
  }

  // A primitive built asynchronously: wait (bounded) until it can take attribute updates.
  async function whenReady(prim, limitMs = 4000) {
    const t0 = performance.now()
    while (alive() && !prim.ready && performance.now() - t0 < limitMs) {
      scene.requestRender()
      await new Promise((r) => setTimeout(r, 60))
    }
    return alive() && prim.ready
  }

  const groundPrimitive = (instances) => scene.primitives.add(new Cesium.GroundPrimitive({
    geometryInstances: instances,
    appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true }),
    classificationType: Cesium.ClassificationType.BOTH, // drapes on terrain and on photoreal 3D tiles
    asynchronous: true,
    releaseGeometryInstances: false,
    allowPicking: false,
  }))
  const tileInstance = (t, id) => new Cesium.GeometryInstance({
    id,
    geometry: new Cesium.PolygonGeometry({ polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(t.ring.flat())) }),
    attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(Cesium.Color.TRANSPARENT) },
  })
  const setColor = (prim, id, color) => {
    const a = prim.getGeometryInstanceAttributes(id)
    if (a) a.color = Cesium.ColorGeometryInstanceAttribute.toValue(color)
  }

  // ---------------------------------------------------------------- wildfire / landslide tiles
  async function prepareTiles(h) {
    const tiles = data.tiles.filter((t) => share(t, h) > 0).map((t) => ({ t, s: share(t, h), c: centroidOf(t.ring) }))
    if (!tiles.length) return null
    const elev = h === 'landslide' ? await heightsAt(tiles.map((x) => x.c)) : null
    if (!alive()) return null
    const prim = groundPrimitive(tiles.map((x, i) => tileInstance(x.t, `${h}:${i}`)))
    if (!(await whenReady(prim))) {
      if (alive()) scene.primitives.remove(prim)
      return null
    }
    tiles.forEach((x, i) => { x.i = i; x.e = elev ? elev[i] : 0; x.phase = hash01(i) * Math.PI * 2 })
    return { tiles, prim }
  }

  const ctx = { viewer, scene, data, heightsAt, hasTerrain, alive, whenReady, groundPrimitive, tileInstance, setColor }

  // ---------------------------------------------------------------- public
  async function build(h, ms, still) {
    if (FLOODS.includes(h)) {
      const prep = await prepareFlood(ctx, h)
      return prep && flood(ctx, prep, ms, still)
    }
    if (TILE_HAZARDS.includes(h)) {
      const prep = await prepareTiles(h)
      return prep && (h === 'wildfire' ? wildfire(ctx, prep, ms, still) : landslide(ctx, prep, ms, still))
    }
    if (h === 'quake') return quake(ctx, ms, still)
    if (h === 'heat') return heat(ctx, ms, still)
    return null // liquefaction (0 residents in the zone) and anything unknown: nothing to draw
  }

  function play(h, { ms = DEFAULT_MS } = {}) {
    const key = ALIASES[h] ?? h
    if (destroyed || !alive()) return Promise.resolve()
    effects.get(key)?.dispose()
    effects.delete(key)
    const still = reducedMotion()
    return new Promise((resolve) => {
      const done = () => { pending.delete(done); resolve() }
      pending.add(done)
      build(key, ms, still).then((effect) => {
        if (!effect || destroyed || !alive() || !pending.has(done)) { effect?.dispose(); return done() }
        effect.t0 = performance.now()
        register(key, effect)
        if (still) return done()
        setTimeout(done, ms)
      }).catch((e) => {
        console.warn('Earth fx failed', key, e)
        done()
      })
    })
  }

  const playAll = ({ ms = DEFAULT_MS } = {}) => Promise.all(ORDER.map((h) => play(h, { ms }))).then(() => undefined)

  function clear() {
    for (const done of [...pending]) done()
    for (const e of effects.values()) e.dispose()
    effects.clear()
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    if (alive()) scene.requestRender()
  }

  function destroy() {
    clear()
    destroyed = true
  }

  return { play, playAll, clear, destroy }
}
