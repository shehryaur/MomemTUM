import * as Cesium from 'cesium'
import { HAS_PHOTOREAL } from './base'

// Drone splats placed in the 3D city: the Gaussian-splat 3D Tiles assets in Cesium ion (one per kept drone shot,
// listed in public/splats/index.json as `ion_asset`), stood up at each shot's hand-set spot.
// The splats carry no geo-reference: place, heading and size are set by hand (assumption, see index.json).
// Needs the Cesium ion token (the same one Photoreal uses); without it the gallery keeps its own viewer.
//
// const city = addCitySplats(viewer)
//   city.ready        Promise<boolean>: false when there is no token or no ion splat
//   city.show(id)     load (once) and show that shot's splat, hide the others; resolves to the tileset or null
//   city.focus(id)    show it and fly the camera to it
//   city.hideAll() / city.destroy()   hide the splats and give the twin's layers back

const INDEX = `${import.meta.env.BASE_URL}splats/index.json`
const SIZE_M = 260 // radius the splat is drawn at in the city: a picture scale (assumption)
const LIFT_M = 2 // keep the splat's floor just above the ground

// Off: shot12 did not read as a splat in the city (unverified at 09:40), so every shot uses the keyless iframe viewer.
// Set to HAS_PHOTOREAL to bring the in-city splats back.
export const CITY_SPLATS = false && HAS_PHOTOREAL

export function addCitySplats(viewer) {
  const scene = viewer.scene
  const loaded = new Map() // id -> Promise<tileset|null>
  let spots = []
  let destroyed = false

  const ready = (CITY_SPLATS ? window.fetch(INDEX).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null))
    .then((idx) => {
      spots = (idx?.spots ?? []).filter((s) => Number.isFinite(s.ion_asset) && Number.isFinite(s.lon) && Number.isFinite(s.lat))
      return spots.length > 0
    })
    .catch(() => false)

  async function groundAt(lon, lat) {
    const carto = Cesium.Cartographic.fromDegrees(lon, lat)
    try {
      const [c] = await Cesium.sampleTerrainMostDetailed(scene.terrainProvider, [carto])
      if (Number.isFinite(c?.height)) return c.height
    } catch { /* ellipsoid terrain or no terrain: fall through */ }
    return scene.globe.getHeight(carto) ?? 0
  }

  // The tiler keeps the splat in its own local frame (Y up, as published). Move its centre to the spot,
  // turn Y-up into the spot's east-north-up frame, apply the hand-set heading and the picture scale.
  function place(tileset, spot, ground) {
    const local = tileset.boundingSphere.center
    const onEarth = Cesium.Cartesian3.magnitude(local) > 1e6
    const toLocal = onEarth
      ? Cesium.Matrix4.inverse(Cesium.Transforms.eastNorthUpToFixedFrame(local), new Cesium.Matrix4())
      : Cesium.Matrix4.fromTranslation(Cesium.Cartesian3.negate(local, new Cesium.Cartesian3()))
    const yUpToZUp = Cesium.Matrix4.fromRotation(Cesium.Matrix3.fromRotationX(onEarth ? 0 : Cesium.Math.PI_OVER_TWO))
    const heading = Cesium.Matrix4.fromRotation(Cesium.Matrix3.fromRotationZ(Cesium.Math.toRadians(-(spot.ion_heading ?? 0))))
    const scale = Cesium.Matrix4.fromUniformScale((spot.ion_size_m ?? SIZE_M) / tileset.boundingSphere.radius)
    const at = Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(spot.lon, spot.lat, ground + LIFT_M))
    const m = new Cesium.Matrix4()
    Cesium.Matrix4.multiply(at, heading, m)
    Cesium.Matrix4.multiply(m, scale, m)
    Cesium.Matrix4.multiply(m, yUpToZUp, m)
    Cesium.Matrix4.multiply(m, toLocal, m)
    tileset.modelMatrix = m
  }

  function load(spot) {
    if (!loaded.has(spot.id)) {
      loaded.set(spot.id, (async () => {
        try {
          const tileset = await Cesium.Cesium3DTileset.fromIonAssetId(spot.ion_asset)
          if (destroyed || viewer.isDestroyed()) { tileset.destroy(); return null }
          tileset.show = false
          ownTilesets.add(tileset)
          scene.primitives.add(tileset)
          place(tileset, spot, await groundAt(spot.lon, spot.lat))
          return tileset
        } catch (e) {
          window.console.warn('City splat failed to load', spot.id, e)
          return null
        }
      })())
    }
    return loaded.get(spot.id)
  }

  // While a splat is shown, the twin's own layers (buildings, zones, photoreal mesh) are hidden so they cannot bury it.
  let hidden = null // primitives this module hid, to give back
  function isolate(keep) {
    if (hidden) return
    hidden = []
    const prims = scene.primitives
    for (let i = 0; i < prims.length; i++) {
      const p = prims.get(i)
      if (p !== keep && p.show && ![...ownTilesets].includes(p)) { p.show = false; hidden.push(p) }
    }
  }
  function restore() {
    for (const p of hidden ?? []) if (!p.isDestroyed?.()) p.show = true
    hidden = null
  }
  const ownTilesets = new Set()

  async function hideAll() {
    for (const p of loaded.values()) { const t = await p; if (t && !t.isDestroyed()) t.show = false }
    restore()
    if (!viewer.isDestroyed()) scene.requestRender()
  }

  async function show(id) {
    if (!(await ready)) return null
    const spot = spots.find((s) => s.id === id)
    if (!spot) return null
    await hideAll()
    const t = await load(spot)
    if (t && !t.isDestroyed()) { isolate(t); t.show = true; scene.requestRender() }
    return t
  }

  // Show the splat and fly the camera to it from the given side (heading, pitch in degrees).
  async function focus(id, { heading = 0, pitch = -35, range = 2.6, duration = 3 } = {}) {
    const t = await show(id)
    if (!t || viewer.isDestroyed()) return null
    const bs = t.boundingSphere
    await new Promise((resolve) => viewer.camera.flyToBoundingSphere(bs, {
      offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(heading), Cesium.Math.toRadians(pitch), bs.radius * range),
      duration, complete: resolve, cancel: resolve,
    }))
    return t
  }

  function destroy() {
    destroyed = true
    restore()
    for (const p of loaded.values()) p.then((t) => { if (t && !t.isDestroyed() && !viewer.isDestroyed()) scene.primitives.remove(t) })
    loaded.clear()
  }

  return { ready, show, focus, hideAll, destroy, spots: () => spots }
}
