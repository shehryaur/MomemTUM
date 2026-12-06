import { useEffect, useMemo, useRef } from 'react'
import * as Cesium from 'cesium'
import './hud.css'

const W = 232
const H = 150
const PAD = 14
const CONE_R = 38
const PPD = 2 // compass pixels per degree
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const TICK_SPAN = 1080 // three turns, so any heading has ticks either side

const cardinal = (deg) => CARDINALS[Math.round(deg / 45) % 8]
const fmtAlt = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`)
const fmtDeg = (d) => `${Math.round(d)}°`.padStart(4, ' ')

// Project the boundary equirectangular (cos(lat) corrected) into the minimap box.
function buildProjection(boundary) {
  const rings = []
  for (const f of boundary?.features ?? []) {
    const g = f.geometry
    if (!g) continue
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
    for (const poly of polys) for (const ring of poly) rings.push(ring)
  }
  if (!rings.length) return null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const ring of rings) for (const [x, y] of ring) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const lat0 = (minY + maxY) / 2
  const k = Math.cos((lat0 * Math.PI) / 180)
  const bw = Math.max(1e-9, (maxX - minX) * k)
  const bh = Math.max(1e-9, maxY - minY)
  const s = Math.min((W - 2 * PAD) / bw, (H - 2 * PAD) / bh)
  const ox = (W - bw * s) / 2
  const oy = (H - bh * s) / 2
  const project = (lon, lat) => [ox + (lon - minX) * k * s, oy + (maxY - lat) * s]
  const total = rings.reduce((n, r) => n + r.length, 0)
  const stride = Math.max(1, Math.ceil(total / 1500))
  const path = rings
    .map((ring) => ring
      .filter((_, i) => i % stride === 0 || i === ring.length - 1)
      .map(([x, y], i) => { const [px, py] = project(x, y); return `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}` })
      .join('') + 'Z')
    .join('')
  return { path, project }
}

function CameraGlyph() {
  return (
    <svg className="hud-glyph" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
      <rect x="1.5" y="4.5" width="9" height="7" rx="1.4" />
      <path d="M10.5 7.2 14.5 5v6l-4-2.2" />
    </svg>
  )
}

const compassTicks = (() => {
  const out = []
  for (let d = 0; d <= TICK_SPAN; d += 15) {
    const major = d % 45 === 0
    const label = major ? CARDINALS[(d / 45) % 8] : null
    out.push({ d, major, label })
  }
  return out
})()

export default function CameraHud({ viewer, boundary, fly = false, open = false, onToggle }) {
  const proj = useMemo(() => buildProjection(boundary), [boundary])
  const flyRef = useRef(fly)
  flyRef.current = fly
  const el = useRef({})
  const set = (k) => (node) => { el.current[k] = node }

  useEffect(() => {
    if (!open || !viewer || viewer.isDestroyed()) return undefined
    const scene = viewer.scene
    const camera = viewer.camera
    const e = el.current
    const tmp = new Cesium.Cartesian3()
    let lastRun = 0
    let timer = 0
    let settle = 0
    let prev = null // { pos, t }
    let speed = 0
    const text = (node, v) => { if (node && node.textContent !== v) node.textContent = v }

    const update = (idle = false) => {
      if (viewer.isDestroyed()) return
      const now = performance.now()
      lastRun = now
      const carto = camera.positionCartographic
      if (!carto) return
      const lon = Cesium.Math.toDegrees(carto.longitude)
      const lat = Cesium.Math.toDegrees(carto.latitude)
      const ground = scene.globe?.getHeight?.(carto) ?? 0
      const alt = Math.max(0, carto.height - ground)
      const hdg = ((Cesium.Math.toDegrees(camera.heading) % 360) + 360) % 360
      const pitch = Cesium.Math.toDegrees(camera.pitch)

      text(e.alt, fmtAlt(alt))
      text(e.hdg, `${fmtDeg(hdg)} ${cardinal(hdg)}`)
      text(e.pitch, `${pitch.toFixed(0)}°`)
      text(e.lat, lat.toFixed(4))
      text(e.lon, lon.toFixed(4))
      text(e.card, `${String(Math.round(hdg) % 360).padStart(3, '0')}° ${cardinal(hdg)}`)
      if (e.strip) e.strip.style.transform = `translateX(${(W / 2 - (hdg + 360) * PPD).toFixed(1)}px)`

      if (flyRef.current) {
        if (idle) speed = 0
        else if (prev) {
          const dt = (now - prev.t) / 1000
          if (dt > 0) {
            const v = Cesium.Cartesian3.distance(camera.positionWC, prev.pos) / dt
            speed = speed * 0.6 + v * 0.4
          }
        }
        prev = { pos: Cesium.Cartesian3.clone(camera.positionWC, prev?.pos ?? tmp.clone()), t: now }
        text(e.speed, `${speed < 1 ? 0 : speed.toFixed(0)} m/s`)
      } else {
        prev = null
        speed = 0
      }

      if (proj && e.dot) {
        const [x, y] = proj.project(lon, lat)
        const m = 8
        const cx = Math.min(W - m, Math.max(m, x))
        const cy = Math.min(H - m, Math.max(m, y))
        const out = cx !== x || cy !== y
        const f = camera.frustum
        const aspect = f.aspectRatio || scene.canvas.clientWidth / Math.max(1, scene.canvas.clientHeight)
        const fov = f.fov ?? Math.PI / 3
        const hfov = Math.min(Math.PI * 0.85, aspect >= 1 ? fov : 2 * Math.atan(Math.tan(fov / 2) * aspect))
        const h = Cesium.Math.toRadians(hdg)
        const a0 = h - hfov / 2
        const a1 = h + hfov / 2
        const p = (a) => `${(cx + CONE_R * Math.sin(a)).toFixed(1)} ${(cy - CONE_R * Math.cos(a)).toFixed(1)}`
        e.cone.setAttribute('d', `M${cx.toFixed(1)} ${cy.toFixed(1)}L${p(a0)}A${CONE_R} ${CONE_R} 0 0 1 ${p(a1)}Z`)
        e.dot.setAttribute('transform', `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`)
        e.dot.classList.toggle('is-out', out)
        if (out) {
          const ang = Math.atan2(x - cx, -(y - cy)) * (180 / Math.PI)
          e.arrow.setAttribute('transform', `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${ang.toFixed(0)}) translate(0 -9)`)
        }
        e.arrow.style.display = out ? '' : 'none'
      }
    }

    const onPostRender = () => {
      clearTimeout(settle)
      settle = setTimeout(() => update(true), 260)
      const wait = 100 - (performance.now() - lastRun)
      if (wait <= 0) update()
      else if (!timer) timer = setTimeout(() => { timer = 0; update() }, wait)
    }

    update()
    scene.postRender.addEventListener(onPostRender)
    return () => {
      clearTimeout(timer)
      clearTimeout(settle)
      if (!viewer.isDestroyed()) scene.postRender.removeEventListener(onPostRender)
    }
  }, [viewer, proj, open])

  if (!viewer) return null
  if (!open) {
    return (
      <button className="hud-toggle" data-testid="hud-toggle" onClick={onToggle} aria-expanded="false" title="Show the camera panel"><CameraGlyph />Camera</button>
    )
  }

  return (
    <div className="hud-panel" data-testid="camera-hud" style={{ width: W }}>
      <div className="hud-head">
        <span className="hud-title"><CameraGlyph />CAMERA</span>
        <span className={`hud-pill${fly ? ' is-fly' : ''}`}>{fly ? 'FLY' : 'ORBIT'}</span>
        <button className="hud-close" data-testid="hud-toggle" onClick={onToggle} aria-expanded="true" aria-label="Hide the camera panel">×</button>
      </div>

      <svg className="hud-map" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Camera position on city map">
        <defs>
          <pattern id="hud-grid" width="29" height="25" patternUnits="userSpaceOnUse">
            <path d="M29 0H0V25" fill="none" stroke="var(--hud-line, rgba(255,255,255,.12))" strokeWidth=".5" strokeDasharray="1 3" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill="url(#hud-grid)" />
        {proj && <path className="hud-bound" d={proj.path} />}
        <path ref={set('cone')} className="hud-cone" d="" />
        <g ref={set('dot')} className="hud-dot" transform={`translate(${W / 2} ${H / 2})`}>
          <circle className="hud-dot-halo" r="6" />
          <circle className="hud-dot-core" r="2.6" />
        </g>
        <path ref={set('arrow')} className="hud-arrow" d="M0 -4 L4 3 L0 1 L-4 3Z" style={{ display: 'none' }} />
        <text className="hud-n" x={W - 10} y="13" textAnchor="middle">N</text>
        <path className="hud-n-tick" d={`M${W - 10} 17V28`} />
      </svg>

      <div className="hud-compass" aria-hidden="true">
        <svg ref={set('strip')} className="hud-strip" width={TICK_SPAN * PPD} height="22" style={{ transform: `translateX(${W / 2 - 360 * PPD}px)` }}>
          {compassTicks.map((t) => (
            <g key={t.d} transform={`translate(${t.d * PPD} 0)`}>
              <path d={t.major ? 'M0 2V8' : 'M0 2V6'} className={t.major ? 'hud-tick hud-tick-major' : 'hud-tick'} />
              {t.label && <text y="19" textAnchor="middle" className={t.label.length === 1 ? 'hud-card hud-card-main' : 'hud-card'}>{t.label}</text>}
            </g>
          ))}
        </svg>
        <span className="hud-needle" />
        <span ref={set('card')} className="hud-card-val">000° N</span>
      </div>

      <dl className="hud-grid">
        <div><dt>ALT</dt><dd ref={set('alt')}>0 m</dd></div>
        <div><dt>HDG</dt><dd ref={set('hdg')}>0° N</dd></div>
        <div><dt>PITCH</dt><dd ref={set('pitch')}>0°</dd></div>
        {fly && <div className="hud-speed"><dt>SPEED</dt><dd ref={set('speed')}>0 m/s</dd></div>}
        <div className="hud-wide"><dt>LAT</dt><dd ref={set('lat')}>0.0000</dd></div>
        <div className="hud-wide"><dt>LON</dt><dd ref={set('lon')}>0.0000</dd></div>
      </dl>
    </div>
  )
}

export function FlyOverlay({ active }) {
  if (!active) return null
  return (
    <div className="hud-fly" data-testid="fly-overlay" aria-hidden="true">
      <i className="hud-bracket hud-b-tl" />
      <i className="hud-bracket hud-b-tr" />
      <i className="hud-bracket hud-b-bl" />
      <i className="hud-bracket hud-b-br" />
      <i className="hud-cross hud-cross-h" />
      <i className="hud-cross hud-cross-v" />
      <div className="hud-rec">
        <span className="hud-rec-dot" />
        <span>FLY CAM</span>
        <span className="hud-rec-keys">WASD move · Q/E down/up · drag to look</span>
      </div>
    </div>
  )
}
