import * as Cesium from 'cesium'
import { clamp01, smooth, hash01, NOISE_GLSL } from './util'
import { zoneHero, localFrame, particlePool, flameSprite, puffSprite, glowSprite, FLAMES, PUFFS } from './fxkit'
import { paintMask, drapeSheet } from './sheet'

// Wildfire: a fire front sweeps west to east over the wildfire tiles. The fire is one shader sheet draped over the
// whole zone (flames with a noisy edge, then smouldering ground with ember veins), masked by a small texture of the
// tiles' wildfire share, so it reads as fire on the land, not as a square per tile. Embers and lit smoke rise
// off it, and patches keep flaming while the effect is held. Visual-only constants.
const FIRE_FRONT_SPAN = 0.7 // share of the intro the front needs to cross the zone; each place then burns for the rest
const FIRE_BURN = 0.3
const FIRE_COLOR = Cesium.Color.fromCssColorString('#ff4a05')
const FIRE_CORE = Cesium.Color.fromCssColorString('#ffd24a')
const FIRE_WHITE = Cesium.Color.fromCssColorString('#fff1b0') // the leading edge of the front, hottest
const SCORCH_RGB = '0.10, 0.055, 0.035' // burned ground: warm dark brown, broken up by noise and ember veins
const SCORCH_ALPHA = 0.66
const FIRE_ALPHA = 0.6
const MASK_PX_PER_TILE = 4 // mask texture resolution; linear filtering rounds the tile corners
const MASK_PAD_TILES = 2 // empty margin around the zone, so the sheet fades out before its own edge
const MASK_FLOOR = 0.45 // every tile in the zone is at least this strong in the mask; the rest follows its share
const STILL_BURNING = 0.22 // after the front has passed, about this share of the zone keeps flaming in drifting patches
// Flames, smoke and embers play around the zone's hero spot (earth/fxkit.js zoneHero), where the camera is.
const PLAY_RADIUS_M = 1250
const IGNITE_SWEEP_S = 0.8 // the front crosses the hero spot west to east in this long
const ROOF_FLAMES_MAX = 380 // flames standing on hit buildings (today; in the plan the vacated ones are gone)
const GROUND_FLAMES_MAX = 170 // flames on the burning land of the wildfire tiles
const FLAME_W_M = [44, 78]
const FLAME_H_M = [58, 112]
const FLAME_LIFE_S = [0.45, 0.85]
const GLOWS = 46 // soft orange light pooled around the fire
const GLOW_M = [260, 520]
const GLOW_ALPHA = 0.2
const PLUMES = 16
const SMOKE_PUFFS = 150
const SMOKE_LIFE_S = [4.5, 8]
const SMOKE_RISE_MPS = [45, 85]
const SMOKE_M = [110, 520] // puff size, young to old
const SMOKE_ALPHA = 0.9
const WIND_MPS = 26 // eastward, with the front (ILLUSTRATIVE)
const EMBERS = 230
const EMBER_M = [5, 11]
const EMBER_LIFE_S = [1.8, 3.6]
const EMBER_RISE_MPS = [35, 85]
const SMOKE_LIT = Cesium.Color.fromCssColorString('#ff8a2a') // glowing from below
const SMOKE_DARK = Cesium.Color.fromCssColorString('#221a16')
const SMOKE_GREY = Cesium.Color.fromCssColorString('#6b625c')
const EMBER_HOT = Cesium.Color.fromCssColorString('#ffe9a0')
const GLOW_COLOR = Cesium.Color.fromCssColorString('#ff5a10')

const rgb = (c) => `${c.red.toFixed(3)}, ${c.green.toFixed(3)}, ${c.blue.toFixed(3)}`

let fireMaterialId = 0
function fireMaterial(mask) {
  return new Cesium.Material({
    fabric: {
      type: `EarthWildfire${fireMaterialId++}`,
      uniforms: { image: mask, progress: 0, time: 0, west: 0, span: 1 },
      source: `${NOISE_GLSL}
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          vec2 st = materialInput.st;
          float big = 0.5 + 0.5 * earthFbm(st * vec2(46.0, 27.0) + vec2(0.0, time * 0.35));
          float fine = 0.5 + 0.5 * earthNoise(st * vec2(190.0, 110.0) + vec2(time * 0.9, -time * 1.6));
          float zone = texture(image, st + (vec2(big, fine) - 0.5) * 0.012).r;
          float body = smoothstep(0.16, 0.42, zone + (fine - 0.5) * 0.18); // ragged, rounded edge of the burn
          // u: below 0 not reached yet, 0..1 burning, above 1 burned out
          float u = (progress - ${FIRE_FRONT_SPAN.toFixed(2)} * (st.s - west) / span) / ${FIRE_BURN.toFixed(2)} + (big - 0.5) * 0.5;
          float lit = smoothstep(0.0, 0.07, u);
          float ablaze = smoothstep(${(1 - STILL_BURNING - 0.14).toFixed(2)}, ${(1 - STILL_BURNING + 0.14).toFixed(2)}, 0.5 + 0.8 * earthFbm(st * vec2(52.0, 30.0) + vec2(time * 0.12, -time * 0.2)));
          float out_ = smoothstep(0.55, 1.05, u) * (1.0 - ablaze); // burned out, except where a patch still flames
          float flick = 0.5 + 0.5 * sin(time * 15.0 + big * 30.0) * sin(time * 6.7 + fine * 12.0);
          vec3 flame = mix(vec3(${rgb(FIRE_COLOR)}), vec3(${rgb(FIRE_CORE)}), smoothstep(0.4, 0.95, 0.55 * fine + 0.3 * big + 0.3 * flick));
          flame = mix(flame, vec3(${rgb(FIRE_WHITE)}), (1.0 - smoothstep(0.0, 0.3, u)) * 0.85);
          float vein = smoothstep(0.66, 0.86, fine) * (0.45 + 0.55 * flick) * zone;
          vec3 scorch = mix(vec3(${SCORCH_RGB}), vec3(${rgb(FIRE_COLOR)}), vein);
          m.diffuse = mix(flame, scorch, out_); // drawn unlit (flat appearance): fire is its own light
          float scorchA = ${SCORCH_ALPHA.toFixed(2)} * (0.55 + 0.45 * big) + vein * 0.5;
          m.alpha = clamp(body * lit * mix(${FIRE_ALPHA.toFixed(2)} * (0.75 + 0.25 * flick), scorchA, out_), 0.0, 1.0);
          return m;
        }`,
    },
  })
}

// Where flames stand around the hero spot: on the hit buildings still shown, and on the burning land of the tiles.
// Each anchor: { x, y (metres in the frame), lon, lat, top (metres above ground), roof }.
function flameAnchors(frame, tiles, opts) {
  const { fp, levels, hidden } = opts ?? {}
  const anchors = []
  const inReach = (x, y) => x * x + y * y < PLAY_RADIUS_M * PLAY_RADIUS_M
  if (fp && levels) {
    const hit = []
    for (let i = 0; i < fp.lon.length; i++) {
      if (!levels[i] || hidden?.[i]) continue
      const [x, y] = frame.toLocal([fp.lon[i], fp.lat[i]])
      if (inReach(x, y)) hit.push({ x, y, lon: fp.lon[i], lat: fp.lat[i], top: fp.h?.[i] ?? 0, roof: true })
    }
    const stride = Math.max(1, hit.length / ROOF_FLAMES_MAX)
    for (let k = 0; k < hit.length; k += stride) anchors.push(hit[Math.floor(k)])
  }
  const near = tiles.filter((t) => { const [x, y] = frame.toLocal(t.c); return inReach(x, y) })
  const total = near.reduce((n, t) => n + t.s, 0) || 1
  let seed = 7
  for (const t of near) {
    const lons = t.t.ring.map((q) => q[0])
    const lats = t.t.ring.map((q) => q[1])
    const n = Math.round((GROUND_FLAMES_MAX * t.s) / total)
    for (let k = 0; k < n; k++) {
      const lon = Math.min(...lons) + hash01(seed++) * (Math.max(...lons) - Math.min(...lons))
      const lat = Math.min(...lats) + hash01(seed++) * (Math.max(...lats) - Math.min(...lats))
      const [x, y] = frame.toLocal([lon, lat])
      anchors.push({ x, y, lon, lat, top: 0, roof: false })
    }
  }
  return anchors
}

// ctx: { scene, data, heightsAt, alive }; prep from prepareTiles('wildfire') in earth.js; opts: see earth.js build()
export function wildfire(ctx, prep, ms, still, opts) {
  const { scene, data, heightsAt, alive } = ctx
  const { tiles } = prep
  const xs = tiles.map((x) => x.c[0])
  const x0 = Math.min(...xs)
  const span = Math.max(...xs) - x0 || 1
  const maxShare = Math.max(...tiles.map((x) => x.s)) || 1
  const tileDeg = Math.abs(tiles[0].t.ring[2][0] - tiles[0].t.ring[0][0])
  const { canvas, box } = paintMask(scene.canvas.ownerDocument, tiles.map((x) => ({ ring: x.t.ring, value: MASK_FLOOR + (1 - MASK_FLOOR) * clamp01(x.s / maxShare) })),
    { pxPerDeg: MASK_PX_PER_TILE / tileDeg, padDeg: MASK_PAD_TILES * tileDeg })
  const material = fireMaterial(canvas)
  material.uniforms.west = (x0 - box.west) / (box.east - box.west)
  material.uniforms.span = span / (box.east - box.west)
  const sheet = drapeSheet(scene, box, material)

  const hero = zoneHero('wildfire', data, opts?.fp)
  const pools = []
  let disposed = false
  let secs = 0
  let seed = 1
  const rnd = () => hash01(seed++)
  const between = (r, [a, b]) => a + r * (b - a)
  const c = new Cesium.Color()
  if (hero) {
    const frame = localFrame(hero.center, 0)
    const anchors = flameAnchors(frame, tiles, opts)
    heightsAt(anchors.map((a) => [a.lon, a.lat])).then((hs) => {
      if (disposed || !alive() || !anchors.length) return
      anchors.forEach((a, i) => {
        a.z = hs[i] + a.top
        a.at = still ? 0 : IGNITE_SWEEP_S * clamp01((a.x + PLAY_RADIUS_M) / (2 * PLAY_RADIUS_M)) // west side lights first
      })
      const lit = (a) => secs >= a.at
      const pick = () => anchors[Math.floor(rnd() * anchors.length) % anchors.length]
      const plumes = Array.from({ length: Math.min(PLUMES, anchors.length) }, (_, i) => anchors[Math.floor((i + 0.5) * anchors.length / Math.min(PLUMES, anchors.length))])

      // soft orange light around the fire (drawn first, under everything)
      pools.push(particlePool(scene, frame, Math.min(GLOWS, anchors.length), {
        init(p, first) {
          if (first) {
            p.a = anchors[Math.floor((p.i + 0.3) * anchors.length / Math.min(GLOWS, anchors.length))]
            p.size = between(rnd(), GLOW_M)
            p.phase = rnd() * 6.28
            p.x = p.a.x; p.y = p.a.y; p.z = p.a.z + 25
            p.life = Infinity
          }
          return lit(p.a)
        },
        place(p, k, bb) {
          if (!p.img) { p.image(glowSprite()) }
          const pulse = 0.8 + 0.2 * Math.sin(secs * 7 + p.phase)
          bb.width = bb.height = p.size * pulse
          bb.color = Cesium.Color.fromAlpha(GLOW_COLOR, GLOW_ALPHA * pulse * smooth(0, 0.5, secs - p.a.at), c)
        },
      }))
      // smoke: dark billowing columns lit orange at the base, leaning with the wind
      pools.push(particlePool(scene, frame, SMOKE_PUFFS, {
        init(p, first) {
          if (first) { p.a = plumes[p.i % plumes.length]; p.started = false }
          if (!lit(p.a)) return false
          p.life = between(rnd(), SMOKE_LIFE_S)
          p.age = p.started && !still ? 0 : rnd() * p.life * (still ? 0.9 : 0.6) // the columns stand tall from the start
          p.started = true
          p.ox = p.a.x + (rnd() - 0.5) * 90
          p.oy = p.a.y + (rnd() - 0.5) * 90
          p.vz = between(rnd(), SMOKE_RISE_MPS)
          p.vx = WIND_MPS * (0.6 + 0.8 * rnd())
          p.vy = (rnd() - 0.5) * 14
          p.spin = (rnd() - 0.5) * 0.5
          p.rot = rnd() * 6.28
          p.grow = 0.8 + 0.5 * rnd()
          p.variant = Math.floor(rnd() * PUFFS) % PUFFS
          return true
        },
        place(p, k, bb) {
          p.image(puffSprite(p.variant))
          const t = p.age
          p.x = p.ox + p.vx * t * (0.4 + 0.6 * k)
          p.y = p.oy + p.vy * t
          p.z = p.a.z + 30 + p.vz * t
          bb.width = bb.height = Cesium.Math.lerp(SMOKE_M[0], SMOKE_M[1], Math.pow(k, 0.7)) * p.grow
          bb.rotation = p.rot + p.spin * t
          if (k < 0.3) Cesium.Color.lerp(SMOKE_LIT, SMOKE_DARK, smooth(0, 0.3, k), c)
          else Cesium.Color.lerp(SMOKE_DARK, SMOKE_GREY, smooth(0.45, 1, k), c)
          c.alpha = SMOKE_ALPHA * smooth(0, 0.08, k) * (1 - smooth(0.6, 1, k))
          bb.color = c
        },
      }))
      // flames: on the roofs of hit buildings and on the burning land; each keeps re-lighting with a new shape
      pools.push(particlePool(scene, frame, anchors.length, {
        init(p, first) {
          if (first) {
            p.a = anchors[p.i]
            p.w = between(rnd(), FLAME_W_M)
            p.h = between(rnd(), FLAME_H_M) * (p.a.roof ? 1 : 0.85)
            p.x = p.a.x; p.y = p.a.y; p.z = p.a.z - 2
            p.bb.verticalOrigin = Cesium.VerticalOrigin.BOTTOM
          }
          if (!lit(p.a)) return false
          p.life = between(rnd(), FLAME_LIFE_S)
          p.age = first || still ? rnd() * p.life * 0.5 : 0
          p.variant = Math.floor(rnd() * FLAMES) % FLAMES
          return true
        },
        place(p, k, bb) {
          p.image(flameSprite(p.variant))
          const lick = 0.8 + 0.3 * Math.sin(Math.PI * k)
          bb.width = p.w * (1.1 - 0.15 * k)
          bb.height = p.h * lick
          bb.color = Cesium.Color.fromAlpha(Cesium.Color.WHITE, 0.55 + 0.45 * Math.sin(Math.PI * k), c)
        },
      }))
      // embers: glowing sparks torn off the flames, rising and drifting downwind
      pools.push(particlePool(scene, frame, still ? 0 : EMBERS, {
        init(p) {
          const a = pick()
          if (!lit(a)) return false
          p.a = a
          p.life = between(rnd(), EMBER_LIFE_S)
          p.age = 0
          p.ox = a.x + (rnd() - 0.5) * 60
          p.oy = a.y + (rnd() - 0.5) * 60
          p.vz = between(rnd(), EMBER_RISE_MPS)
          p.vx = WIND_MPS * (0.8 + rnd())
          p.wob = rnd() * 6.28
          p.size = between(rnd(), EMBER_M)
          return true
        },
        place(p, k, bb) {
          p.image(glowSprite())
          const t = p.age
          p.x = p.ox + p.vx * t + 14 * Math.sin(t * 3 + p.wob)
          p.y = p.oy + 14 * Math.cos(t * 2.3 + p.wob)
          p.z = p.a.z + 20 + p.vz * t
          bb.width = bb.height = p.size
          Cesium.Color.lerp(EMBER_HOT, FIRE_COLOR, smooth(0, 0.7, k), c)
          c.alpha = 1 - smooth(0.6, 1, k)
          bb.color = c
        },
      }))
      if (still) for (const pool of pools) pool.step(0)
      scene.requestRender()
    }).catch((e) => window.console.warn('Earth fx: wildfire particles failed', e))
  }

  let last = 0
  return {
    t0: performance.now(), ms, live: !still,
    update(now) {
      const p = clamp01((now - this.t0) / ms)
      secs = (now - this.t0) / 1000
      material.uniforms.progress = still ? 2 : Math.max(p, smooth(0, 0.45, p) * 1.2) // the front is over the hero spot within a second
      material.uniforms.time = secs
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      if (still || !dt) return
      for (const pool of pools) pool.step(dt)
    },
    dispose() {
      disposed = true
      if (!scene.isDestroyed()) scene.primitives.remove(sheet)
      for (const pool of pools) pool.destroy()
    },
  }
}
