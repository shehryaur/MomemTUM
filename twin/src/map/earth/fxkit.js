import * as Cesium from 'cesium'
import { hash01, NOISE_GLSL } from './util'

// Shared kit for the game-style hazard effects: procedural canvas sprites, a recycled billboard particle pool in a
// local east-north-up frame, the "hero" spot of each hazard zone (where the camera goes and the particles play) and
// one shared colour grade. Everything here is visual only: no number in it is a data value.

// ---------------------------------------------------------------- sprites (drawn once per page, shared)
const cache = new Map()
const sprite = (id, w, h, draw) => {
  if (!cache.has(id)) {
    const canvas = window.document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    draw(canvas.getContext('2d'), w, h)
    cache.set(id, { id: `earthfx-${id}`, canvas })
  }
  return cache.get(id)
}
const blob = (g, x, y, rx, ry, stops) => {
  g.save()
  g.translate(x, y)
  g.scale(rx / 50, ry / 50)
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 50)
  for (const [at, css] of stops) grad.addColorStop(at, css)
  g.fillStyle = grad
  g.beginPath()
  g.arc(0, 0, 50, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

// A flame: several tongues of fire on a hot base, white-yellow core to red tips. `variant` picks one of FLAMES shapes.
export const FLAMES = 6
export const flameSprite = (variant) => sprite(`flame${variant}`, 96, 176, (g, w, h) => {
  g.globalCompositeOperation = 'lighter'
  const r = (i) => hash01(variant * 31 + i * 7 + 3)
  for (let j = 0; j < 11; j++) {
    const off = r(j) - 0.5
    const cx = w / 2 + off * 62
    const tall = (70 + r(j + 20) * 95) * (1 - Math.abs(off) * 0.9) // tallest in the middle: a bonfire, not a comb
    const wide = 13 + r(j + 40) * 13
    blob(g, cx, h - 8 - tall * 0.45, wide, tall * 0.55, [[0, 'rgba(255,170,40,0.55)'], [0.45, 'rgba(255,90,10,0.35)'], [1, 'rgba(200,20,0,0)']])
    blob(g, cx + (r(j + 60) - 0.5) * 6, h - 8 - tall * 0.22, wide * 0.6, tall * 0.26, [[0, 'rgba(255,240,170,0.7)'], [0.5, 'rgba(255,190,60,0.35)'], [1, 'rgba(255,120,0,0)']])
  }
  blob(g, w / 2, h - 16, 44, 26, [[0, 'rgba(255,250,215,0.95)'], [0.4, 'rgba(255,205,80,0.7)'], [1, 'rgba(255,110,0,0)']])
})

// A soft lumpy puff, white: tint it for smoke, dust, spray or foam.
export const PUFFS = 3
export const puffSprite = (variant) => sprite(`puff${variant}`, 128, 128, (g) => {
  const r = (i) => hash01(variant * 53 + i * 11 + 5)
  for (let j = 0; j < 16; j++) {
    const a = r(j) * Math.PI * 2
    const d = r(j + 30) * 30
    const rad = 20 + r(j + 60) * 22
    blob(g, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rad, rad, [[0, 'rgba(255,255,255,0.2)'], [0.55, 'rgba(255,255,255,0.1)'], [1, 'rgba(255,255,255,0)']])
  }
})

export const glowSprite = () => sprite('glow', 64, 64, (g) => {
  blob(g, 32, 32, 32, 32, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']])
})

// A boulder: an irregular lit rock, light grey so it can be tinted to the slope's earth.
export const ROCKS = 3
export const rockSprite = (variant) => sprite(`rock${variant}`, 64, 64, (g) => {
  const r = (i) => hash01(variant * 17 + i * 13 + 9)
  g.beginPath()
  for (let j = 0; j < 9; j++) {
    const a = (j / 9) * Math.PI * 2
    const d = 20 + r(j) * 10
    const x = 32 + Math.cos(a) * d
    const y = 32 + Math.sin(a) * d
    if (j) g.lineTo(x, y); else g.moveTo(x, y)
  }
  g.closePath()
  const grad = g.createLinearGradient(14, 8, 50, 58)
  grad.addColorStop(0, '#f2ece2')
  grad.addColorStop(0.55, '#a59c90')
  grad.addColorStop(1, '#3d3833')
  g.fillStyle = grad
  g.fill()
  g.lineWidth = 2
  g.strokeStyle = 'rgba(20,14,10,0.85)'
  g.stroke()
})

// ---------------------------------------------------------------- local frame
const M_PER_DEG_LAT = 110540
const M_PER_DEG_LON = 111320
export function localFrame(center, height = 0) {
  const [lon0, lat0] = center
  const kx = M_PER_DEG_LON * Math.cos(Cesium.Math.toRadians(lat0))
  const matrix = Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(lon0, lat0, height))
  return {
    matrix, height,
    toLocal: ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * M_PER_DEG_LAT],
    toLonLat: ([x, y]) => [lon0 + x / kx, lat0 + y / M_PER_DEG_LAT],
  }
}

// ---------------------------------------------------------------- particle pool
// A fixed set of billboards (sized in metres) that are recycled, never added or removed while the effect runs.
// Each particle: { x, y, z (metres in the frame), age, life, ... }. init(p, first) (re)starts one and may return
// false to keep it hidden for now; place(p, k, bb, dt) moves and styles it (k = age / life).
export function particlePool(scene, frame, count, { init, place }) {
  const col = scene.primitives.add(new Cesium.BillboardCollection({ blendOption: Cesium.BlendOption.TRANSLUCENT }))
  const list = []
  const p3 = new Cesium.Cartesian3()
  for (let i = 0; i < count; i++) {
    const bb = col.add({ show: false, sizeInMeters: true, position: Cesium.Cartesian3.ZERO, color: Cesium.Color.WHITE })
    const p = { i, bb, age: 0, life: 1, x: 0, y: 0, z: 0, on: false, img: null }
    p.image = (img) => {
      if (p.img === img) return
      p.img = img
      bb.setImage(img.id, img.canvas)
    }
    list.push(p)
    p.on = init(p, true) !== false
  }
  return {
    col, list,
    step(dt) {
      for (const p of list) {
        if (!p.on) {
          p.on = init(p, false) !== false
          if (!p.on) { if (p.bb.show) p.bb.show = false; continue }
        }
        p.age += dt
        if (p.age >= p.life) {
          p.on = init(p, false) !== false
          if (!p.on) { p.bb.show = false; continue }
        }
        place(p, p.age / p.life, p.bb, dt)
        p.bb.position = Cesium.Matrix4.multiplyByPoint(frame.matrix, Cesium.Cartesian3.fromElements(p.x, p.y, p.z, p3), p3)
        if (!p.bb.show) p.bb.show = true
      }
    },
    destroy() {
      if (!scene.isDestroyed() && !col.isDestroyed()) scene.primitives.remove(col)
    },
  }
}

// ---------------------------------------------------------------- hero spot of a zone
// Where the camera goes and where the particles play: a real place picked from the layers, never an invented one.
//   floods              the flood polygon with the most buildings on and around it (largest when there are none)
//   wildfire, landslide the tile with the most residents in the zone today
// Returns { center: [lon, lat], points: [[lon, lat], ...] } or null.
const FLOOD_NEAR_DEG = 0.003 // buildings this close to a polygon's box count as "around it"
const heroCache = new WeakMap()
const ringArea = (ring) => {
  let a = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    a += x1 * y2 - x2 * y1
  }
  return Math.abs(a) / 2
}
const mid = (ring) => {
  const lons = ring.map((p) => p[0])
  const lats = ring.map((p) => p[1])
  return [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2]
}
export function zoneHero(h, data, fp) {
  const key = `${h}:${fp ? 1 : 0}`
  if (!heroCache.has(data)) heroCache.set(data, new Map())
  const byKey = heroCache.get(data)
  if (byKey.has(key)) return byKey.get(key)
  let hero = null
  if (h === 'flood_coast' || h === 'flood_river') {
    const polys = (data.flood?.polygons ?? []).filter((p) => p.hazard === h)
    let best = null
    for (const p of polys) {
      const lons = p.ring.map((q) => q[0])
      const lats = p.ring.map((q) => q[1])
      const w = Math.min(...lons) - FLOOD_NEAR_DEG, e = Math.max(...lons) + FLOOD_NEAR_DEG
      const s = Math.min(...lats) - FLOOD_NEAR_DEG, n = Math.max(...lats) + FLOOD_NEAR_DEG
      let near = 0
      if (fp) for (let i = 0; i < fp.lon.length; i++) if (fp.lon[i] > w && fp.lon[i] < e && fp.lat[i] > s && fp.lat[i] < n) near++
      const score = ringArea(p.ring) * (1 + near)
      if (!best || score > best.score) best = { score, p }
    }
    if (best) hero = { center: mid(best.p.ring), points: best.p.ring }
  } else {
    let best = null
    for (const t of data.tiles ?? []) {
      const z = t.in_zone?.[h]
      if (!z || !(z.share > 0)) continue
      if (!best || z.residents > best.in_zone[h].residents) best = t
    }
    if (best) hero = { center: mid(best.ring), points: best.ring }
  }
  byKey.set(key, hero)
  return hero
}

// ---------------------------------------------------------------- shared colour grade
// One post-process stage for whichever hazard plays: a darker, tinted, smoky picture with a vignette, optional rain
// streaks and lightning, and the scene's own bloom switched on so fire glows. Hot (fire-coloured) pixels keep their
// brightness. remove() restores the scene exactly.
export const GRADES = {
  wildfire: { shadow: [0.95, 0.42, 0.30], high: [1.25, 0.78, 0.50], dark: 0.5, vignette: 0.6, haze: 0.55, hazeTint: [0.30, 0.10, 0.05], keep: 1, rain: 0, storm: 0, bloom: true },
  flood_coast: { shadow: [0.52, 0.66, 0.86], high: [0.72, 0.86, 1.0], dark: 0.34, vignette: 0.55, haze: 0.36, hazeTint: [0.20, 0.25, 0.32], keep: 0, rain: 1, storm: 1, bloom: false },
  flood_river: { shadow: [0.56, 0.66, 0.80], high: [0.76, 0.86, 0.96], dark: 0.32, vignette: 0.55, haze: 0.36, hazeTint: [0.22, 0.26, 0.30], keep: 0, rain: 1, storm: 1, bloom: false },
  landslide: { shadow: [0.92, 0.74, 0.52], high: [1.06, 0.92, 0.72], dark: 0.24, vignette: 0.5, haze: 0.42, hazeTint: [0.52, 0.42, 0.30], keep: 0, rain: 0.45, storm: 0, bloom: false },
}
const BLOOM = { contrast: 119, brightness: -0.32, delta: 1, sigma: 3.4, stepSize: 4.5, glowOnly: false }
const GRADE_IN_S = 0.7

export function makeGrade(scene, still) {
  let stage = null
  let g = null
  let amount = 0
  let time = 0
  let flash = 0
  let bloomWas = null
  const v3 = (a) => new Cesium.Cartesian3(a[0], a[1], a[2])
  const ensure = () => {
    if (stage) return
    stage = scene.postProcessStages.add(new Cesium.PostProcessStage({
      name: `earthGrade${Date.now()}`,
      fragmentShader: `
        uniform sampler2D colorTexture;
        uniform float amount;
        uniform float time;
        uniform float dark;
        uniform float vignette;
        uniform float haze;
        uniform float keep;
        uniform float rain;
        uniform float flash;
        uniform vec3 shadowTint;
        uniform vec3 highTint;
        uniform vec3 hazeTint;
        in vec2 v_textureCoordinates;${NOISE_GLSL}
        float rainLayer(vec2 uv, float columns, float speed) {
          vec2 p = vec2(uv.x + uv.y * 0.16, uv.y);
          float col = floor(p.x * columns);
          float r = earthHash(vec2(col, 1.7));
          float y = fract(p.y * (1.4 + r) + time * speed * (0.7 + 0.6 * r) + r * 7.0);
          return smoothstep(0.90, 1.0, y) * step(0.5, earthHash(vec2(col, 9.1)));
        }
        void main() {
          vec2 uv = v_textureCoordinates;
          vec3 c = texture(colorTexture, uv).rgb;
          float lum = dot(c, vec3(0.299, 0.587, 0.114));
          vec3 col = c * mix(shadowTint, highTint, smoothstep(0.1, 0.8, lum)) * (1.0 - dark);
          vec2 hp = vec2(uv.x * 2.4 + time * 0.045, uv.y * 3.2 - time * 0.03);
          float hz = clamp(0.55 + 0.45 * earthFbm(hp), 0.0, 1.0) * smoothstep(0.15, 1.0, uv.y);
          col = mix(col, hazeTint, haze * hz);
          float hot = smoothstep(0.5, 0.72, c.r - c.b) * smoothstep(0.6, 0.9, c.r);
          col = mix(col, c * 1.12, hot * keep);
          col *= 1.0 - vignette * smoothstep(0.35, 0.85, length(uv - 0.5));
          float drops = rainLayer(uv, 190.0, 2.6) * 0.5 + rainLayer(uv + 0.37, 330.0, 3.4) * 0.3;
          col += vec3(0.75, 0.84, 0.95) * drops * rain * 0.5;
          col += flash * vec3(0.6, 0.7, 0.9) * (0.35 + 0.65 * uv.y);
          out_FragColor = vec4(mix(c, min(col, vec3(1.0)), amount), 1.0);
        }`,
      uniforms: {
        amount: () => amount, time: () => time, flash: () => flash,
        dark: () => g.dark, vignette: () => g.vignette, haze: () => g.haze, keep: () => g.keep, rain: () => (still ? 0 : g.rain),
        shadowTint: () => g.shadowV, highTint: () => g.highV, hazeTint: () => g.hazeV,
      },
    }))
  }
  const bloomOn = (on) => {
    const bloom = scene.postProcessStages.bloom
    if (!bloom) return
    if (on && !bloomWas) {
      bloomWas = { enabled: bloom.enabled }
      for (const k of Object.keys(BLOOM)) { bloomWas[k] = bloom.uniforms[k]; bloom.uniforms[k] = BLOOM[k] }
      bloom.enabled = true
    } else if (!on && bloomWas) {
      for (const k of Object.keys(BLOOM)) bloom.uniforms[k] = bloomWas[k]
      bloom.enabled = bloomWas.enabled
      bloomWas = null
    }
  }
  return {
    set(name) {
      const next = GRADES[name]
      if (!next || scene.isDestroyed()) return
      g = { ...next, shadowV: v3(next.shadow), highV: v3(next.high), hazeV: v3(next.hazeTint) }
      amount = still ? 1 : 0
      ensure()
      bloomOn(!!next.bloom)
    },
    update(dt, secs) {
      if (!stage) return
      time = secs
      amount = Math.min(1, amount + dt / GRADE_IN_S)
      // lightning: a short double flash every few seconds while a storm grade is on
      const beat = secs % 3.7
      flash = g.storm && !still ? 0.5 * Math.max(0, 1 - Math.abs(beat - 0.55) * 14) + 0.75 * Math.max(0, 1 - Math.abs(beat - 0.8) * 9) : 0
    },
    active: () => !!stage,
    remove() {
      if (scene.isDestroyed()) return
      if (stage) scene.postProcessStages.remove(stage)
      stage = null
      bloomOn(false)
    },
  }
}
