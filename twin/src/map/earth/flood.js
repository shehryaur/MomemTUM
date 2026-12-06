import * as Cesium from 'cesium'
import { smooth, centroidOf, hash01, NOISE_GLSL } from './util'
import { zoneHero, localFrame, particlePool, puffSprite, PUFFS } from './fxkit'
import { paintMask, drapeSheet } from './sheet'

// Floods: dark storm water rises in the flood polygons to each polygon's real water surface (flood.json surface_m),
// with whitecaps on it, spray thrown up along its edge and rain over the view (the rain and the storm light are the
// shared grade in earth/fxkit.js).
const WATER_COLOR = Cesium.Color.fromCssColorString('#1f7fa8').withAlpha(0.8)
const WATER_GLINT = '0.82, 0.98, 1.0'
const WATER_DEEP = '0.02, 0.17, 0.32' // troughs between the ripples
const EDGE_FADE = 0.1 // share of each polygon's extent over which the sheet thins out, so blocky cells do not read as tiles
const SURGE_FLASH = 0.9 // brightness of the advancing front, fades as each polygon settles
const RISE_S = 1.1 // the water is up within about a second, then keeps moving
const RISE_SPAN = 0.45 // share of the intro each polygon takes to rise; the rest is the staggered start
const WATER_FLOOR_BELOW_M = 2 // water prism reaches this far under the lowest terrain vertex, so no gap shows
const WATER_MIN_PRISM_M = 0.5
// Without terrain (keyless twin: flat ellipsoid) the ground carries no datum, so a river surface of hundreds of
// metres would be a tower over flat land. There the water is drawn as a sheet at most this high above the ground.
const FLAT_GROUND_WATER_CAP_M = 3

// The wash: the flood polygons as one bright animated sheet draped on the ground, so the flooded area reads from the
// zone camera and on the keyless flat ground, where the prisms below are only a thin slab.
const WASH_COLORS = { flood_coast: ['0.02, 0.20, 0.42', '0.10, 0.50, 0.74'], flood_river: ['0.10, 0.22, 0.34', '0.30, 0.48, 0.60'] } // [deep, bright]
const WASH_FOAM = '0.86, 0.97, 1.0'
const WASH_ALPHA = 0.82
const WASH_PX_PER_DEG = 9000 // about 12 m per pixel
const WASH_PAD_DEG = 0.004
const WASH_GROW_PX = 3 // ILLUSTRATIVE: each polygon is drawn about 35 m wider so thin strips survive from far away
// Spray and foam along the water's edge around the zone's hero spot (earth/fxkit.js zoneHero), where the camera is.
const SPRAY_RADIUS_M = 1100
const SPRAY_EVERY_M = 24
const SPRAY_MAX = 320
const SPRAY_M = [18, 40]
const SPRAY_LIFE_S = [0.9, 1.9]
const SPRAY_LIFT_M = 9
const SPRAY_ALPHA = 0.8
const SPRAY_COLOR = Cesium.Color.fromCssColorString('#e6f4fb')

function washMaterial(mask, h) {
  const [deep, bright] = WASH_COLORS[h]
  return new Cesium.Material({
    fabric: {
      type: `EarthWash${waterMaterialId++}`,
      uniforms: { image: mask, rise: 0, time: 0 },
      source: `${NOISE_GLSL}
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          vec2 st = materialInput.st;
          float swell = 0.5 + 0.5 * earthNoise(st * vec2(520.0, 300.0) + vec2(time * 0.7, time * 0.4));
          float chop = 0.5 + 0.5 * earthNoise(st * vec2(1900.0, 1100.0) - vec2(time * 1.6, time * 0.9));
          float zone = texture(image, st + (vec2(swell, chop) - 0.5) * 0.0012).r;
          float body = smoothstep(0.5 - 0.45 * rise, 0.62, zone + (swell - 0.5) * 0.25 * rise); // the sheet spreads out as it rises
          float foam = smoothstep(0.12, 0.5, zone) * (1.0 - smoothstep(0.5, 0.9, zone)) * (0.5 + 0.5 * sin(time * 2.4 + swell * 9.0));
          vec3 water = mix(vec3(${deep}), vec3(${bright}), swell * 0.7 + chop * 0.3);
          water = mix(water, vec3(${WASH_FOAM}), max(foam * 0.7, smoothstep(0.8, 0.95, chop) * 0.55));
          m.diffuse = water; // drawn unlit (flat appearance)
          m.alpha = body * rise * ${WASH_ALPHA.toFixed(2)};
          return m;
        }`,
    },
  })
}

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
          float cap = smoothstep(0.82, 1.0, sin((st.x * 0.7 + st.y) * 46.0 - time * 2.2 + r * 1.4)) * 0.55; // whitecaps running in
          float trough = smoothstep(-0.2, -1.2, r);
          float surge = clamp(flash, 0.0, 1.0);
          vec3 lit = mix(baseColor.rgb, vec3(${WATER_DEEP}), trough * 0.5);
          lit = mix(lit, vec3(${WATER_GLINT}), clamp(glint * 0.5 + cap + surge * ${SURGE_FLASH.toFixed(2)} * 0.4, 0.0, 1.0));
          float edge = smoothstep(0.0, ${EDGE_FADE.toFixed(2)}, min(min(st.x, 1.0 - st.x), min(st.y, 1.0 - st.y)));
          m.diffuse = lit; // drawn unlit (flat appearance), so the low sun cannot turn the sheet into a dark slab
          m.alpha = clamp((baseColor.a + glint * 0.25) * mix(0.55, 1.0, edge), 0.0, 1.0);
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
  const mask = paintMask(scene.canvas.ownerDocument, polys.map((p) => ({ ring: p.ring, value: 1 })), { pxPerDeg: WASH_PX_PER_DEG, padDeg: WASH_PAD_DEG, growPx: WASH_GROW_PX })
  const pts = polys.flatMap((p) => p.ring.map(([x, y]) => [x, y]))
  const hs = await heightsAt(pts)
  if (!alive()) return null
  const terrain = hasTerrain()
  const material = waterMaterial()
  const appearance = new Cesium.MaterialAppearance({
    material, translucent: true, closed: false, faceForward: true, flat: true,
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
    items.push({ prim, up, depth: top - floor, delay: order * (1 - RISE_SPAN), top, ring: p.ring })
  }
  const wash = washMaterial(mask.canvas, h)
  return { items, material, wash, sheet: drapeSheet(scene, mask.box, wash) }
}

// Points along the edges of the flood polygons near the hero spot, where spray is thrown up: { x, y, z (water top) }.
function sprayPoints(frame, items) {
  const pts = []
  for (const it of items) {
    const [cx, cy] = frame.toLocal(centroidOf(it.ring))
    if (cx * cx + cy * cy > SPRAY_RADIUS_M * SPRAY_RADIUS_M) continue
    for (let i = 0; i < it.ring.length; i++) {
      const [x1, y1] = frame.toLocal(it.ring[i])
      const [x2, y2] = frame.toLocal(it.ring[(i + 1) % it.ring.length])
      const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / SPRAY_EVERY_M))
      for (let k = 0; k < n; k++) pts.push({ x: x1 + ((x2 - x1) * k) / n, y: y1 + ((y2 - y1) * k) / n, z: it.top, delay: it.delay })
    }
  }
  const stride = Math.max(1, pts.length / SPRAY_MAX)
  return Array.from({ length: Math.min(SPRAY_MAX, pts.length) }, (_, i) => pts[Math.floor(i * stride)])
}

// opts: { h, fp } (see earth.js build())
export function flood(ctx, prep, ms, still, opts) {
  const { scene, data } = ctx
  const { items, material, wash, sheet } = prep
  const offset = new Cesium.Cartesian3()
  const hero = zoneHero(opts?.h, data, opts?.fp)
  const c = new Cesium.Color()
  let seed = 1
  const rnd = () => hash01(seed++)
  let rise = 0
  let last = 0
  let spray = null
  if (hero) {
    const frame = localFrame(hero.center, 0)
    const pts = sprayPoints(frame, items)
    spray = particlePool(scene, frame, pts.length, {
      init(p, first) {
        if (first) { p.a = pts[p.i]; p.variant = p.i % PUFFS; p.size = SPRAY_M[0] + rnd() * (SPRAY_M[1] - SPRAY_M[0]) }
        if (rise < p.a.delay + 0.3) return false // no spray before the water is there
        p.life = SPRAY_LIFE_S[0] + rnd() * (SPRAY_LIFE_S[1] - SPRAY_LIFE_S[0])
        p.age = first || still ? rnd() * p.life : 0
        p.ox = p.a.x + (rnd() - 0.5) * 14
        p.oy = p.a.y + (rnd() - 0.5) * 14
        return true
      },
      place(p, k, bb) {
        p.image(puffSprite(p.variant))
        p.x = p.ox
        p.y = p.oy
        p.z = p.a.z + 1 + SPRAY_LIFT_M * Math.sin(Math.PI * k)
        bb.width = bb.height = p.size * (0.6 + 0.6 * k)
        bb.color = Cesium.Color.fromAlpha(SPRAY_COLOR, SPRAY_ALPHA * Math.sin(Math.PI * k), c)
      },
    })
  }
  return {
    t0: performance.now(), ms, live: !still,
    update(now) {
      const t = still ? 1 : Math.min(1, (now - this.t0) / Math.min(ms, RISE_S * 1000))
      rise = t
      material.uniforms.time = (now - this.t0) / 1000
      wash.uniforms.time = material.uniforms.time
      wash.uniforms.rise = still ? 1 : smooth(0, 1, t)
      material.uniforms.flash = still ? 0 : Math.sin(Math.PI * Math.min(1, t * 1.15)) // front glows mid-surge, settles by the hold
      for (const it of items) {
        const k = still ? 1 : smooth(it.delay, it.delay + RISE_SPAN, t)
        it.prim.show = k > 0.02
        // slide the prism up from under the ground: its top starts below the lowest terrain vertex
        Cesium.Cartesian3.multiplyByScalar(it.up, -(1 - k) * it.depth, offset)
        it.prim.modelMatrix = Cesium.Matrix4.fromTranslation(offset, it.prim.modelMatrix)
      }
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      spray?.step(still ? 0 : dt)
    },
    dispose() {
      spray?.destroy()
      if (scene.isDestroyed()) return
      for (const it of items) scene.primitives.remove(it.prim)
      scene.primitives.remove(sheet)
    },
  }
}
