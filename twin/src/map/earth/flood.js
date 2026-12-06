import * as Cesium from 'cesium'
import { smooth, centroidOf } from './util'

// Floods: water polygons rise to each polygon's real water surface (flood.json surface_m).
const WATER_COLOR = Cesium.Color.fromCssColorString('#12a6c8').withAlpha(0.8)
const WATER_GLINT = '0.82, 0.98, 1.0'
const WATER_GLOW = 0.42 // self-lit share of the colour, so the water stays readable from the high home view
const SURGE_FLASH = 0.9 // brightness of the advancing front, fades as each polygon settles
const RISE_SPAN = 0.45 // share of the intro each polygon takes to rise; the rest is the staggered start
const WATER_FLOOR_BELOW_M = 2 // water prism reaches this far under the lowest terrain vertex, so no gap shows
const WATER_MIN_PRISM_M = 0.5
// Without terrain (keyless twin: flat ellipsoid) the ground carries no datum, so a river surface of hundreds of
// metres would be a tower over flat land. There the water is drawn as a sheet at most this high above the ground.
const FLAT_GROUND_WATER_CAP_M = 3

let waterMaterialId = 0
function waterMaterial() {
  return new Cesium.Material({
    fabric: {
      type: `EarthWater${waterMaterialId++}`,
      uniforms: { time: 0, flash: 0, baseColor: WATER_COLOR },
      source: `
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          vec2 st = materialInput.st;
          float r = sin(st.x * 70.0 + time * 1.9) * sin(st.y * 60.0 - time * 1.4)
                  + 0.5 * sin((st.x + st.y) * 130.0 + time * 2.7);
          float glint = smoothstep(0.55, 1.3, r);
          float surge = clamp(flash, 0.0, 1.0);
          vec3 lit = mix(baseColor.rgb, vec3(${WATER_GLINT}), glint * 0.55 + surge * ${SURGE_FLASH.toFixed(2)} * 0.6);
          m.diffuse = lit;
          m.emission = lit * (${WATER_GLOW.toFixed(2)} + surge * 0.5);
          m.alpha = clamp(baseColor.a + glint * 0.15, 0.0, 1.0);
          m.specular = 0.9;
          m.shininess = 80.0;
          return m;
        }`,
    },
  })
}

// ctx: { scene, data, heightsAt, hasTerrain, alive }
export // ---------------------------------------------------------------- floods
// Water top = surface_m. flood.json is EGM2008 (orthometric, above mean sea level). Cesium draws terrain and
// buildings at the height numbers the terrain provider returns (Esri World Elevation is also mean-sea-level
// based, and the twin puts buildings at exactly those numbers), so a surface_m used as-is sits in the same
// frame as the ground and the buildings: the geoid undulation applies to both and cancels, which avoids
// guessing it. EGM2008 vs the terrain's geoid differ by well under a metre here. On the flat ellipsoid
// (no terrain) the ground is 0 and river surfaces are capped at FLAT_GROUND_WATER_CAP_M above it.
async function prepareFlood(ctx, h) {
  const { scene, data, heightsAt, hasTerrain, alive } = ctx
  const polys = (data.flood?.polygons ?? []).filter((p) => p.hazard === h)
  if (!polys.length) return null
  const pts = polys.flatMap((p) => p.ring.map(([x, y]) => [x, y]))
  const hs = await heightsAt(pts)
  if (!alive()) return null
  const terrain = hasTerrain()
  const material = waterMaterial()
  const appearance = new Cesium.MaterialAppearance({
    material, translucent: true, closed: false, faceForward: true,
    materialSupport: Cesium.MaterialAppearance.MaterialSupport.TEXTURED,
  })
  const items = []
  const surfaces = polys.map((p) => p.surface_m)
  const sLo = Math.min(...surfaces), sSpan = Math.max(Math.max(...surfaces) - sLo, 1e-6)
  const lons = polys.map((p) => centroidOf(p.ring)[0])
  const xLo = Math.min(...lons), xSpan = Math.max(Math.max(...lons) - xLo, 1e-9)
  let at = 0
  for (const p of polys) {
    const n = p.ring.length
    let lo = Infinity
    for (let i = 0; i < n; i++) lo = Math.min(lo, hs[at + i])
    at += n
    const top = terrain ? p.surface_m : lo + Math.min(p.surface_m, FLAT_GROUND_WATER_CAP_M)
    const floor = Math.min(lo, top - WATER_MIN_PRISM_M) - WATER_FLOOR_BELOW_M
    const prim = scene.primitives.add(new Cesium.Primitive({
      geometryInstances: new Cesium.GeometryInstance({
        geometry: new Cesium.PolygonGeometry({
          polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(p.ring.flat())),
          height: floor,
          extrudedHeight: top,
          vertexFormat: Cesium.MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat,
        }),
      }),
      appearance,
      asynchronous: false,
      allowPicking: false,
      show: false,
    }))
    const [cx, cy] = centroidOf(p.ring)
    const up = Cesium.Cartesian3.normalize(Cesium.Cartesian3.fromDegrees(cx, cy, 0), new Cesium.Cartesian3())
    // the sea comes in along the coast from the west; a river fills from its mouth (lowest surface) upstream
    const order = h === 'flood_river' ? (p.surface_m - sLo) / sSpan : (cx - xLo) / xSpan
    items.push({ prim, up, depth: top - floor, delay: order * (1 - RISE_SPAN) })
  }
  return { items, material }
}

export function flood(ctx, prep, ms, still) {
  const { scene } = ctx
  const { items, material } = prep
  const offset = new Cesium.Cartesian3()
  return {
    t0: performance.now(), ms, live: !still,
    update(now) {
      const t = still ? 1 : Math.min(1, (now - this.t0) / ms)
      material.uniforms.time = (now - this.t0) / 1000
      material.uniforms.flash = still ? 0 : Math.sin(Math.PI * Math.min(1, t * 1.15)) // front glows mid-surge, settles by the hold
      for (const it of items) {
        const k = still ? 1 : smooth(it.delay, it.delay + RISE_SPAN, t)
        it.prim.show = k > 0.02
        // slide the prism up from under the ground: its top starts below the lowest terrain vertex
        Cesium.Cartesian3.multiplyByScalar(it.up, -(1 - k) * it.depth, offset)
        it.prim.modelMatrix = Cesium.Matrix4.fromTranslation(offset, it.prim.modelMatrix)
      }
    },
    dispose() {
      if (scene.isDestroyed()) return
      for (const it of items) scene.primitives.remove(it.prim)
    },
  }
}
