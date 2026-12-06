import * as Cesium from 'cesium'

const BATCH = 6000
const BASE = Cesium.Color.fromCssColorString('#ece5da') // warm plaster, reads as Valparaíso under a low sun
// Valparaíso's weathered plaster, concrete and faded paint: mostly warm greys and creams, a few dusty terracotta,
// ochre and faded-blue walls; each building gets one tone, picked by a hash of its index
// (a look, not data). Hazard tints lerp from this colour.
const PALETTE = ['#d9d2c5', '#cfc7b8', '#e3ddd1', '#bfb8ab', '#c9c3b9', '#d6cdbd', '#b8b2a8', '#ddd5c6', '#c8a58e', '#b9a17e', '#9fb0ba', '#c4ad98', '#a9a49b', '#d1c3a8']
  .map((h) => Cesium.Color.fromCssColorString(h))
const baseOf = (i) => PALETTE[((i * 2654435761) >>> 0) % PALETTE.length] ?? BASE
const SINK_M = 6 // footprints start a little under the sampled ground so slopes don't show a gap

// Decode the compact layer into degree rings plus one centroid per building.
export function decodeBuildings(b) {
  const [ox, oy] = b.origin
  const k = 1 / b.scale
  const rings = new Array(b.rings.length)
  const lon = new Float64Array(b.rings.length)
  const lat = new Float64Array(b.rings.length)
  for (let i = 0; i < b.rings.length; i++) {
    const r = b.rings[i]
    const pts = new Float64Array(r.length)
    let sx = 0
    let sy = 0
    for (let j = 0; j < r.length; j += 2) {
      pts[j] = ox + r[j] * k
      pts[j + 1] = oy + r[j + 1] * k
      sx += pts[j]
      sy += pts[j + 1]
    }
    rings[i] = pts
    lon[i] = sx / (r.length / 2 || 1)
    lat[i] = sy / (r.length / 2 || 1)
  }
  return { rings, lon, lat, h: b.h }
}

// Ground height under each centroid, sampled once at a fixed terrain level (about 20 m cells).
export async function sampleGround(terrain, fp) {
  const pts = Array.from(fp.lon, (x, i) => Cesium.Cartographic.fromDegrees(x, fp.lat[i]))
  await Cesium.sampleTerrain(terrain, 13, pts)
  const ground = new Float64Array(pts.length)
  let missing = 0
  for (let i = 0; i < pts.length; i++) {
    const h = pts[i].height
    const ok = Number.isFinite(h) && h > -100 && h < 5000
    if (!ok) missing++
    ground[i] = ok ? h : 0
  }
  if (missing) console.warn(`terrain: no ground height for ${missing} of ${pts.length} buildings; drawn at 0 m`)
  return ground
}

export function addBuildings(scene, fp, ground) {
  const collection = new Cesium.PrimitiveCollection()
  const batches = []
  for (let start = 0; start < fp.rings.length; start += BATCH) {
    const instances = []
    for (let i = start; i < Math.min(start + BATCH, fp.rings.length); i++) {
      const pts = fp.rings[i]
      if (pts.length < 6) continue
      const g = ground ? ground[i] : 0
      instances.push(new Cesium.GeometryInstance({
        id: i,
        geometry: new Cesium.PolygonGeometry({
          polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(Array.from(pts))),
          height: ground ? g - SINK_M : 0,
          extrudedHeight: g + fp.h[i],
          vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT,
        }),
        attributes: {
          color: Cesium.ColorGeometryInstanceAttribute.fromColor(baseOf(i)),
          show: new Cesium.ShowGeometryInstanceAttribute(true),
        },
      }))
    }
    batches.push(collection.add(new Cesium.Primitive({
      geometryInstances: instances,
      appearance: new Cesium.PerInstanceColorAppearance({ translucent: false, closed: true }),
      asynchronous: true,
      allowPicking: false,
      releaseGeometryInstances: true,
    })))
  }
  scene.primitives.add(collection)
  const tint = new Uint8Array(fp.rings.length) // current tint level per building, 0 = base
  const hidden = new Uint8Array(fp.rings.length)
  return { collection, batches, tint, hidden, ready: () => batches.every((p) => p.ready) }
}

// Recolour buildings: levels[i] 0 = base, 1..LEVELS = weight toward hexes[which[i]]. Only changed ones are touched.
export const LEVELS = 8
export function tintBuildings(bld, levels, which, hexes) {
  const targets = (hexes ?? []).map((h) => Cesium.Color.fromCssColorString(h ?? '#ffffff'))
  const c = new Cesium.Color()
  for (let i = 0; i < bld.tint.length; i++) {
    const lv = levels ? levels[i] : 0
    const k = which ? which[i] : 0
    const code = lv ? lv * 16 + k : 0
    if (code === bld.tint[i]) continue
    const attrs = bld.batches[Math.floor(i / BATCH)]?.getGeometryInstanceAttributes(i)
    if (!attrs) continue
    Cesium.Color.lerp(baseOf(i), targets[k] ?? baseOf(i), lv ? 0.3 + 0.6 * (lv / LEVELS) : 0, c)
    attrs.color = Cesium.ColorGeometryInstanceAttribute.toValue(c)
    bld.tint[i] = code
  }
}

// Hide the buildings flagged in mask (vacated tiles in the plan); show the rest.
export function hideBuildings(bld, mask) {
  for (let i = 0; i < bld.hidden.length; i++) {
    const hide = mask ? mask[i] : 0
    if (hide === bld.hidden[i]) continue
    const attrs = bld.batches[Math.floor(i / BATCH)]?.getGeometryInstanceAttributes(i)
    if (!attrs) continue
    attrs.show = Cesium.ShowGeometryInstanceAttribute.toValue(!hide)
    bld.hidden[i] = hide
  }
}
