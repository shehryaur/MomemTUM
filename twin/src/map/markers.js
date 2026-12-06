import * as Cesium from 'cesium'
import { addScaledBatch, mesh, box, cyl, house, tree, rgb, mul } from './models3d'

// One colour per project type. Each project is a small 3D object on a disc of its colour;
// native_forest land use is drawn as a green tint over its tile.
export const PROJECT_COLORS = {
  shelter: '#f59e0b',
  wind: '#60a5fa',
  rooftop_solar: '#facc15',
  tram_stop: '#c084fc',
  storage: '#34d399',
  native_forest: '#22c55e',
  cool_city: '#fb923c',
  seismic_retrofit: '#f43f5e',
  shelters_and_routes: '#fbbf24',
  native_fire_belt: '#16a34a',
  fire_detection: '#ef4444',
  flood_warning: '#3b82f6',
  landslide_monitoring: '#a16207',
  quebrada_drainage: '#0ea5e9',
  slope_stabilisation: '#92400e',
  living_shoreline: '#06b6d4',
  defensible_space: '#dc2626',
  lifeline_redundancy: '#a855f7',
}
const OTHER = '#94a3b8'

// Valparaíso hill-house pastels and rusty tin roofs.
const PASTELS = ['#f6c453', '#ef8f6b', '#7fc8d8', '#f2a7b8', '#9ad0a0', '#c9a6e0', '#f4e3b1', '#6fa8dc'].map(rgb)
const ROOFS = ['#a8482f', '#8a3b2a', '#b5653c', '#7a8a94'].map(rgb)
const STEEL = rgb('#cbd5e1')
const CONCRETE = rgb('#b8b2a7')
const WOOD = rgb('#8b5e3c')
const LEAF = rgb('#3f8f4a')
const WHITE = rgb('#f8fafc')
const hash = (str) => {
  let h = 0
  for (let i = 0; i < str.length; i++) h = (Math.imul(h, 31) + str.charCodeAt(i)) | 0
  return Math.abs(h)
}

// One small object per project type (metres, about 12 m tall), on a disc in the type's legend colour.
const BUILD = {
  shelter(m, c, v) { // hut with a wide roof and an open porch
    house(m, 0, 0.5, 0.5, 9, 6, 4, PASTELS[v % 8], c, 6)
    for (const x of [-4, 4]) box(m, x, -4, 0.5, 0.4, 0.4, 3.6, WOOD)
    box(m, 0, -3.4, 4.1, 9.6, 2.4, 0.3, mul(c, 0.85))
  },
  wind(m) {
    cyl(m, 0, 0, 0.5, 0.5, 13, WHITE, 6, 0.3)
    box(m, 0, -0.4, 13.2, 0.9, 1.8, 0.9, STEEL)
    for (let k = 0; k < 3; k++) {
      const a = Math.PI / 2 + (k * 2 * Math.PI) / 3
      const [dx, dz] = [Math.cos(a), Math.sin(a)]
      const hub = [0, -1.4, 13.6]
      const tip = [dx * 6.5, -1.4, 13.6 + dz * 6.5]
      const side = [hub[0] - dz * 0.6 + dx * 1.5, -1.4, hub[2] + dx * 0.6 + dz * 1.5]
      m.p.push(...hub, ...tip, ...side)
      m.c.push(...WHITE, ...WHITE, ...mul(WHITE, 0.85))
    }
  },
  rooftop_solar(m, c, v) { // house with a dark panel tilted on the roof
    house(m, 0, 0, 0.5, 8, 6, 4.5, PASTELS[v % 8], ROOFS[v % 4])
    for (const x of [-1.6, 1.6]) box(m, x, -1.9, 5.9, 2.8, 2.6, 0.25, rgb('#1e3a8a'))
    box(m, 0, -1.9, 6.15, 6.2, 0.2, 0.08, c)
  },
  tram_stop(m, c) { // tram car on rails beside a canopy
    box(m, 0, -1.5, 0.5, 13, 0.3, 0.2, STEEL)
    box(m, 0, 0.3, 0.5, 13, 0.3, 0.2, STEEL)
    box(m, 0, -0.6, 0.9, 11, 2.6, 2.9, c)
    box(m, 0, -0.6, 2.3, 11.1, 2.7, 0.9, rgb('#1f2937'))
    box(m, 0, -0.6, 3.8, 10.4, 2.2, 0.3, WHITE)
    cyl(m, 0, -0.6, 4.1, 0.12, 1.6, STEEL, 4)
    for (const x of [-3, 3]) box(m, x, 3, 0.5, 0.3, 0.3, 3.2, STEEL)
    box(m, 0, 3, 3.7, 7.5, 2.2, 0.25, mul(c, 0.8))
  },
  storage(m, c) { // battery containers
    for (const y of [-2, 2]) {
      box(m, 0, y, 0.5, 10, 3, 3.4, c)
      for (const x of [-3, 0, 3]) box(m, x, y - 1.52, 1, 1.6, 0.1, 2.4, WHITE)
    }
    box(m, 6.5, 0, 0.5, 1.6, 1.6, 4.5, STEEL)
  },
  cool_city(m, c, v) { // white-roofed house under shade trees
    house(m, -1.5, 0, 0.5, 7, 5.5, 4, PASTELS[v % 8], WHITE)
    tree(m, 4.5, -1, 0.5, 9, LEAF)
    tree(m, 3.5, 3, 0.5, 6.5, mul(LEAF, 1.15))
    box(m, -1.5, -3.6, 0.5, 1.2, 1.2, 0.9, c)
  },
  seismic_retrofit(m, c, v) { // house in a steel brace frame
    house(m, 0, 0, 0.5, 8, 6, 5, PASTELS[v % 8], ROOFS[v % 4])
    for (const x of [-4.2, 4.2]) for (const y of [-3.2, 3.2]) box(m, x, y, 0.5, 0.45, 0.45, 5.4, c)
    for (const y of [-3.25, 3.25]) {
      for (const sgn of [-1, 1]) {
        const a = [-4.2, y, sgn > 0 ? 0.7 : 5.6]; const b = [4.2, y, sgn > 0 ? 5.6 : 0.7]
        m.p.push(a[0], a[1], a[2], b[0], b[1], b[2], b[0], b[1], b[2] + 0.5, a[0], a[1], a[2], b[0], b[1], b[2] + 0.5, a[0], a[1], a[2] + 0.5)
        for (let k = 0; k < 6; k++) m.c.push(...c)
      }
    }
  },
  shelters_and_routes(m, c) { // open shelter and a route sign
    for (const x of [-3.5, 3.5]) for (const y of [-2, 2]) box(m, x, y, 0.5, 0.4, 0.4, 4, WOOD)
    house(m, 0, 0, 4.5, 8.4, 5.2, 0.4, c, c, 6)
    cyl(m, 6, 0, 0.5, 0.18, 6.5, STEEL, 5)
    box(m, 6.9, 0, 5.4, 2.6, 0.2, 1.2, rgb('#16a34a'))
    box(m, 6.9, 0, 3.9, 2.6, 0.2, 1, WHITE)
  },
  native_fire_belt(m, c) { // cluster of native trees
    tree(m, 0, 0, 0.5, 11, c)
    tree(m, -4, 2, 0.5, 8, mul(c, 1.2))
    tree(m, 3.5, 3, 0.5, 7, mul(c, 0.85))
    tree(m, 2.5, -3.5, 0.5, 8.5, mul(c, 1.1))
    tree(m, -3, -3, 0.5, 6, LEAF)
  },
  fire_detection(m, c) { // lookout tower with a cabin
    for (const x of [-1.8, 1.8]) for (const y of [-1.8, 1.8]) box(m, x * 0.8, y * 0.8, 0.5, 0.35, 0.35, 9, WOOD)
    box(m, 0, 0, 4.5, 3.4, 3.4, 0.25, WOOD)
    box(m, 0, 0, 9.3, 4.6, 4.6, 0.3, WOOD)
    box(m, 0, 0, 9.6, 3.4, 3.4, 2.2, WHITE)
    cyl(m, 0, 0, 11.8, 3.2, 1.6, c, 4, 0)
  },
  flood_warning(m, c) { // gauge mast: striped staff, beacon and siren
    cyl(m, 0, 0, 0.5, 0.3, 12, STEEL, 6)
    for (let k = 0; k < 6; k++) box(m, 1.1, 0, 0.8 + k * 1.2, 1.1, 0.25, 1.2, k % 2 ? WHITE : c)
    box(m, 0, 0, 12.5, 1.6, 1.6, 1.2, rgb('#f59e0b'))
    box(m, -1.4, 0, 9.5, 2, 0.2, 1.4, rgb('#1e3a8a'))
  },
  landslide_monitoring(m, c) { // survey tripod with a sensor box and a small panel
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3
      const foot = [Math.cos(a) * 3, Math.sin(a) * 3, 0.5]
      m.p.push(foot[0] - 0.3, foot[1], foot[2], foot[0] + 0.3, foot[1], foot[2], 0, 0, 7)
      m.c.push(...c, ...c, ...mul(c, 1.3))
    }
    cyl(m, 0, 0, 6.5, 0.2, 4, STEEL, 5)
    box(m, 0, 0, 6.6, 1.5, 1.5, 1.5, rgb('#facc15'))
    box(m, 0, -0.9, 9.2, 2.6, 0.2, 1.7, rgb('#1e3a8a'))
    cyl(m, 5, 2, 0.5, 1.6, 1.8, mul(c, 0.8), 5, 0.8)
  },
  quebrada_drainage(m, c) { // concrete channel with water running through
    box(m, 0, 0, 0.5, 13, 5, 0.5, CONCRETE)
    for (const y of [-2.5, 2.5]) box(m, 0, y, 0.5, 13, 0.7, 2.8, CONCRETE)
    box(m, 0, 0, 1, 13, 4.3, 0.6, c)
    box(m, 0, 0, 2.6, 1.2, 5.6, 0.7, mul(CONCRETE, 0.85))
  },
  slope_stabilisation(m, c) { // stepped retaining wall holding a slope
    for (let k = 0; k < 4; k++) box(m, 0, k * 1.5, 0.5 + k * 1.6, 12, 1.5, 1.6, k % 2 ? CONCRETE : mul(CONCRETE, 0.86))
    box(m, 0, 5.4, 0.5, 12, 3, 6.4, c)
    for (const x of [-4, 0, 4]) cyl(m, x, -0.9, 1, 0.25, 0.25, rgb('#334155'), 5)
  },
  living_shoreline(m, c) { // rocks, dune grass and shallow water
    box(m, 0, -4, 0.5, 13, 4, 0.5, c)
    for (const [x, y, r] of [[-4, 0, 2.2], [0, -0.5, 2.8], [4, 0.3, 2]]) cyl(m, x, y, 0.5, r, r * 0.9, CONCRETE, 5, r * 0.45)
    for (const [x, y] of [[-5, 3], [-2, 3.5], [1, 3], [4, 3.6], [-3.5, 2], [2.5, 2.2]]) cyl(m, x, y, 0.5, 0.6, 3.5, LEAF, 4, 0)
  },
  defensible_space(m, c, v) { // house on a cleared ring, trees kept back
    cyl(m, 0, 0, 0.5, 8.5, 0.25, rgb('#d6c7a1'), 10)
    house(m, 0, 0, 0.75, 6.5, 5, 4, PASTELS[v % 8], ROOFS[v % 4])
    tree(m, -8, 6, 0.5, 6, LEAF)
    tree(m, 8.5, -5, 0.5, 5, LEAF)
    box(m, 0, -7, 0.75, 4, 0.3, 0.6, c)
  },
  lifeline_redundancy(m, c) { // power pylon
    cyl(m, 0, 0, 0.5, 1.4, 12, STEEL, 4, 0.3)
    for (const z of [8, 10.5]) box(m, 0, 0, z, 7 - (z - 8), 0.3, 0.3, STEEL)
    for (const x of [-3.2, 3.2]) box(m, x, 0, 7.2, 0.3, 0.3, 0.8, c)
  },
  other(m, c) {
    cyl(m, 0, 0, 0.5, 1.2, 9, c, 4, 0)
  },
}
const VARIANTS = 8
const MIN_PX = 22 // an object never draws smaller than this many pixels tall

function model(type, variant) {
  const c = rgb(PROJECT_COLORS[type] ?? OTHER)
  const m = mesh()
  cyl(m, 0, 0, 0, 7.5, 0.5, c, 12) // legend-colour base disc
  ;(BUILD[type] ?? BUILD.other)(m, c, variant)
  return m
}

// One batched primitive of small 3D objects standing on the ground at each project's point. Each instance is
// picked as {kind:'project', id}; byId.get(id).scale = k grows one object (the picked project).
export function addMarkers(scene, projects, onTerrain = false) {
  const coll = new Cesium.PrimitiveCollection()
  scene.primitives.add(coll)
  const list = projects.filter((p) => p.kind !== 'land_use' && Number.isFinite(p.lon) && Number.isFinite(p.lat))
  const boost = new Float32Array(list.length).fill(1)
  const byId = new Map()
  const models = {}
  let batch = null
  list.forEach((p, i) => byId.set(p.id, {
    get scale() { return boost[i] },
    set scale(k) { boost[i] = k; batch?.setBoost(i, k) },
  }))
  const build = (heights) => {
    if (coll.isDestroyed() || scene.isDestroyed() || !list.length) return
    batch = addScaledBatch(scene, coll, list.map((p, i) => {
      const v = hash(p.id) % VARIANTS
      return {
        id: { kind: 'project', id: p.id },
        pos: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, heights?.[i] ?? 0),
        mesh: (models[`${p.type}:${v}`] ??= model(p.type, v)),
      }
    }), { ref: 13, minPx: MIN_PX, base: 1.6, bias: 90 })
    boost.forEach((k, i) => { if (k !== 1) batch.setBoost(i, k) })
    scene.requestRender()
  }
  const terrain = onTerrain ? scene.terrainProvider : null
  if (terrain && list.length) {
    const pts = list.map((p) => Cesium.Cartographic.fromDegrees(p.lon, p.lat))
    Cesium.sampleTerrain(terrain, 13, pts).then(
      () => build(pts.map((c) => (Number.isFinite(c.height) ? c.height : 0))),
      () => build(null), // no ground heights: stand on the ellipsoid
    )
  } else build(null)
  return { coll, byId }
}


// Land use (native forest) as a ground tint over each tile, pickable as the project.
export function addLandUse(projects, tileById) {
  const instances = projects
    .filter((p) => p.kind === 'land_use' && tileById[p.tile])
    .map((p) => new Cesium.GeometryInstance({
      id: `project:${p.id}`,
      geometry: new Cesium.PolygonGeometry({ polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(tileById[p.tile].ring.flat())) }),
      attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(FOREST) },
    }))
  if (!instances.length) return null
  return new Cesium.GroundPrimitive({
    geometryInstances: instances,
    appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true }),
    classificationType: Cesium.ClassificationType.BOTH, // drapes on terrain and on photoreal 3D tiles
    asynchronous: true,
  })
}

export const FOREST = Cesium.Color.fromCssColorString('#2f6b3c').withAlpha(0.16) // a light wash: the satellite ground shows through
export const FOREST_PICKED = Cesium.Color.fromCssColorString('#bbf7d0').withAlpha(0.6)
