import * as Cesium from 'cesium'
import { addScaledBatch, mesh, cyl } from './models3d.js'

// Citizens layer: one small 3D figure ("dot") per DOT_RESIDENTS residents (people.json), all in one batched primitive. Dots move from vacated source tiles to
// destination tiles phase by phase, and pulse red while they are still in a tile that touches an active hazard.
// Dot counts are for tests and e2e only; the UI shows people numbers from the scoreboard, never dots x DOT_RESIDENTS.

const HAZARDS = ['landslide', 'wildfire', 'flood_coast', 'flood_river']
const LIFT_M = 25 // dots float this far above the sampled tile ground
const ARC_MIN_M = 300
const ARC_MAX_M = 600
const DEFAULT_MS = 3500
const STAGGER = 0.25 // share of the move time over which departures are spread
const PULSE_MS = 1200
const TRIES = 24 // rejection-sampling attempts for a point inside a tile ring
const FIGURE_M = 10 // figure height in metres up close
const FIGURE_PX = 10 // and it never gets shorter than this on screen
const SIZE_PULSE = 0.5 // a pulsing figure grows by up to this share
const PULSE_DIM = 0.85 // its red dips to this brightness
const PULSE_GLOW = 0.3 // and lightens by this much at the peak
const RED_BOOST = 1.3 // figures in a shown hazard stand taller, so the red reads between buildings
export const DOT_COLORS = { calm: '#5eead4', moved: '#86efac' } // at home, and moved to a new home (the legend shows the same two)
const CALM = Cesium.Color.fromCssColorString(DOT_COLORS.calm)
const MOVED = Cesium.Color.fromCssColorString(DOT_COLORS.moved)
const RED = Cesium.Color.fromCssColorString('#ff3b3b')

// Seeded uniform [0,1): mulberry32 on (seed, salt), so every dot gets the same numbers on every run.
function unit(seed, salt = 0) {
  let a = (Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0
  a = (a + 0x6d2b79f5) >>> 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function inRing(ring, x, y) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

// A deterministic point inside the ring, seeded by the dot index (falls back to the ring's mean point).
export function jitterInRing(ring, seed) {
  const xs = ring.map((c) => c[0])
  const ys = ring.map((c) => c[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  for (let k = 0; k < TRIES; k++) {
    const x = x0 + (x1 - x0) * unit(seed, 2 * k + 1)
    const y = y0 + (y1 - y0) * unit(seed, 2 * k + 2)
    if (inRing(ring, x, y)) return [x, y]
  }
  return [(x0 + x1) / 2, (y0 + y1) / 2]
}

// Which dot goes to which destination tile.
// dots: [[lon, lat, tileId], ...]; flows: [{from, to, people}]; vacated: tile ids. Returns { to, unassigned } where
// to[i] is the destination tile id of dot i, or null when the dot stays (its tile is not vacated, or it is vacated
// but no flow leaves it: counted in `unassigned`).
// Rule, per vacated source tile s: its n dots are split over the flows leaving s in proportion to flow people
// (flows to the same tile are summed), by largest remainder, so each flow gets n * people / (people leaving s)
// dots to within 1, and the shares add up to exactly n. Dots are handed out in index order, flows in order of
// destination id, ties on the remainder go to the earlier flow: same input, same output.
export function allocateDots(dots, flows, vacated) {
  const vac = new Set(vacated)
  const bySource = new Map()
  dots.forEach((d, i) => {
    if (vac.has(d[2])) {
      if (!bySource.has(d[2])) bySource.set(d[2], [])
      bySource.get(d[2]).push(i)
    }
  })
  const out = new Map()
  for (const f of flows) {
    if (!(f.people > 0) || !bySource.has(f.from)) continue
    if (!out.has(f.from)) out.set(f.from, new Map())
    const m = out.get(f.from)
    m.set(f.to, (m.get(f.to) ?? 0) + f.people)
  }
  const to = new Array(dots.length).fill(null)
  let unassigned = 0
  for (const [src, idx] of bySource) {
    const legs = [...(out.get(src) ?? new Map())].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    if (!legs.length) {
      unassigned += idx.length
      continue
    }
    const total = legs.reduce((s, l) => s + l[1], 0)
    const exact = legs.map((l) => (idx.length * l[1]) / total)
    const quota = exact.map(Math.floor)
    let left = idx.length - quota.reduce((s, q) => s + q, 0)
    const order = exact.map((e, k) => k).sort((a, b) => exact[b] - quota[b] - (exact[a] - quota[a]) || a - b)
    for (const k of order) {
      if (left <= 0) break
      quota[k]++
      left--
    }
    let at = 0
    legs.forEach((l, k) => {
      for (let c = 0; c < quota[k]; c++) to[idx[at++]] = l[0]
    })
  }
  return { to, unassigned }
}

// One shared person: a tapered body with a round head, white so the per-figure tint gives the colour.
function figure() {
  const m = mesh()
  cyl(m, 0, 0, 0, 1.9, 6.6, [0.8, 0.8, 0.8], 5, 1)
  cyl(m, 0, 0, 6.8, 1.7, 3.2, [1, 1, 1], 5, 1.5)
  return m
}

const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2)
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export function addPeople(scene, people, data, ground) {
  const dots = people.dots
  const n = dots.length
  const tileById = data.tileById
  const lift = (tile) => (ground?.get?.(tile) ?? 0) + LIFT_M
  const tmp = new Cesium.Cartesian3()
  const flash = Cesium.Color.clone(RED)

  const homeTile = dots.map((d) => d[2])
  const tile = homeTile.slice() // tile each dot is heading for (its own tile until it is moved)
  const lastDest = new Array(n).fill(null) // remembered destinations, for phases whose flows only list their own moves
  const cur = { lon: new Float64Array(n), lat: new Float64Array(n), h: new Float64Array(n) }
  const tgt = { lon: new Float64Array(n), lat: new Float64Array(n), h: new Float64Array(n) }
  const from = { lon: new Float64Array(n), lat: new Float64Array(n), h: new Float64Array(n) }
  const delay = new Float64Array(n)
  const peak = new Float64Array(n)
  const flying = new Uint8Array(n)
  const exposed = new Uint8Array(n)
  const home = new Float64Array(n * 3) // where each figure's geometry sits; moves are shifts from here
  const items = []
  const body = figure()
  let nFlying = 0
  let nExposed = 0
  let hazard = null
  let visible = true
  let startedAt = 0
  let duration = DEFAULT_MS
  let settle = null
  let alive = true

  for (let i = 0; i < n; i++) {
    const [lon, lat] = dots[i]
    const h = lift(homeTile[i])
    cur.lon[i] = tgt.lon[i] = lon
    cur.lat[i] = tgt.lat[i] = lat
    cur.h[i] = tgt.h[i] = h
    peak[i] = ARC_MIN_M + (ARC_MAX_M - ARC_MIN_M) * unit(i, 901)
    delay[i] = unit(i, 902) * STAGGER
    const pos = Cesium.Cartesian3.fromDegrees(lon, lat, h)
    home.set([pos.x, pos.y, pos.z], i * 3)
    items.push({ id: i, pos, mesh: body, tint: CALM })
  }
  const batch = addScaledBatch(scene, scene.primitives, items, { ref: FIGURE_M, minPx: FIGURE_PX, allowPicking: false })

  const place = (i) => {
    Cesium.Cartesian3.fromDegrees(cur.lon[i], cur.lat[i], cur.h[i], undefined, tmp)
    batch.setShift(i, tmp.x - home[i * 3], tmp.y - home[i * 3 + 1], tmp.z - home[i * 3 + 2])
  }
  const isRed = (i) => exposed[i] === 1 && flying[i] === 0
  const paint = (i) => {
    const red = isRed(i)
    batch.setTint(i, red ? RED : tile[i] !== homeTile[i] ? MOVED : CALM)
    batch.setBoost(i, red ? RED_BOOST : 1)
  }
  const paintAll = () => {
    for (let i = 0; i < n; i++) paint(i)
  }

  const zonesOf = () => (hazard === 'all' ? HAZARDS : hazard ? [hazard] : [])
  const computeExposed = () => {
    const zones = zonesOf()
    nExposed = 0
    for (let i = 0; i < n; i++) {
      const z = tileById[tile[i]]?.in_zone
      exposed[i] = zones.some((k) => (z?.[k]?.share ?? 0) > 0) ? 1 : 0
      nExposed += exposed[i]
    }
  }
  const pulsing = () => visible && !reducedMotion() && nExposed > 0 && hazard !== null

  const finish = () => {
    if (settle) settle(true)
    settle = null
  }

  const frame = () => {
    if (!alive || scene.isDestroyed()) return
    const moving = nFlying > 0
    const pulse = pulsing()
    if (!moving && !pulse) return
    const now = performance.now()
    if (moving) {
      const t = now - startedAt
      const span = duration * (1 - STAGGER)
      for (let i = 0; i < n; i++) {
        if (!flying[i]) continue
        const raw = (t - delay[i] * duration) / span
        if (raw >= 1) {
          flying[i] = 0
          nFlying--
          cur.lon[i] = tgt.lon[i]
          cur.lat[i] = tgt.lat[i]
          cur.h[i] = tgt.h[i]
          place(i)
          paint(i)
          continue
        }
        const u = ease(Math.max(0, raw))
        cur.lon[i] = from.lon[i] + (tgt.lon[i] - from.lon[i]) * u
        cur.lat[i] = from.lat[i] + (tgt.lat[i] - from.lat[i]) * u
        cur.h[i] = from.h[i] + (tgt.h[i] - from.h[i]) * u + peak[i] * 4 * u * (1 - u)
        place(i)
      }
      if (nFlying === 0) finish()
    }
    if (pulse) {
      const k = 0.5 + 0.5 * Math.sin((2 * Math.PI * now) / PULSE_MS)
      const lit = PULSE_DIM + (1 - PULSE_DIM) * k
      flash.red = RED.red * lit
      flash.green = RED.green * lit + PULSE_GLOW * k
      flash.blue = RED.blue * lit + PULSE_GLOW * k
      for (let i = 0; i < n; i++) {
        if (!isRed(i)) continue
        batch.setTint(i, flash)
        batch.setBoost(i, RED_BOOST + SIZE_PULSE * k)
      }
    }
    scene.requestRender()
  }
  scene.preRender.addEventListener(frame)

  const api = {
    setPhase(phase, { animate = true, ms = DEFAULT_MS } = {}) {
      if (!alive) return Promise.resolve(false)
      const vacated = phase?.vacated ?? []
      const vac = new Set(vacated)
      const alloc = allocateDots(dots, phase?.flows ?? [], vacated)
      const jump = !animate || ms <= 0 || reducedMotion()
      finish()
      startedAt = performance.now()
      duration = ms
      for (let i = 0; i < n; i++) {
        if (flying[i]) { // a move still in flight restarts from where the dot is now
          from.lon[i] = cur.lon[i]
          from.lat[i] = cur.lat[i]
          from.h[i] = cur.h[i]
        }
        if (alloc.to[i]) lastDest[i] = alloc.to[i]
        const dest = vac.has(homeTile[i]) ? alloc.to[i] ?? lastDest[i] : null
        const next = dest ?? homeTile[i]
        if (next === tile[i] && !(flying[i] && jump)) continue
        if (flying[i]) {
          flying[i] = 0
          nFlying--
        }
        tile[i] = next
        if (dest && tileById[dest]) {
          const [lon, lat] = jitterInRing(tileById[dest].ring, i)
          tgt.lon[i] = lon
          tgt.lat[i] = lat
        } else {
          tgt.lon[i] = dots[i][0]
          tgt.lat[i] = dots[i][1]
        }
        tgt.h[i] = lift(next)
        if (jump) {
          cur.lon[i] = tgt.lon[i]
          cur.lat[i] = tgt.lat[i]
          cur.h[i] = tgt.h[i]
          place(i)
        } else {
          from.lon[i] = cur.lon[i]
          from.lat[i] = cur.lat[i]
          from.h[i] = cur.h[i]
          flying[i] = 1
          nFlying++
        }
      }
      computeExposed()
      paintAll()
      scene.requestRender()
      if (nFlying === 0) return Promise.resolve(true)
      return new Promise((resolve) => {
        settle = resolve
      })
    },
    setHazard(h) {
      hazard = h ?? null
      computeExposed()
      paintAll()
      scene.requestRender()
    },
    setVisible(v) {
      visible = !!v
      batch.prim.show = visible
      scene.requestRender()
    },
    destroy() {
      if (!alive) return
      alive = false
      finish()
      scene.preRender.removeEventListener(frame)
      batch.destroy()
      if (!scene.isDestroyed()) scene.primitives.remove(batch.prim)
    },
    // Dot counts (each dot stands for about DOT_RESIDENTS residents): for tests and e2e, never shown as people.
    counts() {
      let moved = 0
      for (let i = 0; i < n; i++) if (tile[i] !== homeTile[i]) moved++
      return { dots: n, moved, exposed: nExposed }
    },
  }
  return api
}
