import { useEffect, useRef, useState } from 'react'
import { HAZARDS, HAZARD_LABELS, fmt } from './theme'
import { flyHome, flyToPoints, wait } from './map/camera'
import { storyCamera, STORY_HOLD_MS, STORY_COUNT_MS, STORY_FLY_S } from './map/story'
import './story.css'

// "How it's built": the twin assembled layer by layer, one step at a time, each with its source.
// Every count is read from the loaded layers at run time; TwinMap does the map side for each step id.

export function storySteps({ data, spots, meta }) {
  const phases = data.phases
  const nBuildings = data.buildings?.rings?.length ?? 0
  const nProjects = data.projects?.length ?? 0
  return [
    {
      id: 'ground', name: 'Ground', big: 'Ground',
      chips: ['Satellite photo · Esri World Imagery', 'Hills · Esri World Elevation'],
      caption: 'A city needs ground: a satellite photo laid over the real hills.',
      camera: storyCamera.ground,
    },
    {
      id: 'buildings', name: 'Buildings', count: nBuildings, unit: 'buildings',
      chips: ['Overture Maps footprints', 'Every outline pulled up into a block'],
      caption: 'Then every building outline in the city, raised into a block.',
      source: meta?.buildings?.receipts?.length ? `receipts ${meta.buildings.receipts.join(', ')}` : undefined,
      camera: storyCamera.buildings,
    },
    {
      id: 'heights', name: 'Heights', big: 'Heights',
      chips: ['GHSL satellite height grid', 'Measured per grid cell, not per building'],
      caption: 'Heights come from a satellite height grid. Honest limit: one height per grid cell, so neighbours share it.',
      source: meta?.buildings?.caption,
      camera: storyCamera.heights,
    },
    {
      id: 'hazards', name: 'Hazards', count: HAZARDS.length, unit: 'worst cases',
      chips: HAZARDS.map((h) => HAZARD_LABELS[h]),
      caption: 'PangeAI hazard layers then mark every building in harm’s way.',
      camera: (v, d) => flyHome(v, d),
    },
    {
      id: 'phases', name: '25 years', count: phases?.phases?.at(-1)?.people_moved, unit: 'people moved to safe ground',
      chips: ['4 sandbox worlds propose each phase', 'An ethics rule picks one whole plan', 'Same worst case every phase'],
      caption: 'Then 25 years in 5 phases: each dot is about 50 residents. The Earth stays at its worst; the city moves out of the way.',
      source: phases?.source,
      camera: (v, d) => flyHome(v, d),
    },
    {
      id: 'plan', name: 'The plan', count: nProjects, unit: 'projects',
      chips: ['Placed by the plan', 'Each one sourced'],
      caption: 'The plan puts each project where the numbers say it helps most.',
      camera: (v, d) => {
        const pts = (data.projects ?? []).filter((p) => Number.isFinite(p.lon)).map((p) => [p.lon, p.lat])
        return pts.length ? flyToPoints(v, pts, { duration: d, heading: 115, pitch: -36 }) : flyHome(v, d)
      },
    },
    {
      id: 'drone', name: 'Drone 3D', count: spots.length, unit: 'places in real 3D',
      chips: ['Our drone video', 'Gaussian splats, trained on GPUs'],
      caption: 'And real streets, rebuilt in 3D from our own drone video.',
      camera: (v, d) => (spots.length ? flyToPoints(v, spots.map((s) => [s.lon, s.lat]), { duration: d, heading: 30, pitch: -38 }) : flyHome(v, d)),
    },
  ]
}

function useCountUp(target, run, ms = STORY_COUNT_MS) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!run || !Number.isFinite(target)) { setN(target ?? 0); return undefined }
    let raf
    const t0 = performance.now()
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms)
      setN(Math.round(target * (1 - (1 - k) ** 3)))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, run, ms])
  return n
}

// Runs the sequence: onStep(id) tells TwinMap which layer to show; onDone() hands the map back.
export function BuildStory({ run, data, spots, viewer, onStep, onDone }) {
  const [i, setI] = useState(-1)
  const [meta, setMeta] = useState(null)
  const reduced = useRef(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  const steps = data ? storySteps({ data, spots, meta }) : []
  const step = steps[i]
  const shown = useCountUp(step?.count, !reduced.current)

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}layers/meta.json`).then((r) => (r.ok ? r.json() : null)).then(setMeta).catch(() => setMeta(null))
  }, [])

  useEffect(() => {
    if (!run || !viewer || viewer.isDestroyed()) return undefined
    let live = true
    const finish = () => { if (!live) return; live = false; setI(-1); onStep(null); onDone() }
    const onKey = (e) => { if (e.key === 'Escape') finish() }
    window.addEventListener('keydown', onKey)
    ;(async () => {
      const list = storySteps({ data, spots, meta })
      for (let k = 0; k < list.length && live; k++) {
        setI(k)
        onStep(list[k].id)
        await list[k].camera(viewer, reduced.current ? 0 : STORY_FLY_S)
        if (!live) return
        await wait(STORY_HOLD_MS)
      }
      finish()
    })()
    return () => { live = false; window.removeEventListener('keydown', onKey) }
  }, [run, viewer]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!run || !step) return null
  return (
    <div className="story" data-testid="story" data-step={step.id} aria-live="polite">
      <div className="story-head">
        <span>Step {i + 1} of {steps.length} · {step.name}</span>
        <span className="story-skip">Esc to skip</span>
      </div>
      <div className="story-card" key={step.id}>
        {Number.isFinite(step.count)
          ? <div className="story-big" data-testid="story-count" data-source={step.source ?? 'not a data claim: count of loaded layer items'}>{fmt(shown)}<small>{step.unit}</small></div>
          : <div className="story-big">{step.big}</div>}
        <div className="story-chips">{step.chips.map((c) => <span key={c}>{c}</span>)}</div>
      </div>
      <div className="story-caption" key={`c-${step.id}`} title={step.source}>{step.caption}</div>
      <div className="story-progress">{steps.map((s, k) => <i key={s.id} className={k < i ? 'done' : k === i ? 'on' : ''} />)}</div>
    </div>
  )
}
