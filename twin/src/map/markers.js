import * as Cesium from 'cesium'

// One colour per project type. Assets are round pins with a glyph; measures are diamonds;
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
const S = 48

const GLYPHS = {
  shelter(g) {
    g.beginPath()
    g.moveTo(14, 25); g.lineTo(24, 15); g.lineTo(34, 25); g.lineTo(31, 25); g.lineTo(31, 33); g.lineTo(17, 33); g.lineTo(17, 25)
    g.closePath(); g.fill()
  },
  wind(g) {
    g.lineWidth = 3
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3
      g.beginPath(); g.moveTo(24, 24); g.lineTo(24 + 10 * Math.cos(a), 24 + 10 * Math.sin(a)); g.stroke()
    }
    g.beginPath(); g.arc(24, 24, 2.5, 0, 2 * Math.PI); g.fill()
  },
  rooftop_solar(g) {
    g.beginPath(); g.arc(24, 24, 5, 0, 2 * Math.PI); g.fill()
    g.lineWidth = 2
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4
      g.beginPath(); g.moveTo(24 + 8 * Math.cos(a), 24 + 8 * Math.sin(a)); g.lineTo(24 + 11 * Math.cos(a), 24 + 11 * Math.sin(a)); g.stroke()
    }
  },
  tram_stop(g) {
    g.fillRect(16, 15, 16, 14)
    g.beginPath(); g.arc(19, 32, 2.5, 0, 2 * Math.PI); g.arc(29, 32, 2.5, 0, 2 * Math.PI); g.fill()
  },
  storage(g) {
    g.lineWidth = 2.5
    g.strokeRect(15, 18, 16, 12)
    g.fillRect(32, 21, 3, 6)
    g.fillRect(17, 20, 8, 8)
  },
}

function icon(type, kind) {
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')
  g.fillStyle = PROJECT_COLORS[type] ?? OTHER
  g.strokeStyle = '#ffffff'
  g.lineWidth = 3
  g.beginPath()
  if (kind === 'asset') g.arc(24, 24, 18, 0, 2 * Math.PI)
  else { g.moveTo(24, 6); g.lineTo(42, 24); g.lineTo(24, 42); g.lineTo(6, 24); g.closePath() }
  g.fill()
  g.stroke()
  g.fillStyle = g.strokeStyle = '#ffffff'
  if (kind === 'asset') GLYPHS[type]?.(g)
  else { g.beginPath(); g.arc(24, 24, 4, 0, 2 * Math.PI); g.fill() }
  return c
}

// Billboards clamped to the ground, centred on the project's point so a click there hits it.
export function addMarkers(scene, projects, onTerrain = false) {
  const coll = new Cesium.BillboardCollection({ scene })
  const icons = {}
  const byId = new Map()
  for (const p of projects) {
    if (p.kind === 'land_use' || !Number.isFinite(p.lon) || !Number.isFinite(p.lat)) continue
    const key = `${p.kind}:${p.type}`
    icons[key] ??= icon(p.type, p.kind)
    byId.set(p.id, coll.add({
      id: { kind: 'project', id: p.id },
      image: icons[key],
      position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat),
      heightReference: onTerrain ? Cesium.HeightReference.CLAMP_TO_GROUND : Cesium.HeightReference.NONE,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
      width: p.kind === 'asset' ? 26 : 20,
      height: p.kind === 'asset' ? 26 : 20,
      scaleByDistance: new Cesium.NearFarScalar(1500, 1.0, 25000, 0.45),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    }))
  }
  scene.primitives.add(coll)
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

export const FOREST = Cesium.Color.fromCssColorString(PROJECT_COLORS.native_forest).withAlpha(0.3)
export const FOREST_PICKED = Cesium.Color.fromCssColorString('#bbf7d0').withAlpha(0.6)
