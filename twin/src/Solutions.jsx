import { HAZARD_COLORS, HAZARD_LABELS } from './theme'
import { SOLUTIONS, WHEN } from './hazardFixes.js'
import './solutions.css'

// "How we fight it": what the sandbox agents (and a few ideas) do about one hazard.
export default function Solutions({ hazard, utopia = true }) {
  const list = SOLUTIONS[hazard]
  if (!list) return null
  return (
    <section className="solutions" data-testid="solutions" style={{ '--hz': HAZARD_COLORS[hazard] }}>
      <div className="solutions-head">
        <h3>How we fight it · {HAZARD_LABELS[hazard]}</h3>
        <span>{utopia ? 'green = in the plan' : 'switch to Utopia to see the plan'}</span>
      </div>
      {list.map((s) => (
        <article
          key={s.name}
          className={`sol-card${s.inPlan && !utopia ? ' sol-off' : ''}${utopia ? ' sol-click' : ''}`}
          title={s.source}
          onClick={() => utopia && window.__twin?.focusFix?.(s.name)}
        >
          <div className="sol-top">
            <span className="sol-name">{s.name}</span>
            <span className="sol-tag" title={WHEN[s.when].hint}>{WHEN[s.when].label}</span>
          </div>
          <p className="sol-what">{s.what}</p>
          <div className="sol-meta">
            <span className="sol-mayor">{s.mayor}</span>
            <span className={`sol-chip ${s.inPlan ? 'plan' : 'idea'}`}>{s.inPlan ? 'in the plan' : 'idea'}</span>
          </div>
        </article>
      ))}
    </section>
  )
}
