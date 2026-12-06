import * as Cesium from 'cesium'

export const NEW_HOMES = Cesium.Color.fromCssColorString('#2dd4bf')
const GRID = 3
const M_PER_DEG = 111320

// New homes on each placed tile: a 3 x 3 grid of blocks sized to the plan's footprint_m2 (each block capped
// at 90% of its grid cell, so a narrow tile draws less than footprint_m2) and as tall as its height_m
// (floors x the assumed storey height). Pickable as {kind:'home', id: tile}.
export function addNewHomes(scene, placed, tileById, ground) {
  const instances = []
  for (const p of placed) {
    const t = tileById[p.tile]
    if (!t || !(p.footprint_m2 > 0) || !(p.height_m > 0)) continue
    const xs = t.ring.map((c) => c[0])
    const ys = t.ring.map((c) => c[1])
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const cellX = (x1 - x0) / GRID
    const cellY = (y1 - y0) / GRID
    const side = Math.sqrt(p.footprint_m2 / (GRID * GRID))
    const sx = Math.min((side / M_PER_DEG) / Math.cos(Cesium.Math.toRadians(t.centroid[1])), cellX * 0.9)
    const sy = Math.min(side / M_PER_DEG, cellY * 0.9)
    const g = ground.get(p.tile) ?? 0
    for (let i = 0; i < GRID; i++) {
      for (let j = 0; j < GRID; j++) {
        const cx = x0 + cellX * (i + 0.5)
        const cy = y0 + cellY * (j + 0.5)
        instances.push(new Cesium.GeometryInstance({
          id: `home:${p.tile}`,
          geometry: new Cesium.PolygonGeometry({
            polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray([
              cx - sx / 2, cy - sy / 2, cx + sx / 2, cy - sy / 2, cx + sx / 2, cy + sy / 2, cx - sx / 2, cy + sy / 2,
            ])),
            height: g - 6,
            extrudedHeight: g + p.height_m,
            vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT,
          }),
          attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(NEW_HOMES) },
        }))
      }
    }
  }
  if (!instances.length) return null
  return scene.primitives.add(new Cesium.Primitive({
    geometryInstances: instances,
    appearance: new Cesium.PerInstanceColorAppearance({ translucent: false, closed: true }),
    asynchronous: true,
  }))
}

// Ground height at each tile centroid (0 on the ellipsoid or if sampling fails).
export async function tileGround(terrain, tiles) {
  const out = new Map()
  if (!terrain || !tiles.length) return out
  const pts = tiles.map((t) => Cesium.Cartographic.fromDegrees(t.centroid[0], t.centroid[1]))
  try {
    await Cesium.sampleTerrain(terrain, 13, pts)
  } catch (e) {
    console.warn('Tile ground sampling failed', e)
    return out
  }
  tiles.forEach((t, i) => out.set(t.id, Number.isFinite(pts[i].height) ? pts[i].height : 0))
  return out
}
