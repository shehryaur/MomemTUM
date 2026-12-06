import { useEffect, useState } from 'react'
import { flyToPoints } from './map/camera.js'
import './splats.css'

// Real Valparaíso in 3D: Gaussian splats trained on drone footage (splat/), one per neighbourhood.
// public/splats/index.json lists them; the viewer pages and thumbnails are synced there by splat/sync_twin.sh.

export function useSplats() {
  const [spots, setSpots] = useState([])
  useEffect(() => {
    fetch('/splats/index.json').then((r) => (r.ok ? r.json() : { spots: [] })).then((m) => setSpots(m.spots ?? [])).catch(() => setSpots([]))
  }, [])
  return spots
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
        {spots.map((s) => (
          <button key={s.id} role="listitem" className="splat-card" data-testid={`splat-${s.id}`} onClick={() => onPick(s)} title={s.title}>
            <img src={`/splats/${s.id}.thumb.jpg`} alt="" />
            <span>{s.title}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function SplatView({ spot, viewer, onClose }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!spot) return undefined
    setReady(false)
    let live = true
    const go = viewer && !viewer.isDestroyed() ? flyToPoints(viewer, [[spot.lon, spot.lat]], { duration: 2.2, minRange: 700, pitch: -40 }) : Promise.resolve()
    go.then(() => live && setReady(true))
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => { live = false; window.removeEventListener('keydown', onKey) }
  }, [spot, viewer])
  if (!spot) return null
  return (
    <div className={`splat-view ${ready ? 'in' : ''}`} data-testid="splat-view">
      {ready && <iframe title={spot.title} src={`/splats/${spot.id}.html`} allow="fullscreen" />}
      <div className="splat-bar">
        <div>
          <b>{spot.title}</b>
          <span data-source={spot.location_source}>Drone 3D · location approximate</span>
          {spot.psnr && <span data-source={spot.psnr_source} title={spot.psnr_source}>fit to footage {spot.psnr} dB</span>}
        </div>
        <span className="splat-help">Drag to orbit · scroll to zoom · right-drag to pan</span>
        <button className="btn" onClick={onClose}>Back to the twin <kbd>Esc</kbd></button>
      </div>
    </div>
  )
}
