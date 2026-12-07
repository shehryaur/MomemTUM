/* global Path2D */
// Council sandbox: pure canvas drawing for one agent's phase plan on a flat 2D map of
// Valparaiso. No React, no Cesium. Two steps: buildScene (once per data and canvas size,
// projects everything to canvas pixels) and drawFrame (every animation frame).

export const CANVAS_W = 240 // square: each agent gets one square tile
export const CANVAS_H = 240
export const FPS = 24 // four canvases at once, so a modest cap
export const MS_PER_S = 1000
export const FRAME_MS = MS_PER_S / FPS
export const STEP_MS = 750 // council thinking: one reasoning step appears every STEP_MS
export const HOLD_MS = 1800 // once the trace is complete, the sandbox highlight walks the steps at this pace
export const NAMED_PLACES = 3 // neighbourhood names listed in a step before "and N more"
export const TIE_RATIO = 0.001 // "within 0.1%"

const PAD = 6
const CYCLE_S = 6 // seconds per loop of the story: hazard hits, new tiles flash, turn green
const FLASH_FROM_S = 1.2
const FLASH_TO_S = 2.4
const STILL_T = 3.5 // static frame for reduced motion: new tiles already green, dots mid-way
const FLOW_DOT_SPEED = 0.3
const FLOW_MIN_W = 0.7
const FLOW_MAX_W = 3.2

const COL = {
  bg: '#0b1016',
  land: 'rgba(255,255,255,0.045)',
  boundary: 'rgba(94,234,212,0.35)',
  fire: [251, 146, 60],
  slide: [161, 98, 7],
  water: [56, 140, 255],
  green: [74, 222, 128],
  greenOld: [47, 158, 90],
  flow: [94, 234, 212],
  dest: 'rgba(255,255,255,0.95)',
}
const HI = { dim: 'rgba(5,8,12,0.62)', tile: [255, 255, 255], pulse: 3.2 }
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`

function boundaryPolys(boundary) {
  const out = []
  for (const f of boundary?.features ?? []) {
    const g = f.geometry
    if (g.type === 'Polygon') out.push(g.coordinates)
    else if (g.type === 'MultiPolygon') out.push(...g.coordinates)
  }
  return out
}

function projector(boundary, w, h) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const poly of boundaryPolys(boundary)) {
    for (const [x, y] of poly[0]) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  const kx = Math.cos(((minY + maxY) / 2) * (Math.PI / 180))
  const dx = (maxX - minX) * kx
  const dy = maxY - minY
  const s = Math.min((w - 2 * PAD) / dx, (h - 2 * PAD) / dy)
  const ox = (w - dx * s) / 2
  const oy = (h - dy * s) / 2
  return (lon, lat) => [ox + (lon - minX) * kx * s, oy + (maxY - lat) * s]
}

function ringPath(ring, px) {
  const p = new Path2D()
  ring.forEach(([lon, lat], i) => {
    const [x, y] = px(lon, lat)
    if (i === 0) p.moveTo(x, y)
    else p.lineTo(x, y)
  })
  p.closePath()
  return p
}

const seedOf = (str) => {
  let h = 0
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 65521
  return h
}

// Everything that does not change between frames or between sandbox agents.
export function buildScene(data, w = CANVAS_W, h = CANVAS_H) {
  const px = projector(data.boundary, w, h)
  const boundary = new Path2D()
  for (const poly of boundaryPolys(data.boundary)) boundary.addPath(ringPath(poly[0], px))
  const tiles = {}
  for (const t of data.tiles) {
    const c = t.centroid ?? t.ring[0]
    const [cx, cy] = px(c[0], c[1])
    tiles[t.id] = {
      id: t.id,
      path: ringPath(t.ring, px),
      cx,
      cy,
      slide: t.in_zone?.landslide?.share ?? 0,
      fire: t.in_zone?.wildfire?.share ?? 0,
      flood: Math.max(t.in_zone?.flood_coast?.share ?? 0, t.in_zone?.flood_river?.share ?? 0),
      nb: t.neighbourhood ?? null,
      seed: seedOf(t.id),
    }
  }
  const floods = (data.flood?.polygons ?? []).map((p, i) => ({ path: ringPath(p.ring, px), i }))
  return { w, h, boundary, tiles, floods, list: Object.values(tiles) }
}

// One agent's plan for one phase, reduced to what the canvas needs.
export function buildModel(scene, { prior = [], added = [], flows = [] }) {
  const peak = Math.max(1, ...flows.map((f) => Math.sqrt(f[2] ?? 0)))
  const lines = []
  const dest = new Set()
  flows.forEach(([from, to, people], i) => {
    const a = scene.tiles[from]
    const b = scene.tiles[to]
    if (!a || !b) return
    dest.add(to)
    lines.push({ a, b, w: FLOW_MIN_W + (FLOW_MAX_W - FLOW_MIN_W) * (Math.sqrt(people ?? 0) / peak), off: ((i * 0.37) % 1) })
  })
  return { prior: new Set(prior), added: new Set(added), lines, dest: [...dest].map((id) => scene.tiles[id]).filter(Boolean), sets: new Map() }
}

const hazardCount = (t) => (t.slide > 0) + (t.fire > 0) + (t.flood > 0)

// Tiles a thinking step points at. Exact sets from the plan, except 'hazard' and 'floor',
// which are a picture drawn from the hazard zones (not what the scoreboard counted).
function hiTiles(scene, model, hi) {
  const key = `${hi.kind}|${hi.name ?? ''}`
  if (model.sets.has(key)) return model.sets.get(key)
  const vacated = (t) => model.prior.has(t.id) || model.added.has(t.id)
  let out = []
  if (hi.kind === 'added') out = scene.list.filter((t) => model.added.has(t.id))
  else if (hi.kind === 'prior') out = scene.list.filter((t) => model.prior.has(t.id))
  else if (hi.kind === 'dest' || hi.kind === 'flows') out = model.dest
  else if (hi.kind === 'hazard') out = scene.list.filter((t) => !vacated(t) && (t.slide > 0 || t.fire > 0))
  else if (hi.kind === 'floor') out = scene.list.filter((t) => !vacated(t) && hazardCount(t) >= 2)
  else if (hi.kind === 'worst') out = scene.list.filter((t) => t.nb && t.nb === hi.name)
  model.sets.set(key, out)
  return out
}

function drawFlows(ctx, model, t, bright) {
  ctx.lineCap = 'round'
  for (const l of model.lines) {
    ctx.strokeStyle = rgba(COL.flow, bright ? 0.7 : 0.25)
    ctx.lineWidth = l.w
    ctx.beginPath()
    ctx.moveTo(l.a.cx, l.a.cy)
    ctx.lineTo(l.b.cx, l.b.cy)
    ctx.stroke()
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.95)' : rgba(COL.flow, 0.95)
    for (let j = 0; j < 2; j++) {
      const p = (t * FLOW_DOT_SPEED + l.off + j * 0.5) % 1
      ctx.beginPath()
      ctx.arc(l.a.cx + (l.b.cx - l.a.cx) * p, l.a.cy + (l.b.cy - l.a.cy) * p, l.w * 0.5 + (bright ? 1.6 : 1), 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

// Dim the whole map, then light up what the current thinking step refers to.
function drawHighlight(ctx, scene, model, t, hi) {
  ctx.fillStyle = HI.dim
  ctx.fillRect(0, 0, scene.w, scene.h)
  ctx.strokeStyle = COL.boundary
  ctx.lineWidth = 0.75
  ctx.stroke(scene.boundary)
  const a = 0.6 + 0.3 * Math.sin(t * HI.pulse)
  if (hi.kind === 'flows') drawFlows(ctx, model, t, true)
  for (const tile of hiTiles(scene, model, hi)) {
    if (hi.kind === 'hazard') {
      ctx.fillStyle = tile.fire > 0 ? rgba(COL.fire, a) : rgba(COL.slide, Math.min(1, a + 0.2))
    } else if (hi.kind === 'floor') ctx.fillStyle = `rgba(248,113,113,${a})`
    else if (hi.kind === 'prior') ctx.fillStyle = rgba(COL.greenOld, Math.min(1, a + 0.2))
    else if (hi.kind === 'added') ctx.fillStyle = rgba(COL.green, a)
    else ctx.fillStyle = rgba(HI.tile, a)
    ctx.fill(tile.path)
    if (hi.kind === 'worst' || hi.kind === 'dest' || hi.kind === 'flows') {
      ctx.strokeStyle = 'rgba(255,255,255,0.95)'
      ctx.lineWidth = 1.5
      ctx.stroke(tile.path)
    }
  }
  if (hi.kind === 'worst') {
    // a ring around the neighbourhood so a single small tile is still easy to find
    for (const tile of hiTiles(scene, model, hi)) {
      ctx.strokeStyle = `rgba(255,255,255,${a})`
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(tile.cx, tile.cy, 9 + 3 * Math.sin(t * HI.pulse), 0, Math.PI * 2)
      ctx.stroke()
    }
  }
}

function fillHazard(ctx, tile, t) {
  if (tile.slide > 0) {
    const wave = 0.72 + 0.28 * Math.sin(t * 1.3 - tile.cy * 0.09) // slow slump shimmer, travelling downhill
    ctx.fillStyle = rgba(COL.slide, Math.min(0.9, (0.18 + 0.6 * tile.slide) * wave))
    ctx.fill(tile.path)
  }
  if (tile.fire > 0) {
    const flick = 0.62 + 0.38 * Math.sin(t * 9 + tile.seed) * Math.sin(t * 13.7 + tile.seed * 1.7)
    ctx.fillStyle = rgba(COL.fire, Math.min(0.95, (0.15 + 0.55 * tile.fire) * flick))
    ctx.fill(tile.path)
  }
}

// hi (optional): { kind: 'added' | 'prior' | 'flows' | 'dest' | 'hazard' | 'floor' | 'worst', name }
export function drawFrame(ctx, scene, model, seconds, still = false, hi = null) {
  const t = still ? STILL_T : seconds
  const u = still ? STILL_T : seconds % CYCLE_S
  ctx.clearRect(0, 0, scene.w, scene.h)
  ctx.fillStyle = COL.bg
  ctx.fillRect(0, 0, scene.w, scene.h)
  ctx.fillStyle = COL.land
  ctx.fill(scene.boundary)

  // water: ripple on every flood polygon
  for (const f of scene.floods) {
    ctx.fillStyle = rgba(COL.water, 0.2 + 0.12 * Math.sin(t * 2 + f.i * 0.9))
    ctx.fill(f.path)
  }

  for (const tile of scene.list) {
    if (model.prior.has(tile.id)) {
      ctx.fillStyle = rgba(COL.greenOld, 0.55)
      ctx.fill(tile.path)
    } else if (model.added.has(tile.id)) {
      if (u < FLASH_FROM_S) fillHazard(ctx, tile, t)
      else if (u < FLASH_TO_S) {
        ctx.fillStyle = `rgba(255,255,255,${0.45 + 0.5 * Math.sin(u * 16)})`
        ctx.fill(tile.path)
      } else {
        ctx.fillStyle = rgba(COL.green, 0.85)
        ctx.fill(tile.path)
      }
    } else fillHazard(ctx, tile, t)
  }

  // flows: faint line plus dots moving source -> destination
  drawFlows(ctx, model, t, false)

  // destination tiles outlined white
  ctx.strokeStyle = COL.dest
  ctx.lineWidth = 1
  for (const d of model.dest) ctx.stroke(d.path)

  ctx.strokeStyle = COL.boundary
  ctx.lineWidth = 0.75
  ctx.stroke(scene.boundary)
  if (hi) drawHighlight(ctx, scene, model, t, hi)
}
