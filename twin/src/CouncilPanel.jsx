import { useEffect, useMemo, useRef, useState } from 'react'
import { buildModel, buildScene, drawFrame, CANVAS_H, CANVAS_W, FRAME_MS, MS_PER_S, TIE_RATIO } from './map/sandbox'
import { fmt } from './theme'
import './council.css'

const MAYORS = [
  { id: 'engineer', name: 'Engineer', lean: 'Codes and lifelines first.' },
  { id: 'gardener', name: 'Gardener', lean: 'Nature-based ravines, native fire belts.' },
  { id: 'neighbour', name: 'Neighbour', lean: 'Early warning, shelters, consent.' },
  { id: 'planner', name: 'Planner', lean: 'Compact infill, upgrade settlements.' },
]

// Candidates for phase k from phases.json when it exists, else from runs.json (final).
function resolveCards(data, phases, k) {
  const meta = phases?.phases?.find((p) => p.k === k)
  const prev = phases?.phases?.find((p) => p.k === k - 1)
  const fromPhases = phases?.mayors?.[String(k)]
  const run = data?.runs?.final
  const ethics = run?.ethics?.[String(k)]
  let prior = prev?.vacated ?? []
  if (!prev && run) {
    prior = []
    for (let j = 1; j < k; j++) prior.push(...(run[String(j)]?.[run.ethics?.[String(j)]?.adopted]?.vacated ?? []))
  }
  const src = fromPhases ? `phases.json phase ${k}` : `runs/final phase ${k} scoreboard`
  const cards = MAYORS.map((m) => {
    if (fromPhases?.[m.id]) {
      const c = fromPhases[m.id]
      return { ...m, added: c.new_vacated ?? [], flows: c.flows ?? [], moved: c.people_moved, after: c.after ?? {}, floorLeft: c.floor_left, cut: c.cut, worst: c.worst_off_name, won: !!c.won }
    }
    const r = run?.[String(k)]?.[m.id]
    const sb = r?.scoreboard ?? {}
    const cand = ethics?.candidates?.[m.id] ?? {}
    return { ...m, added: r?.vacated ?? [], flows: r?.flows ?? [], moved: sb.people_moved, after: sb.after ?? {}, floorLeft: sb.floor_left ?? cand.floor_left, cut: cand.cut, worst: cand.worst_off_name, won: ethics?.adopted === m.id }
  })
  const cuts = cards.map((c) => c.cut).filter((c) => Number.isFinite(c))
  const spread = cuts.length ? (Math.max(...cuts) - Math.min(...cuts)) / Math.max(...cuts) : 1
  return { cards, prior, meta, src, tie: cuts.length === cards.length && spread <= TIE_RATIO }
}

function Stat({ label, value, title }) {
  return (
    <div className="cn-stat" title={title}>
      <dt>{label}</dt>
      <dd>{value === undefined || value === null ? '–' : fmt(value)}</dd>
    </div>
  )
}

export default function CouncilPanel({ data, phases, phase, onAdopt, open, onClose }) {
  const k = Math.max(1, phase ?? 1)
  const canvases = useRef([])
  const [reduced, setReduced] = useState(false)

  const scene = useMemo(() => (data?.boundary && data?.tiles ? buildScene(data) : null), [data])
  const view = useMemo(() => (data ? resolveCards(data, phases, k) : null), [data, phases, k])
  const models = useMemo(
    () => (scene && view ? view.cards.map((c) => buildModel(scene, { prior: view.prior, added: c.added, flows: c.flows })) : []),
    [scene, view],
  )

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    if (!open || !scene) return undefined
    const dpr = window.devicePixelRatio || 1
    const ctxs = canvases.current.map((cv) => {
      if (!cv) return null
      cv.width = Math.round(CANVAS_W * dpr)
      cv.height = Math.round(CANVAS_H * dpr)
      const ctx = cv.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      return ctx
    })
    const paint = (secs, still) => ctxs.forEach((ctx, i) => ctx && models[i] && drawFrame(ctx, scene, models[i], secs, still))
    if (reduced) {
      paint(0, true)
      return undefined
    }
    let raf = 0
    let last = -FRAME_MS
    const t0 = performance.now()
    const tick = (now) => {
      raf = requestAnimationFrame(tick)
      if (document.hidden || now - last < FRAME_MS) return
      last = now
      paint((now - t0) / MS_PER_S, false)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [open, scene, models, reduced])

  if (!open || !view) return null
  const years = view.meta?.years
  const adopt = () => onAdopt?.(k)

  return (
    <section className="council" aria-label="Council of four mayors">
      <header className="cn-head">
        <div className="cn-title">
          <strong title={years ? phases?.years_source : undefined}>Council · Phase {k}{years ? ` (${years})` : ''}</strong>
          <span>4 mayors propose, the §7 rule picks one plan (not a merge)</span>
        </div>
        <ul className="cn-legend" aria-label="Map legend">
          <li><i className="cn-k cn-fire" />fire</li>
          <li><i className="cn-k cn-slide" />slide</li>
          <li><i className="cn-k cn-water" />flood</li>
          <li><i className="cn-k cn-green" />rewilded</li>
          <li><i className="cn-k cn-dest" />destination</li>
        </ul>
        <button type="button" className="cn-adopt" onClick={adopt} aria-label={`Adopt phase ${k} into the 3D city`}>
          {phase === k ? `Phase ${k} shown in 3D` : `Adopt phase ${k} into the 3D city`}
        </button>
        <button type="button" className="cn-close" onClick={onClose} aria-label="Close council panel">×</button>
      </header>
      <p className="cn-honest" data-testid="cn-honest">Sandboxes are a picture: moving dots show where people go, not how many; hazards are drawn on PangeAI hazard zones (illustrative); rewilding of vacated land is an assumption. The numbers under each map come from the scoreboards.</p>
      {view.tie && <p className="cn-note">All four plans cut within 0.1% of each other this phase, so the pick is a near tie.</p>}
      <div className="cn-cards">
        {view.cards.map((c, i) => {
          const title = (what) => `${what}: ${view.src} · ${c.name}`
          const body = (
            <>
              <div className="cn-card-head">
                <span className="cn-name">{c.won && <b className="cn-star" aria-hidden="true">★</b>}{c.name}</span>
                {c.won && <span className="cn-pick" title="Chosen by the §7 ethics rule">§7 pick</span>}
              </div>
              <p className="cn-lean">{c.lean}</p>
              <canvas ref={(el) => { canvases.current[i] = el }} className="cn-canvas" style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }} aria-label={`${c.name} sandbox: hazards and moves for phase ${k}`} role="img" />
              <dl className="cn-stats">
                <Stat label="people moved" value={c.moved} title={title('people_moved, cumulative')} />
                <Stat label="in landslide zone" value={c.after.landslide} title={title('after.landslide')} />
                <Stat label="in wildfire zone" value={c.after.wildfire} title={title('after.wildfire')} />
                <Stat label="still facing 2+ hazards" value={c.floorLeft} title={title('floor_left')} />
              </dl>
              <p className="cn-worst" title={title('worst_off_name')}>worst off: {c.worst ?? '–'}</p>
            </>
          )
          return c.won ? (
            <article
              key={c.id}
              className="cn-card is-won"
              role="button"
              tabIndex={0}
              aria-label={`${c.name}, the §7 pick for phase ${k}. Adopt into the 3D city`}
              onClick={adopt}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); adopt() } }}
            >
              {body}
            </article>
          ) : (
            <article key={c.id} className="cn-card" aria-label={`${c.name} proposal`}>{body}</article>
          )
        })}
      </div>
    </section>
  )
}
