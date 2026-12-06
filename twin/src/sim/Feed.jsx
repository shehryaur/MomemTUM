import { useState } from 'react'
import { WORLD_ICON, WORLD_LABEL, WORLD_ORDER, fmt, srcPath, stepOf } from './simData'

const FIRST = 6

function phrase(d) {
  if (d.primitive === 'vacate') return `${d.people ? `${fmt(d.people)} people leave` : 'vacate'} ${d.tile}`
  if (d.primitive === 'move') return `${fmt(d.people)} people ${d.tile} → ${d.to}`
  if (d.primitive === 'rewild') return `rewild ${d.tile}`
  return `${d.primitive}${d.tile ? ` at ${d.tile}` : ''}`
}

function WorldFeed({ sim, world, step }) {
  const [all, setAll] = useState(false)
  const s = stepOf(sim, world, step)
  if (!s) return null
  const decisions = s.decisions ?? []
  const shown = all ? decisions : decisions.slice(0, FIRST)
  return (
    <section className="sim-feed-block" data-testid={`sim-feed-${world}`} data-world={world}>
      <header className="sim-feed-head">
        <span className="sim-icon" aria-hidden="true">{WORLD_ICON[world]}</span>
        <b>{WORLD_LABEL[world]}</b>
        <span className="sim-feed-summary" title={`source: ${srcPath(sim, world, step, 'policy.summary')}`}>
          {s.policy?.summary}
        </span>
      </header>
      {(s.policy?.ideas ?? []).map((idea, i) => (
        <p key={i} className="sim-idea" title={`source: ${srcPath(sim, world, step, `policy.ideas[${i}]`)}`}>
          <b>{idea.text}</b>{idea.reason && <span> {idea.reason}</span>}
        </p>
      ))}
      {world === 'hybrid' && s.picked_from && (
        <p className="sim-pick" title={`source: ${srcPath(sim, world, step, 'picked_from, pick_reason')}`}>
          picked from <b>{s.picked_from}</b> · {s.pick_reason}
        </p>
      )}
      {decisions.length ? (
        <ul className="sim-decisions">
          {shown.map((d, i) => (
            <li key={i} title={`receipt ${d.receipt} · source: ${srcPath(sim, world, step, `decisions[${i}]`)}`} data-receipt={d.receipt}>
              <span className={`sim-prim sim-prim-${d.primitive}`}>{d.primitive}</span>
              <span>{phrase(d)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="sim-muted">No decisions recorded at this step.</p>}
      {decisions.length > FIRST && (
        <button className="sim-more" onClick={() => setAll((v) => !v)}>
          {all ? 'show fewer' : `+${decisions.length - FIRST} more decisions`}
        </button>
      )}
    </section>
  )
}

export function Feed({ sim, step }) {
  if (!step) {
    return (
      <div className="sim-feed" data-testid="sim-feed">
        <p className="sim-empty">Press Run to replay the recorded steps. Every step streams each sandbox's policy,
          its ideas and its decisions here, one step at a time.</p>
      </div>
    )
  }
  return (
    <div className="sim-feed" data-testid="sim-feed" key={step}>
      {WORLD_ORDER.map((w) => <WorldFeed key={w} sim={sim} world={w} step={step} />)}
    </div>
  )
}
