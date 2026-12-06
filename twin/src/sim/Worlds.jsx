import { useEffect, useRef } from 'react'
import {
  HAZARDS, HAZARD_SHORT, WORLD_ICON, WORLD_LABEL, floodTotal, fmt, sourceFile, srcPath, stepOf,
} from './simData'

// Equal-area-enough projection of the 624 tiles: longitude is scaled by cos(lat)
// so the city keeps its shape, then fitted into the canvas with equal margins.
export function projectTiles(tiles, width = 300, height = 210, pad = 8) {
  let lon0 = Infinity, lon1 = -Infinity, lat0 = Infinity, lat1 = -Infinity
  for (const t of tiles) {
    for (const [lon, lat] of t.ring) {
      if (lon < lon0) lon0 = lon
      if (lon > lon1) lon1 = lon
      if (lat < lat0) lat0 = lat
      if (lat > lat1) lat1 = lat
    }
  }
  if (!Number.isFinite(lon0)) return { width, height, tiles: [] }
  const kx = Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180)
  const spanX = (lon1 - lon0) * kx || 1e-9
  const spanY = lat1 - lat0 || 1e-9
  const scale = Math.min((width - 2 * pad) / spanX, (height - 2 * pad) / spanY)
  const ox = (width - spanX * scale) / 2
  const oy = (height - spanY * scale) / 2
  return {
    width,
    height,
    tiles: tiles.map((t) => ({
      id: t.id,
      points: t.ring.map(([lon, lat]) => [ox + (lon - lon0) * kx * scale, height - oy - (lat - lat0) * scale]),
    })),
  }
}

function paint(canvas, geom, step, tileById) {
  if (!canvas || !geom.tiles.length) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(geom.width * dpr)
  canvas.height = Math.round(geom.height * dpr)
  const g = canvas.getContext('2d')
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.fillStyle = '#070d16'
  g.fillRect(0, 0, geom.width, geom.height)
  const vacated = new Set(step?.vacated ?? [])
  const built = new Set((step?.built ?? []).map((b) => b.tile))
  const fill = (t, color) => {
    g.beginPath()
    for (const [x, y] of t.points) g.lineTo(x, y)
    g.closePath()
    g.fillStyle = color
    g.fill()
  }
  for (const t of geom.tiles) {
    if (vacated.has(t.id)) continue
    const tile = tileById[t.id]
    const inZone = HAZARDS.some((h) => (tile?.in_zone?.[h]?.residents ?? 0) > 0)
    fill(t, inZone ? '#7c2d12' : '#1e293b')
  }
  for (const t of geom.tiles) if (vacated.has(t.id)) fill(t, '#15803d')
  for (const t of geom.tiles) if (built.has(t.id)) fill(t, '#0d9488')
  g.strokeStyle = 'rgba(148, 163, 184, 0.14)'
  g.lineWidth = 0.4
  g.beginPath()
  for (const t of geom.tiles) {
    t.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.closePath()
  }
  g.stroke()
}

function counterTitle(sim, world, step, h) {
  return step
    ? `source: ${srcPath(sim, world, step, `scoreboard.after.${h}`)} · ${sim.meta?.replay_note ?? ''}`
    : `source: ${sourceFile(sim)} · today.after.${h}`
}

const whole = (n) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? n : Math.round(n))

export function WorldCard({ sim, world, step, geom, tileById }) {
  const canvas = useRef(null)
  const s = stepOf(sim, world, step)
  const after = s?.scoreboard?.after ?? sim.today?.after ?? {}
  const title = world === 'hybrid' && s?.pick_reason ? s.pick_reason : `${WORLD_LABEL[world]} sandbox · step ${step}`
  useEffect(() => { paint(canvas.current, geom, s, tileById) }, [geom, s, tileById])
  return (
    <article className="sim-card" data-testid={`sim-world-${world}`} data-world={world}>
      <header className="sim-card-head">
        <span className="sim-icon" aria-hidden="true">{WORLD_ICON[world]}</span>
        <b>{WORLD_LABEL[world]}</b>
        {world === 'hybrid' && s?.picked_from && (
          <span className="sim-pick-tag" title={`source: ${srcPath(sim, world, step, 'picked_from')}`}>
            from {s.picked_from}
          </span>
        )}
      </header>
      <canvas ref={canvas} className="sim-map" role="img" aria-label={`${WORLD_LABEL[world]} world at step ${step}: vacated tiles, new homes and tiles still in hazard zones`} title={title} />
      <div className="sim-counts">
        {['landslide', 'wildfire'].map((h) => (
          <span key={h} data-testid={`sim-counter-${world}-${h}`} title={counterTitle(sim, world, step, h)}>
            <b>{fmt(whole(after[h]))}</b> {HAZARD_SHORT[h]}
          </span>
        ))}
        <span
          data-testid={`sim-counter-${world}-flood`}
          title={step
            ? `source: ${srcPath(sim, world, step, 'scoreboard.after')} · flood_river ${fmt(after.flood_river)} + flood_coast ${fmt(after.flood_coast)}`
            : `source: ${sourceFile(sim)} · today.after.flood_river + flood_coast`}
        >
          <b>{fmt(whole(floodTotal(after)))}</b> Flood
        </span>
      </div>
    </article>
  )
}

export function Worlds({ sim, step, geom, tileById }) {
  return (
    <div className="sim-worlds" data-testid="sim-worlds">
      <WorldLegend />
      {['engineer', 'gardener', 'neighbour', 'planner', 'hybrid'].map((w) => (
        <WorldCard key={w} sim={sim} world={w} step={step} geom={geom} tileById={tileById} />
      ))}
    </div>
  )
}

export function WorldLegend() {
  return (
    <div className="sim-legend" aria-label="map legend">
      <span><i style={{ background: '#7c2d12' }} /> still in a hazard zone</span>
      <span><i style={{ background: '#15803d' }} /> vacated</span>
      <span><i style={{ background: '#0d9488' }} /> new homes</span>
    </div>
  )
}
