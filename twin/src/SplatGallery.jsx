import { useEffect, useState } from 'react'
import { flyToPoints } from './map/camera.js'
import { CITY_SPLATS, addCitySplats } from './map/splats3d.js'
import './splats.css'

// Real Valparaíso in 3D: Gaussian splats trained on drone footage (splat/), one per neighbourhood.
// public/splats/index.json lists them; the viewer pages and thumbnails are synced there by splat/sync_twin.sh.

export function useSplats() {
  const [spots, setSpots] = useState([])
  useEffect(() => {
    fetch('/splats/index.json').then((r) => (r.ok ? r.json() : { spots: [] }))
      .then((m) => setSpots((Array.isArray(m.spots) ? m.spots : []).filter((s) => s && s.id && Number.isFinite(s.lon) && Number.isFinite(s.lat))))
      .catch(() => setSpots([]))
  }, [])
  return spots
}

function SplatCard({ spot, onPick }) {
  const [broken, setBroken] = useState(false)
  return (
    <button role="listitem" className="splat-card" data-testid={`splat-${spot.id}`} onClick={() => onPick(spot)} title={spot.title}>
      {broken ? <div className="splat-thumb-missing" aria-hidden="true">3D</div> : <img src={`/splats/${spot.id}.thumb.jpg`} alt="" loading="lazy" onError={() => setBroken(true)} />}
      <span>{spot.title}</span>
    </button>
  )
}

export function SplatStrip({ spots, open, onPick, onClose }) {
  if (!open || !spots.length) return null
  return (
    <div className="splat-strip" data-testid="splat-strip" role="list" aria-label="Drone 3D places">
      <div className="splat-strip-head">
        <b>Drone 3D</b><span>{spots.length} places rebuilt from drone video · pick one to step inside</span>
        <button className="splat-x" onClick={onClose} aria-label="Close Drone 3D">×</button>
      </div>
      <div className="splat-cards">
        {spots.map((s) => <SplatCard key={s.id} spot={s} onPick={onPick} />)}
      </div>
    </div>
  )
}

const HEAD_BYTES = 2 ** 12 // bytes read to tell a splat page from the twin's own index.html
// True when url serves a splat viewer page; false when it is missing or is the twin's own index.html (SPA fallback).
async function pageIsSplat(url) {
  try {
    const r = await fetch(url, { headers: { Range: `bytes=0-${HEAD_BYTES - 1}` } })
    if (!r.ok || !r.body) return false
    const reader = r.body.getReader()
    const { value } = await reader.read()
    reader.cancel().catch(() => {})
    const head = new TextDecoder().decode(value ?? new Uint8Array()).slice(0, HEAD_BYTES)
    return /<html/i.test(head) && !head.includes('id="root"') && !head.includes('/src/main.jsx')
  } catch {
    return false
  }
}

// With the Cesium ion token, each splat stands in the 3D city itself (ion Gaussian-splat tiles); without it, its own page.
const cities = new WeakMap()
const cityOf = (viewer) => { if (!cities.has(viewer)) cities.set(viewer, addCitySplats(viewer)); return cities.get(viewer) }

export function SplatView({ spot, viewer, onClose }) {
  const [ready, setReady] = useState(false)
  const [missing, setMissing] = useState(false)
  const [inCity, setInCity] = useState(false)
  const [page, setPage] = useState(false) // city mode: the user asked for the full drone page
  useEffect(() => {
    if (!spot) return undefined
    setReady(false); setMissing(false); setInCity(false); setPage(false)
    let live = true
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const city = CITY_SPLATS && Number.isFinite(spot.ion_asset) && viewer && !viewer.isDestroyed() ? cityOf(viewer) : null
    if (city) {
      setInCity(true)
      pageIsSplat(`/splats/${spot.id}.html`).then((ok) => { if (live && !ok) setMissing(true) }) // for "Full drone view"
      city.focus(spot.id).then((t) => { if (!live) return; if (!t) setInCity(false); setReady(true) })
      return () => { live = false; window.removeEventListener('keydown', onKey); if (!viewer.isDestroyed()) city.hideAll() }
    }
    // An iframe never reports a 404, so check the page first. A dev or SPA server answers a missing file with the
    // twin's own index.html (200, often with no content-length), which would load the twin inside itself and look
    // like a jump back to the previous view. So read the page's first bytes and require a splat viewer, not the twin.
    pageIsSplat(`/splats/${spot.id}.html`).then((ok) => { if (live && !ok) setMissing(true) })
    const go = viewer && !viewer.isDestroyed() ? flyToPoints(viewer, [[spot.lon, spot.lat]], { duration: 2.2, minRange: 700, pitch: -40 }) : Promise.resolve()
    go.then(() => live && setReady(true))
    return () => { live = false; window.removeEventListener('keydown', onKey) }
  }, [spot, viewer])
  if (!spot) return null
  const city = inCity && !page
  return (
    <div className={`splat-view ${ready ? 'in' : ''} ${city ? 'city' : ''}`} data-testid="splat-view" data-mode={city ? 'city' : 'page'}>
      {ready && missing && !city && (
        <div className="splat-missing" data-testid="splat-missing">
          <b>{spot.title}</b>
          <p>This 3D page is not in this copy of the repo. Run splat/sync_twin.sh to copy it in, or go back to the twin.</p>
        </div>
      )}
      {ready && !missing && !city && <iframe title={spot.title} src={`/splats/${spot.id}.html`} allow="fullscreen" />}
      <div className="splat-bar">
        <div>
          <b>{spot.title}</b>
          <span data-source={spot.location_source}>{city ? 'Drone 3D in the city · place and size set by hand' : 'Drone 3D · location approximate'}</span>
          {spot.psnr && <span data-source={spot.psnr_source} title={spot.psnr_source}>fit to footage {spot.psnr} dB</span>}
        </div>
        <span className="splat-help">Drag to orbit · scroll to zoom · right-drag to pan</span>
        {city && <button className="btn" onClick={() => setPage(true)}>Full drone view</button>}
        <button className="btn" onClick={onClose}>Back to the twin <kbd>Esc</kbd></button>
      </div>
    </div>
  )
}
