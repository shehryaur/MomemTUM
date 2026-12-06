import { useEffect, useMemo, useState } from 'react'
import { Council } from './Council'
import { Feed } from './Feed'
import { Worlds, projectTiles } from './Worlds'
import { planFromStep, winnerAt, yearAt, maxSteps } from './simData'
import './sim.css'

const STEP_MS = 1500

export default function SimMode({ data, onStep }) {
  const sim = data.sim
  const max = maxSteps(sim)
  const [horizon, setHorizon] = useState(max)
  const [current, setCurrent] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [tab, setTab] = useState('feed')
  const geom = useMemo(() => projectTiles(data.tiles), [data.tiles])

  // A new sim document (or the fixture arriving) starts at today, horizon at the last step.
  useEffect(() => {
    if (!sim) return
    setHorizon(maxSteps(sim))
    setCurrent(0)
    setPlaying(false)
  }, [sim])

  // Replay: one recorded step every 1.5 s, stopping at the chosen horizon.
  useEffect(() => {
    if (!playing || !sim) return undefined
    if (current >= horizon) { setPlaying(false); return undefined }
    const t = setTimeout(() => setCurrent((c) => Math.min(c + 1, horizon)), STEP_MS)
    return () => clearTimeout(t)
  }, [playing, current, horizon, sim])

  // Tell App which sandbox the 3D world should show at this step.
  useEffect(() => {
    if (!sim) return
    const win = winnerAt(sim, current)
    const s = win ? sim.worlds?.[win.mayor]?.[current - 1] : null
    onStep?.({ winner: win?.mayor ?? null, step: current, plan: s ? planFromStep(s, data) : null })
  }, [sim, current, data, onStep])

  if (!sim) {
    return (
      <div className="sim-ui sim-ui-empty">
        <div className="sim-notice" data-testid="sim-missing">
          <b>Simulation not built yet (run build_layers.py)</b>
          <p>The app reads <code>layers/sim.json</code>. It never falls back to the e2e fixture.</p>
        </div>
      </div>
    )
  }

  const meta = sim.meta ?? {}
  const year = yearAt(sim, current)
  const win = winnerAt(sim, current)
  const final = max > 0 && current === max
  const judged = data.adoption?.adopted
  const run = () => {
    if (!max || !horizon) return
    if (current >= horizon) setCurrent(0)
    setPlaying(true)
  }
  const pause = () => setPlaying(false)
  const reset = () => { setPlaying(false); setCurrent(0) }
  const slide = (v) => { setPlaying(false); setHorizon(v); setCurrent(v) }
  const ticks = max <= 8
    ? Array.from({ length: max + 1 }, (_, k) => k)
    : [...new Set([0, Math.round(max / 3), Math.round((2 * max) / 3), max])]

  return (
    <div className="sim-ui">
      <div className="sim-controls">
        <div className="sim-control-head">
          <span className="sim-kicker">Simulation</span>
          {meta.fixture && <span className="sim-fixture" title={meta.fixture}>fixture</span>}
          <span className="sim-replay" title={`source: ${meta.run_id ?? 'sim.json'} · meta.replay_note`}>{meta.replay_note}</span>
        </div>
        <label className="sim-slider">
          <span className="sim-slider-label">Horizon <b>{yearAt(sim, horizon)}</b></span>
          <input
            data-testid="sim-horizon" type="range" min="0" max={max} step="1" value={horizon}
            aria-label="simulation horizon in steps" onChange={(e) => slide(Number(e.target.value))}
          />
          <span className="sim-ticks" aria-hidden="true">
            {ticks.map((k) => <span key={k} style={{ left: `${max ? (k / max) * 100 : 0}%` }}>{yearAt(sim, k)}</span>)}
          </span>
        </label>
        <div className="sim-transport">
          <button data-testid="sim-run" className="sim-btn primary" onClick={run} disabled={playing || !max || !horizon}>Run</button>
          <button data-testid="sim-pause" className="sim-btn" onClick={pause} disabled={!playing}>Pause</button>
          <button data-testid="sim-reset" className="sim-btn" onClick={reset}>Reset</button>
          <span className="sim-step-counter" data-testid="sim-step-counter">Year {year} · step {current}/{max}</span>
        </div>
      </div>

      <Worlds sim={sim} step={current} geom={geom} tileById={data.tileById} />

      {win && (
        <div className="sim-banner" data-testid="sim-banner">
          Leading world at step {win.step} (judges' rubric)
          {final && judged === win.mayor ? ' · Final step: this world becomes the Utopia' : ''}
        </div>
      )}

      <div className="sim-panel">
        <div className="sim-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'feed'} data-testid="sim-tab-feed" className={tab === 'feed' ? 'on' : ''} onClick={() => setTab('feed')}>Feed</button>
          <button role="tab" aria-selected={tab === 'council'} data-testid="sim-tab-council" className={tab === 'council' ? 'on' : ''} onClick={() => setTab('council')}>Council</button>
        </div>
        <div className="sim-panel-body">
          {tab === 'feed' ? <Feed sim={sim} step={current} /> : <Council sim={sim} step={current} />}
        </div>
      </div>
    </div>
  )
}
