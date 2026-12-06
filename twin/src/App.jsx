import { useCallback, useEffect, useMemo, useState } from 'react'
import { loadTwinData, todayFrom } from './data'
import TwinMap from './TwinMap'
import { HAZARD_COLORS, HAZARD_LABELS, fmt } from './theme'

const MOVABLE = ['landslide', 'wildfire', 'flood_river', 'flood_coast']
const MAYORS = ['engineer', 'gardener', 'neighbour', 'planner']
const MAYOR_LABEL = { engineer: 'Engineer', gardener: 'Gardener', neighbour: 'Neighbour', planner: 'Planner', hybrid: 'Hybrid', today: 'Today' }
const MAYOR_ICON = { engineer: '🛠', gardener: '🌿', neighbour: '🤝', planner: '🏙', hybrid: '⭐', today: '📍' }

function short(text, n = 110) {
  if (!text) return ''
  return text.length > n ? `${text.slice(0, n - 1)}…` : text
}

const CURVE_COLORS = { engineer: '#f59e0b', gardener: '#4ade80', neighbour: '#c084fc', planner: '#38bdf8', hybrid: '#f8fafc' }

function Curve({ runData, phases, today, current }) {
  const W = 260
  const H = 110
  const pad = 22
  const base = (today?.landslide ?? 0) + (today?.wildfire ?? 0)
  const series = {}
  for (const m of ['engineer', 'gardener', 'neighbour', 'planner', 'hybrid']) {
    const pts = [[0, base]]
    for (const k of phases) {
      const a = runData?.[k]?.[m]?.scoreboard?.after
      if (a) pts.push([Number(k), (a.landslide ?? 0) + (a.wildfire ?? 0)])
    }
    if (pts.length > 1) series[m] = pts
  }
  const maxX = Math.max(...phases.map(Number))
  const x = (v) => pad + (v / maxX) * (W - pad - 6)
  const y = (v) => 6 + (1 - v / (base || 1)) * (H - pad - 6)
  return (
    <svg width={W} height={H} className="curve">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={pad} x2={W - 6} y1={y(base * f)} y2={y(base * f)} stroke="rgba(148,163,184,.15)" />
          <text x={2} y={y(base * f) + 3} fontSize="8" fill="#94a3b8">{Math.round((base * f) / 1000)}k</text>
        </g>
      ))}
      {phases.map((k) => (
        <text key={k} x={x(Number(k)) - 3} y={H - 6} fontSize="8" fill={k === current ? '#e2e8f0' : '#64748b'}>{k}</text>
      ))}
      {Object.entries(series).map(([m, pts]) => (
        <polyline key={m} fill="none" stroke={CURVE_COLORS[m]} strokeWidth={m === 'hybrid' ? 2.5 : 1.5}
          strokeDasharray={m === 'hybrid' ? '' : '3 2'} points={pts.map(([a, b]) => `${x(a)},${y(b)}`).join(' ')} />
      ))}
    </svg>
  )
}

const LENS_LABEL = { utilitarian: 'Utilitarian · most people protected', rawls: 'Rawls · best for the worst-off', sufficiency: 'Sufficiency · fewest left unprotected' }

function EthicsPanel({ ethics }) {
  if (!ethics) return <p className="card-foot">Ethics data appears once the phase is scored.</p>
  return (
    <>
      <h3>Who wins under each lens</h3>
      {Object.entries(ethics.lens_rank ?? {}).map(([lens, order]) => (
        <div key={lens} className="card">
          <div className="card-foot">{LENS_LABEL[lens] ?? lens}</div>
          <div className="rank">{order.map((m, i) => (
            <span key={m} className={i === 0 ? 'first' : ''}>{i + 1}. {MAYOR_LABEL[m] ?? m}</span>
          ))}</div>
        </div>
      ))}
      <h3>Regret (0 = best possible under that lens)</h3>
      <table className="regret">
        <thead><tr><th /><th>Util.</th><th>Rawls</th><th>Suff.</th></tr></thead>
        <tbody>{Object.entries(ethics.regret ?? {}).map(([m, r]) => (
          <tr key={m} className={m === ethics.adopted ? 'adopted' : ''}>
            <td>{MAYOR_LABEL[m] ?? m}</td>
            <td>{(r.utilitarian * 100).toFixed(1)}%</td><td>{(r.rawls * 100).toFixed(1)}%</td><td>{(r.sufficiency * 100).toFixed(1)}%</td>
          </tr>
        ))}</tbody>
      </table>
      <p className="card-foot">Adopted: <b>{MAYOR_LABEL[ethics.adopted] ?? ethics.adopted}</b> · lenses {ethics.lenses_disagree ? 'disagree' : 'agree'} · rule: floor first, then most cut under caps, ties to the worst-off (PLAN §7)</p>
    </>
  )
}

function PowerPanel({ sb }) {
  if (!sb || sb.demand_mw === undefined) return <p className="card-foot">Power figures appear once the adopted plan is scored.</p>
  const v = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x)
  const pct = (x) => (x === undefined || x === null ? '–' : `${Math.round(v(x) * 100)}%`)
  const rows = [
    ['Demand (hot year)', `${fmt(Math.round(v(sb.demand_mwh_per_year)))} MWh/yr`],
    ['Peak demand', `${fmt(Math.round(v(sb.peak_demand_mw)))} MW`],
    ['Local clean (rooftop + wind)', pct(sb.clean_share_local)],
    ['Contracted clean (curtailed Chilean solar + wind)', `${fmt(Math.round(v(sb.contracted_clean_mwh_per_year) ?? 0))} MWh/yr`],
    ['Total clean share', pct(sb.clean_share_total)],
    ['Evening peak covered', v(sb.peak_covered) ? `yes · ${v(sb.peak_covered_by) ?? ''}` : 'no'],
  ]
  return (
    <>
      <h3>Power, sized for the hottest year</h3>
      {rows.map(([k, val]) => (
        <div key={k} className="card"><div className="card-head"><span>{k}</span><b>{val}</b></div></div>
      ))}
      <p className="card-foot">From data/derived/power_inputs.json: per-capita use, cooling degree-days (read_sites fb3dff302f27c355), cited densities.</p>
    </>
  )
}

export default function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [run, setRun] = useState(null)
  const [phase, setPhase] = useState('1')
  const [mayor, setMayor] = useState('today')
  const [hazards, setHazards] = useState(() => new Set(['landslide', 'wildfire']))
  const [showBuildings, setShowBuildings] = useState(true)
  const [earthTurn, setEarthTurn] = useState(false)
  const [picked, setPicked] = useState(null)
  const [tab, setTab] = useState('harm')

  useEffect(() => {
    loadTwinData()
      .then((d) => {
        setData(d)
        setRun(Object.keys(d.runs)[0] ?? null)
      })
      .catch((e) => setError(String(e)))
  }, [])

  const phases = useMemo(
    () => (data && run ? Object.keys(data.runs[run]).filter((k) => k !== 'bulletins' && k !== 'ethics').sort((a, b) => a - b) : []),
    [data, run],
  )
  const phaseData = data && run ? data.runs[run]?.[phase] ?? {} : {}
  const today = useMemo(() => (data ? todayFrom(data.runs) : null), [data])
  const view = mayor === 'today' ? null : phaseData[mayor]
  const after = view?.scoreboard?.after ?? today?.today ?? {}

  const toggle = useCallback((h) => {
    setHazards((prev) => {
      const next = new Set(prev)
      next.has(h) ? next.delete(h) : next.add(h)
      return next
    })
  }, [])

  const earth = useCallback(() => {
    setHazards(new Set(MOVABLE))
    setEarthTurn(true)
    setTimeout(() => setEarthTurn(false), 6000)
  }, [])

  if (error) {
    return (
      <div className="boot boot-error">
        <h1>Valparaíso twin</h1>
        <p>Could not load the layers.</p>
        <pre>{error}</pre>
        <p className="note">Run <code>python3 twin/scripts/build_layers.py</code> first.</p>
      </div>
    )
  }
  if (!data) {
    return <div className="boot"><h1>Valparaíso twin</h1><p>Loading 117,235 buildings…</p></div>
  }

  const cards = MOVABLE.map((h) => {
    const t = today?.today?.[h] ?? 0
    const a = after[h] ?? t
    return { h, t, a, pct: t ? a / t : 0 }
  })

  return (
    <div className={`app ${earthTurn ? 'earth' : ''}`}>
      <TwinMap
        data={data}
        activeHazards={hazards}
        view={view}
        showBuildings={showBuildings}
        earthTurn={earthTurn}
        onPick={setPicked}
      />

      <header className="topbar panel">
        <div className="brand">
          <div className="brand-title">Valparaíso · Four Mayors vs the Earth</div>
          <div className="brand-sub">{fmt(today?.today ? data.meta.people.residents : 0)} residents · real PangeAI data</div>
        </div>
        <div className="timeline">
          {['2026–30', '2031–35', '2036–40', '2041–45', '2046–50'].map((label, i) => {
            const k = String(i + 1)
            const ready = phases.includes(k)
            return (
              <button key={k} disabled={!ready} className={`step ${phase === k ? 'on' : ''}`} onClick={() => setPhase(k)}>
                <b>Phase {k}</b>
                <span>{ready ? label : 'running…'}</span>
              </button>
            )
          })}
        </div>
        <button className="earth-btn" onClick={earth}>🌋 Earth's turn</button>
      </header>

      <aside className="rail panel">
        {['today', ...MAYORS, ...(phaseData.hybrid ? ['hybrid'] : [])].map((m) => {
          const sb = m === 'today' ? null : phaseData[m]?.scoreboard
          return (
            <button key={m} disabled={m !== 'today' && !sb} className={`mayor ${mayor === m ? 'on' : ''}`} onClick={() => setMayor(m)}>
              <span className="icon">{MAYOR_ICON[m]}</span>
              <span className="name">{MAYOR_LABEL[m]}</span>
              {sb && <span className="moved">{fmt(sb.people_moved)} moved</span>}
            </button>
          )
        })}
        <div className="rail-sep" />
        {MOVABLE.map((h) => (
          <button key={h} className={`hz ${hazards.has(h) ? 'on' : ''}`} onClick={() => toggle(h)}>
            <span className="dot" style={{ background: HAZARD_COLORS[h] }} />
            {HAZARD_LABELS[h]}
          </button>
        ))}
        <button className={`hz ${showBuildings ? 'on' : ''}`} onClick={() => setShowBuildings((v) => !v)}>
          <span className="dot" style={{ background: '#e2e8f0' }} />Buildings
        </button>
      </aside>

      <aside className="dash panel">
        <div className="tabs">
          {[['harm', "Harm's way"], ['ethics', 'Ethics'], ['power', 'Power']].map(([k, label]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
        {tab === 'ethics' && <EthicsPanel ethics={data.runs[run]?.ethics?.[phase]} />}
        {tab === 'power' && <PowerPanel sb={(phaseData.hybrid ?? view)?.scoreboard} />}
        {tab === 'harm' && (<>
        <h3>In harm's way</h3>
        {cards.map(({ h, t, a, pct }) => (
          <div key={h} className="card">
            <div className="card-head">
              <span className="dot" style={{ background: HAZARD_COLORS[h] }} />
              <span>{HAZARD_LABELS[h]}</span>
              <b className={a < t ? 'good' : ''}>{fmt(a)}</b>
            </div>
            <div className="bar"><div style={{ width: `${Math.min(100, pct * 100)}%`, background: HAZARD_COLORS[h] }} /></div>
            <div className="card-foot">today {fmt(t)}{a < t ? ` · −${fmt(t - a)}` : ''}</div>
          </div>
        ))}
        <div className="card quake">
          <div className="card-head"><span className="dot" style={{ background: HAZARD_COLORS.quake_pga }} />
            <span>Earthquake</span><b>whole city</b></div>
          <div className="card-foot">can't be lowered by moving people · retrofits are a structural measure</div>
        </div>

        {view && (
          <>
            <h3>{MAYOR_ICON[mayor]} {MAYOR_LABEL[mayor]} · phase {phase}</h3>
            <div className="council">
              <div><span>moved</span><b>{fmt(view.scoreboard.people_moved)}</b></div>
              <div><span>land used</span><b>{fmt(Math.round(view.scoreboard.safe_ha_used ?? 0))} ha</b></div>
              <div><span>tiles emptied</span><b>{view.vacated.length}</b></div>
              <div><span>locks</span><b className={view.scoreboard.locks_ok ? 'good' : 'bad'}>{view.scoreboard.locks_ok ? 'pass' : 'FAIL'}</b></div>
            </div>
            {view.ideas?.slice(0, 2).map((idea, i) => (
              <p key={i} className="idea">“{short(idea.text)}”</p>
            ))}
          </>
        )}

        {phases.length > 1 && (
          <>
            <h3>Learning curve · landslide + wildfire</h3>
            <Curve runData={data.runs[run]} phases={phases} today={today?.today} current={phase} />
          </>
        )}

        {data.runs[run]?.bulletins?.[phase] && (
          <>
            <h3>Council · phase {phase}</h3>
            <pre className="bulletin">{data.runs[run].bulletins[phase]}</pre>
          </>
        )}

        </>)}

        {picked && (
          <div className="pick">
            <div className="card-head"><b>{picked.neighbourhood || picked.id}</b>
              <button className="x" onClick={() => setPicked(null)}>×</button></div>
            <div className="card-foot">{fmt(picked.residents)} residents</div>
            {MOVABLE.filter((h) => picked.in_zone?.[h]?.residents).map((h) => (
              <div key={h} className="card-foot">{HAZARD_LABELS[h]}: {fmt(picked.in_zone[h].residents)} in zone</div>
            ))}
            <div className="receipt">receipt · read_sites {picked.call_id}</div>
          </div>
        )}
      </aside>

      <footer className="chronicler panel">
        📜 {view
          ? `Phase ${phase}: the ${MAYOR_LABEL[mayor]} moved ${fmt(view.scoreboard.people_moved)} people from ${view.vacated.length} tiles. Landslide ${fmt(today?.today?.landslide)} → ${fmt(after.landslide)}, wildfire ${fmt(today?.today?.wildfire)} → ${fmt(after.wildfire)}.`
          : `Today: ${fmt(today?.today?.wildfire)} people in the wildfire zone, ${fmt(today?.today?.landslide)} in the landslide zone. Pick a mayor.`}
        <span className="src">{data.meta.people.caption}</span>
      </footer>
    </div>
  )
}
