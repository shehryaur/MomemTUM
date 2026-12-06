import * as Cesium from 'cesium'
import { LEVELS } from './buildings'

const FLOODS = new Set(['flood_coast', 'flood_river'])
const TILE_ZONES = new Set(['landslide', 'wildfire', 'liquefaction'])

function bbox(ring) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of ring) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

function inRing(x, y, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const share = (t, h) => t.in_zone?.[h]?.share ?? 0

function ground(instances) {
  return new Cesium.GroundPrimitive({
    geometryInstances: instances,
    appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true }),
    classificationType: Cesium.ClassificationType.BOTH, // drapes on terrain and on photoreal 3D tiles
    asynchronous: true,
  })
}

function polygonInstance(ring, color, id) {
  return new Cesium.GeometryInstance({
    id,
    geometry: new Cesium.PolygonGeometry({ polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(ring.flat())) }),
    attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(color) },
  })
}

// The drawable zone of one hazard, or null when the data has none (liquefaction: no tile in zone).
//  floods:            the worst-case flood polygons of that hazard
//  landslide/wildfire: tiles with zone_share > 0, opacity weighted by share
//  hot_days:          a light tint over the whole city boundary (city-wide at ~28 km)
export function zoneLayer(hazard, data, hex, faint = false) {
  const color = Cesium.Color.fromCssColorString(hex)
  const k = faint ? 0.3 : 1 // plan view: a very light fill, so the still-exposed buildings carry the colour
  if (FLOODS.has(hazard)) {
    const polys = data.flood.polygons.filter((p) => p.hazard === hazard)
    return polys.length ? ground(polys.map((p) => polygonInstance(p.ring, color.withAlpha(0.6 * k)))) : null
  }
  if (TILE_ZONES.has(hazard)) {
    const tiles = data.tiles.filter((t) => share(t, hazard) > 0)
    return tiles.length
      ? ground(tiles.map((t) => polygonInstance(t.ring, color.withAlpha((0.06 + 0.32 * share(t, hazard)) * k), `tile:${t.id}`)))
      : null
  }
  if (hazard === 'hot_days') {
    const instances = []
    for (const f of data.boundary.features ?? []) {
      const g = f.geometry
      const polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : []
      for (const [outer, ...holes] of polys) {
        instances.push(new Cesium.GeometryInstance({
          geometry: new Cesium.PolygonGeometry({
            polygonHierarchy: new Cesium.PolygonHierarchy(
              Cesium.Cartesian3.fromDegreesArray(outer.flat()),
              holes.map((h) => new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(h.flat()))),
            ),
          }),
          attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(color.withAlpha(0.1 * (faint ? 0.6 : 1))) },
        }))
      }
    }
    return instances.length ? ground(instances) : null
  }
  return null
}

// Highest zone weight under each building centroid (bbox grid, then point-in-ring when the zone has a ring).
function weights(zones, fp) {
  const CELL = 0.01
  const grid = new Map()
  for (const z of zones) {
    const [x0, y0, x1, y1] = z.box
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) {
      for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
        const key = `${gx},${gy}`
        if (!grid.has(key)) grid.set(key, [])
        grid.get(key).push(z)
      }
    }
  }
  const out = new Float32Array(fp.lon.length)
  for (let i = 0; i < out.length; i++) {
    const x = fp.lon[i]
    const y = fp.lat[i]
    for (const z of grid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []) {
      const [x0, y0, x1, y1] = z.box
      if (x < x0 || x > x1 || y < y0 || y > y1 || z.w <= out[i]) continue
      if (!z.ring || inRing(x, y, z.ring)) out[i] = z.w
    }
  }
  return out
}

// Per-building tint level for a hazard: full weight inside a flood polygon,
// share-weighted for tile zones (landslide/wildfire have tile shares, not polygons). null = no tint.
export function buildingLevels(hazard, data, fp) {
  let zones
  if (FLOODS.has(hazard)) {
    zones = data.flood.polygons.filter((p) => p.hazard === hazard).map((p) => ({ box: bbox(p.ring), ring: p.ring, w: 1 }))
  } else if (TILE_ZONES.has(hazard)) {
    zones = data.tiles.filter((t) => share(t, hazard) > 0).map((t) => ({ box: bbox(t.ring), ring: t.ring, w: share(t, hazard) }))
  } else return null
  if (!zones.length) return null
  const w = weights(zones, fp)
  return Uint8Array.from(w, (x) => (x > 0 ? Math.max(1, Math.round(x * LEVELS)) : 0))
}

// 1 for every building whose centroid lies in one of `tiles` but in none of `except`.
export function tileMask(tiles, fp, except = []) {
  const zone = (list) => weights(list.map((t) => ({ box: bbox(t.ring), ring: t.ring, w: 1 })), fp)
  const inside = zone(tiles)
  const out = except.length ? zone(except) : null
  return Uint8Array.from(inside, (x, i) => (x > 0 && !(out && out[i] > 0) ? 1 : 0))
}

// Several hazards at once: each building takes its strongest level; which = index of that hazard.
export function combineLevels(levelsList) {
  const present = levelsList.filter(Boolean)
  if (!present.length) return { levels: null, which: null }
  const n = present[0].length
  const levels = new Uint8Array(n)
  const which = new Uint8Array(n)
  levelsList.forEach((lv, k) => {
    if (!lv) return
    for (let i = 0; i < n; i++) if (lv[i] > levels[i]) { levels[i] = lv[i]; which[i] = k }
  })
  return { levels, which }
}

// Points that frame a hazard's zone, for the camera.
export function zonePoints(hazard, data) {
  if (FLOODS.has(hazard)) return data.flood.polygons.filter((p) => p.hazard === hazard).flatMap((p) => p.ring)
  if (TILE_ZONES.has(hazard)) {
    const tiles = data.tiles.filter((t) => share(t, hazard) >= 0.5)
    return (tiles.length ? tiles : data.tiles.filter((t) => share(t, hazard) > 0)).map((t) => t.centroid)
  }
  return []
}
