import { fmt } from './theme'
import './timeline.css'

// The council's 25 years: Today, then one stop per phase. Each stop shows the city as adopted after that phase
// (layers/phases.json, computed:scoring/export_phases.py). Hazards stay at the worst case every phase (the lock);
// what changes is who is still in harm's way.
export function Timeline({ phases, phase, onPhase, council, onCouncil, playing, onPlay }) {
  const list = phases?.phases ?? []
  if (!list.length) return null
  const cur = list[phase]
  return (
    <div className="timeline" data-testid="timeline" role="group" aria-label="Phase">
      <button className={`tl-play ${playing ? 'on' : ''}`} onClick={onPlay} aria-label={playing ? 'Stop the 25 years' : 'Play the 25 years'} title="Play 2026 → 2050: the council picks a plan each phase, then the Earth hits">
        {playing ? '■' : '▶'}
      </button>
      <ol className="tl-stops">
        {list.map((p) => (
          <li key={p.k}>
            <button data-testid={`phase-${p.k}`} className={`${p.k === phase ? 'on' : ''} ${p.k < phase ? 'past' : ''}`} aria-pressed={p.k === phase}
              onClick={() => onPhase(p.k)} title={p.k ? `${p.label} (${p.years}) · plan by the ${p.pick} · ${p.pick_source}` : 'Today, before any move'}>
              <i />
              <span className="tl-year">{p.k ? (p.years ?? '').split('–').pop() : 'Today'}</span>
              <span className="tl-who">{p.k ? p.pick : 'now'}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="tl-moved" data-source={phases.source} title={`${phases.source} · ${phases.years_source}`}>
        <b>{fmt(cur?.people_moved ?? 0)}</b><span>moved</span>
      </div>
      <button data-testid="council-btn" className={`tl-council ${council ? 'on' : ''}`} onClick={onCouncil} title="The four sandbox worlds and their plans for this phase">Council</button>
    </div>
  )
}

// The side panel's numbers for a phase: the adoption board with that phase's after-values.
// Power, biomass and green land come from that phase's council scoreboard (runs/final, phase k, the §7 pick).
export function phaseBoard(adoption, phases, k, runs) {
  const p = phases?.phases?.[k]
  if (!adoption || !p || k === 0 || k === phases.phases.length - 1) return adoption
  const sb = runs?.final?.[String(k)]?.hybrid?.scoreboard ?? {}
  return {
    ...adoption,
    after: p.after, after_built: p.after_built, people_moved: p.people_moved, housed: undefined,
    biomass_t: sb.biomass_t, green_ha: sb.green_ha,
    // only that phase's own MW: the local share and the shelter and tram reach belong to the final plan, so they are not shown here
    power: sb.clean_mw?.value > 0 ? { clean_mw: sb.clean_mw } : undefined, // no power built yet in that phase: row hidden
    sources: { ...adoption.sources, after: phases.source, power: `runs/final phase ${k} scoreboard` },
  }
}

// Projects shown for a phase: forest on the tiles vacated so far, and the assets and measures on its new-home tiles.
// The full set belongs to the final plan.
export function phaseProjects(projects, phases, k) {
  const list = phases?.phases
  if (!list?.length || k >= list.length - 1) return projects
  const p = list[k]
  const vac = new Set(p.vacated)
  const homes = new Set(p.placed.map((x) => x.tile))
  return projects.filter((x) => (x.kind === 'land_use' ? vac.has(x.tile) : homes.has(x.tile)))
}
