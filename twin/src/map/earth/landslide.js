import * as Cesium from 'cesium'
import { clamp01, smooth, hash01, NOISE_GLSL } from './util'
import { zoneHero, localFrame, particlePool, puffSprite, rockSprite, PUFFS, ROCKS } from './fxkit'
import { paintMask, drapeSheet } from './sheet'

// Landslide: brown debris pours over the landslide tiles in streaks that keep sliding, with lighter rubble riding
// on it. One shader sheet over the whole zone, masked by the tiles' landslide share. The slide direction is
// ILLUSTRATIVE: one bearing for the whole zone (north, toward the bay), not a slope model. Visual-only constants.
const MUD_DARK = Cesium.Color.fromCssColorString('#3d2410')
const MUD_WET = Cesium.Color.fromCssColorString('#a8713a')
const RUBBLE = Cesium.Color.fromCssColorString('#d9b98c')
const MUD_ALPHA = 0.84
const SLIDE_SPEED = 0.9 // streak lengths per second
const MASK_PX_PER_TILE = 4
const MASK_PAD_TILES = 2
const MASK_FLOOR = 0.45 // every tile in the zone is at least this strong in the mask; the rest follows its share

// Boulders and dust play around the zone's hero spot (earth/fxkit.js zoneHero), where the camera is. With terrain
// each tile's debris runs down that tile's own slope (from its four corner heights); on flat ground (keyless twin)
// it runs north like the mud streaks: ILLUSTRATIVE.
const PLAY_RADIUS_M = 1500
const FLAT_SLOPE = 0.01 // below this gradient a tile counts as flat
const BOULDERS = 150
const BOULDER_M = [34, 78] // oversized so they read between the buildings (ILLUSTRATIVE)
const BOULDER_SPEED_MPS = [45, 95]
const BOULDER_LIFE_S = [2.2, 4.2]
const BOULDER_HOP_M = 34
const BOULDER_TINT = Cesium.Color.fromCssColorString('#b08a62')
const DUST = 130
const DUST_M = [70, 260]
const DUST_LIFE_S = [2.8, 5]
const DUST_RISE_MPS = [10, 26]
const DUST_ALPHA = 0.5
const DUST_COLOR = Cesium.Color.fromCssColorString('#c9a878')
const DUST_DARK = Cesium.Color.fromCssColorString('#6e5236')

const rgb = (c) => `${c.red.toFixed(3)}, ${c.green.toFixed(3)}, ${c.blue.toFixed(3)}`

let mudMaterialId = 0
function mudMaterial(mask) {
  return new Cesium.Material({
    fabric: {
      type: `EarthLandslide${mudMaterialId++}`,
      uniforms: { image: mask, progress: 0, time: 0 },
      source: `${NOISE_GLSL}
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          vec2 st = materialInput.st;
          float slide = time * ${SLIDE_SPEED.toFixed(2)};
          float big = 0.5 + 0.5 * earthFbm(st * vec2(40.0, 23.0));
          // long streaks along the slide direction (t = north), moving that way
          float streak = 0.5 + 0.5 * earthNoise(vec2(st.s * 170.0 + big * 4.0, st.t * 26.0 - slide));
          float fine = 0.5 + 0.5 * earthNoise(vec2(st.s * 420.0, st.t * 240.0 - slide * 5.0));
          float zone = texture(image, st + (vec2(big, streak) - 0.5) * 0.012).r;
          float body = smoothstep(0.16, 0.42, zone + (streak - 0.5) * 0.2); // ragged, rounded edge
          float poured = smoothstep(0.0, 0.18, progress * 1.25 - big * 0.8 - (1.0 - zone) * 0.2); // breaks loose in patches, strongest share first
          vec3 mud = mix(vec3(${rgb(MUD_DARK)}), vec3(${rgb(MUD_WET)}), smoothstep(0.3, 0.8, streak));
          mud = mix(mud, vec3(${rgb(RUBBLE)}), smoothstep(0.78, 0.9, fine) * 0.8);
          m.diffuse = mud; // drawn unlit (flat appearance)
          m.alpha = body * poured * ${MUD_ALPHA.toFixed(2)} * (0.72 + 0.28 * streak);
          return m;
        }`,
    },
  })
}

// ctx: { scene, data, heightsAt, alive }; prep from prepareTiles('landslide') in earth.js; opts: see earth.js build()
export function landslide(ctx, prep, ms, still, opts) {
  const { scene, data, heightsAt, alive } = ctx
  const { tiles } = prep
  const maxShare = Math.max(...tiles.map((x) => x.s)) || 1
  const tileDeg = Math.abs(tiles[0].t.ring[2][0] - tiles[0].t.ring[0][0])
  const { canvas, box } = paintMask(scene.canvas.ownerDocument, tiles.map((x) => ({ ring: x.t.ring, value: MASK_FLOOR + (1 - MASK_FLOOR) * clamp01(x.s / maxShare) })),
    { pxPerDeg: MASK_PX_PER_TILE / tileDeg, padDeg: MASK_PAD_TILES * tileDeg })
  const material = mudMaterial(canvas)
  const sheet = drapeSheet(scene, box, material)

  const hero = zoneHero('landslide', data, opts?.fp)
  const pools = []
  let disposed = false
  let seed = 1
  const rnd = () => hash01(seed++)
  const between = (r, [a, b]) => a + r * (b - a)
  const c = new Cesium.Color()
  if (hero) {
    const frame = localFrame(hero.center, 0)
    const near = tiles.filter((t) => { const [x, y] = frame.toLocal(t.c); return x * x + y * y < PLAY_RADIUS_M * PLAY_RADIUS_M })
    // corners in order: SW, NW, NE, SE (tiles.json rings)
    heightsAt(near.flatMap((t) => t.t.ring.slice(0, 4))).then((hs) => {
      if (disposed || !alive() || !near.length) return
      const slopes = near.map((t, i) => {
        const [sw, nw, ne, se] = [0, 1, 2, 3].map((k) => hs[i * 4 + k])
        const [x0, y0] = frame.toLocal(t.t.ring[0])
        const [x1, y1] = frame.toLocal(t.t.ring[2])
        const gx = ((ne + se) - (nw + sw)) / 2 / (x1 - x0) // height gain per metre east
        const gy = ((nw + ne) - (sw + se)) / 2 / (y1 - y0) // and per metre north
        const g = Math.hypot(gx, gy)
        const flat = g < FLAT_SLOPE
        return { x0, y0, w: x1 - x0, d: y1 - y0, z0: (sw + nw + ne + se) / 4, gx, gy, dx: flat ? 0 : -gx / g, dy: flat ? 1 : -gy / g, s: t.s }
      })
      const total = slopes.reduce((n, t) => n + t.s, 0) || 1
      const pick = () => { // tiles with a bigger landslide share throw more debris
        let r = rnd() * total
        for (const t of slopes) { r -= t.s; if (r <= 0) return t }
        return slopes[slopes.length - 1]
      }
      const groundAt = (t, x, y) => t.z0 + t.gx * (x - (t.x0 + t.w / 2)) + t.gy * (y - (t.y0 + t.d / 2))
      const start = (p) => {
        p.t = pick()
        p.ox = p.t.x0 + rnd() * p.t.w
        p.oy = p.t.y0 + rnd() * p.t.d
      }
      // dust: tan clouds boiling up off the moving ground
      pools.push(particlePool(scene, frame, DUST, {
        init(p, first) {
          start(p)
          p.life = between(rnd(), DUST_LIFE_S)
          p.age = first || still ? rnd() * p.life * 0.8 : 0
          p.v = 18 + rnd() * 20
          p.vz = between(rnd(), DUST_RISE_MPS)
          p.rot = rnd() * 6.28
          p.spin = (rnd() - 0.5) * 0.6
          p.variant = Math.floor(rnd() * PUFFS) % PUFFS
          p.shade = rnd()
          return true
        },
        place(p, k, bb) {
          p.image(puffSprite(p.variant))
          p.x = p.ox + p.t.dx * p.v * p.age
          p.y = p.oy + p.t.dy * p.v * p.age
          p.z = groundAt(p.t, p.x, p.y) + 20 + p.vz * p.age
          bb.width = bb.height = Cesium.Math.lerp(DUST_M[0], DUST_M[1], Math.pow(k, 0.6))
          bb.rotation = p.rot + p.spin * p.age
          Cesium.Color.lerp(DUST_DARK, DUST_COLOR, 0.35 + 0.65 * p.shade, c)
          c.alpha = DUST_ALPHA * smooth(0, 0.12, k) * (1 - smooth(0.55, 1, k))
          bb.color = c
        },
      }))
      // boulders: tumbling and hopping down the slope
      pools.push(particlePool(scene, frame, BOULDERS, {
        init(p, first) {
          start(p)
          p.life = between(rnd(), BOULDER_LIFE_S)
          p.age = first || still ? rnd() * p.life * 0.8 : 0
          p.v = between(rnd(), BOULDER_SPEED_MPS)
          p.size = between(rnd() * rnd(), BOULDER_M)
          p.spin = (rnd() - 0.5) * 9
          p.hop = 2.5 + rnd() * 3
          p.variant = Math.floor(rnd() * ROCKS) % ROCKS
          p.shade = 0.55 + 0.45 * rnd()
          return true
        },
        place(p, k, bb) {
          p.image(rockSprite(p.variant))
          const run = p.v * p.age * (0.4 + 0.6 * k) // gathers speed
          p.x = p.ox + p.t.dx * run
          p.y = p.oy + p.t.dy * run
          p.z = groundAt(p.t, p.x, p.y) + p.size * 0.4 + BOULDER_HOP_M * Math.abs(Math.sin(p.age * p.hop))
          bb.width = bb.height = p.size
          bb.rotation = p.spin * p.age
          Cesium.Color.multiplyByScalar(BOULDER_TINT, p.shade, c)
          c.alpha = smooth(0, 0.08, k) * (1 - smooth(0.88, 1, k))
          bb.color = c
        },
      }))
      if (still) for (const pool of pools) pool.step(0)
      scene.requestRender()
    }).catch((e) => window.console.warn('Earth fx: landslide particles failed', e))
  }

  let last = 0
  return {
    t0: performance.now(), ms, live: !still,
    update(now) {
      material.uniforms.progress = still ? 1 : clamp01((now - this.t0) / Math.min(ms, 1000)) // the slope lets go within a second
      material.uniforms.time = still ? 0 : (now - this.t0) / 1000
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      if (!still && dt) for (const pool of pools) pool.step(dt)
    },
    dispose() {
      disposed = true
      if (!scene.isDestroyed()) scene.primitives.remove(sheet)
      for (const pool of pools) pool.destroy()
    },
  }
}
