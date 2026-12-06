import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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

function powerScoreboard(runData, phases, phase, view) {
  const has = (sb) => sb && sb.clean_share_total !== undefined
  const cur = (runData?.[phase]?.hybrid ?? view)?.scoreboard
  if (has(cur)) return cur
  for (const k of [...phases].reverse()) {
    const sb = runData?.[k]?.hybrid?.scoreboard
    if (has(sb)) return { ...sb, _phase: k }
  }
  return cur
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
      <h3>Power, sized for the hottest year{sb._phase ? ` · phase ${sb._phase}` : ''}</h3>
      {rows.map(([k, val]) => (
        <div key={k} className="card"><div className="card-head"><span>{k}</span><b>{val}</b></div></div>
      ))}
      <p className="card-foot">From data/derived/power_inputs.json: per-capita use, cooling degree-days (read_sites fb3dff302f27c355), cited densities.</p>
    </>
  )
}

const SCENES = [
  { id: 'qf', label: 'Quake → fire', steps: [
    { hazards: [], text: 'the ground shakes across the whole city; retrofits and looped water keep hydrants working' },
    { hazards: ['wildfire'], text: 'fires break out at the wildland edge; ember-hardened homes and native fire belts face it, with no vegetation cleared' },
  ] },
  { id: 'fl', label: 'Fire → landslide', steps: [
    { hazards: ['wildfire'], text: 'a fire strips the hillsides' },
    { hazards: ['wildfire', 'landslide'], text: 'the next rain brings burned slopes down; vacated cerros are now native forest and drained quebradas' },
  ] },
  { id: 'tf', label: 'Storm tide + river', steps: [
    { hazards: ['flood_coast'], text: 'a 1-in-1000 storm tide on 2100 sea level' },
    { hazards: ['flood_coast', 'flood_river'], text: 'the 1-in-500 river flood arrives together; flood warning gives the lockdown window' },
  ] },
]

const HZ4 = ['landslide', 'wildfire', 'flood_river', 'flood_coast']
const CUT = (today, after) => HZ4.reduce((n, h) => n + (today?.[h] ?? 0) - (after?.[h] ?? today?.[h] ?? 0), 0)

function FrontierPanel({ runData, phases, today, current, mayor }) {
  const W = 262
  const H = 190
  const pad = 30
  const pts = []
  for (const k of phases) {
    for (const m of ['engineer', 'gardener', 'neighbour', 'planner', 'hybrid']) {
      const sb = runData?.[k]?.[m]?.scoreboard
      if (sb) pts.push({ k, m, moved: sb.people_moved ?? 0, cut: CUT(today, sb.after) })
    }
  }
  const extra = (runData?.frontier?.archive ?? []).map((p) => ({ moved: p.people_moved, cut: p.cut }))
  const maxX = Math.max(1, ...pts.map((p) => p.moved), ...extra.map((p) => p.moved))
  const maxY = Math.max(1, HZ4.reduce((n, h) => n + (today?.[h] ?? 0), 0))
  const x = (v) => pad + (v / maxX) * (W - pad - 8)
  const y = (v) => 8 + (1 - v / maxY) * (H - pad - 8)
  return (
    <>
      <h3>Frontier · protected vs uprooted</h3>
      <svg width={W} height={H} className="curve">
        <line x1={pad} y1={H - pad + 2} x2={W - 8} y2={H - pad + 2} stroke="#475569" />
        <line x1={pad} y1={8} x2={pad} y2={H - pad + 2} stroke="#475569" />
        <text x={W / 2 - 40} y={H - 8} fontSize="9" fill="#94a3b8">people moved →</text>
        <text x={2} y={14} fontSize="9" fill="#94a3b8">cut</text>
        <text x={2} y={y(maxY) + 12} fontSize="8" fill="#64748b">{Math.round(maxY / 1000)}k</text>
        <text x={pad - 2} y={H - pad + 12} fontSize="8" fill="#64748b">0</text>
        <text x={W - 30} y={H - pad + 12} fontSize="8" fill="#64748b">{Math.round(maxX / 1000)}k</text>
        {extra.map((p, i) => <circle key={`f${i}`} cx={x(p.moved)} cy={y(p.cut ?? 0)} r={2} fill="#475569" />)}
        {pts.map((p, i) => (
          <circle key={i} cx={x(p.moved)} cy={y(p.cut)} r={p.k === current ? 5 : 3}
            fill={CURVE_COLORS[p.m]} opacity={p.k === current ? 1 : 0.45} stroke={p.m === mayor && p.k === current ? '#fff' : 'none'} />
        ))}
      </svg>
      <p className="card-foot">Each dot: a mayor's plan in one phase: people out of harm's way (landslide, wildfire, river and coastal flood) vs people moved. Bright = this phase.{extra.length ? ' Grey: best plan per cell of people moved × land used across all runs and seeds (runs/final/frontier.json).' : ''} The binding limit at phase 5 is the mayors' distance cap (runs/final/p5_binding.json).</p>
    </>
  )
}

function ComparePanel({ phaseData, today }) {
  const ms = ['engineer', 'gardener', 'neighbour', 'planner', 'hybrid'].filter((m) => phaseData[m])
  if (!ms.length) return <p className="card-foot">No plans scored for this phase yet.</p>
  return (
    <>
      <h3>All mayors, this phase</h3>
      <table className="regret">
        <thead><tr><th /><th>Moved</th><th>Landslide</th><th>Wildfire</th><th>Land</th></tr></thead>
        <tbody>{ms.map((m) => {
          const sb = phaseData[m].scoreboard
          return (
            <tr key={m} className={m === 'hybrid' ? 'adopted' : ''}>
              <td>{MAYOR_ICON[m]} {MAYOR_LABEL[m]}</td>
              <td>{fmt(sb.people_moved)}</td>
              <td>{fmt(sb.after?.landslide)}</td>
              <td>{fmt(sb.after?.wildfire)}</td>
              <td>{fmt(Math.round(sb.safe_ha_used ?? 0))}</td>
            </tr>
          )
        })}</tbody>
      </table>
      <p className="card-foot">Today: landslide {fmt(today?.landslide)}, wildfire {fmt(today?.wildfire)}. Land = safe hectares used for new homes.</p>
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
  const [drawer, setDrawer] = useState(false)
  const [scene, setScene] = useState(null)
  const [homeTick, setHomeTick] = useState(0)
  const [fireKey, setFireKey] = useState(0)
  const [showFinds, setShowFinds] = useState(false)
  const [find, setFind] = useState(null)
  const runId = useRef(0)

  useEffect(() => {
    loadTwinData()
      .then((d) => {
        setData(d)
        setRun(Object.keys(d.runs)[0] ?? null)
      })
      .catch((e) => setError(String(e)))
  }, [])

  const phases = useMemo(
    () => (data && run ? Object.keys(data.runs[run]).filter((k) => k !== 'bulletins' && k !== 'ethics' && k !== 'frontier').sort((a, b) => a - b) : []),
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

  const playScene = useCallback((sc) => {
    const id = ++runId.current
    setFireKey(0)
    setTab('harm')
    setEarthTurn(false)
    sc.steps.forEach((st, i) => {
      setTimeout(() => {
        if (runId.current !== id) return
        setHazards(new Set(st.hazards))
        setEarthTurn(true)
        setScene({ title: sc.label, text: st.text })
        if (st.hazards.includes('wildfire')) setFireKey((k) => (k > 0 ? k : id))
      }, i * 3500 + 50)
    })
    setTimeout(() => {
      if (runId.current !== id) return
      setEarthTurn(false)
      setScene(null)
      setFireKey(0)
    }, sc.steps.length * 3500 + 4 * 1000)
  }, [])

  const earth = useCallback(() => {
    const id = ++runId.current
    setFireKey(id)
    setHazards(new Set(MOVABLE))
    setTab('harm')
    setScene({ title: "Earth's turn", text: 'every worst case at once: 1-in-500 river flood, 1-in-1000 storm tide on 2100 sea level, wildfire, landslide, the 475-year quake' })
    setTimeout(() => { if (runId.current === id) setScene(null) }, 6500)
    setEarthTurn(true)
    setTimeout(() => { if (runId.current === id) { setEarthTurn(false); setFireKey(0) } }, 9000)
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
        homeTick={homeTick}
        fireKey={fireKey}
        showFinds={showFinds}
        onPickFind={setFind}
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
        <div className="earth-group">
          <button className="earth-btn" onClick={earth}>🌋 Earth's turn</button>
          {SCENES.map((sc) => (
            <button key={sc.id} className="scene-btn" onClick={() => playScene(sc)}>{sc.label}</button>
          ))}
        </div>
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
        {data.finds && (
          <button className={`hz ${showFinds ? 'on' : ''}`} onClick={() => setShowFinds((v) => !v)}>
            <span className="dot" style={{ background: '#f472b6' }} />Model sees ({fmt(data.finds.finds.length)})
          </button>
        )}
        <button className="hz" onClick={() => setHomeTick((n) => n + 1)}>
          <span className="dot" style={{ background: '#38bdf8' }} />City view (home)
        </button>
        <button className={`hz ${showBuildings ? 'on' : ''}`} onClick={() => setShowBuildings((v) => !v)}>
          <span className="dot" style={{ background: '#e2e8f0' }} />Buildings
        </button>
      </aside>

      <aside className="dash panel">
        <div className="tabs">
          {[['harm', "Harm's way"], ['frontier', 'Frontier'], ['compare', 'Compare'], ['ethics', 'Ethics'], ['power', 'Power']].map(([k, label]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
        {tab === 'ethics' && <EthicsPanel ethics={data.runs[run]?.ethics?.[phase]} />}
        {tab === 'power' && <PowerPanel sb={powerScoreboard(data.runs[run], phases, phase, view)} />}
        {tab === 'frontier' && <FrontierPanel runData={data.runs[run]} phases={phases} today={today?.today} current={phase} mayor={mayor} />}
        {tab === 'compare' && <ComparePanel phaseData={phaseData} today={today?.today} />}
        <button className="receipts-btn" onClick={() => setDrawer(true)}>🧾 Receipts for this view</button>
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
            <h3>Learning curve · landslide + wildfire in harm's way</h3>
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

        {find && (
          <div className="pick">
            <div className="card-head"><b>{find.pick ? `Pick ${find.n}: ` : ''}{find.class}</b>
              <button className="x" onClick={() => setFind(null)}>×</button></div>
            <div className="card-foot">in {HAZARD_LABELS[find.hazard] ?? find.hazard} zone · share {Math.round((find.zone_share ?? 0) * 100)}% · confidence {Math.round((find.confidence ?? 0) * 100)}%</div>
            {find.chip && <img className="chip" src={`${import.meta.env.BASE_URL}layers/${find.chip}`} alt={`satellite chip, pick ${find.n}`} />}
            {find.receipts?.length > 0 && <div className="receipt">receipts · {find.receipts.join(', ')}</div>}
            <div className="receipt">Sentinel-2 RGB only · bonus/README.md</div>
          </div>
        )}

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

      {drawer && (
        <div className="drawer panel" onClick={() => setDrawer(false)}>
          <div className="drawer-inner" onClick={(e) => e.stopPropagation()}>
            <div className="card-head"><b>Receipts behind this view</b><button className="x" onClick={() => setDrawer(false)}>×</button></div>
            <h3>Baseline</h3>
            <div className="receipt">check_city 533b3725f338e2f4 · residents and people in each worst-case zone today</div>
            <h3>Layers</h3>
            {Object.entries(data.meta).map(([k, v]) => (
              <div key={k} className="receipt">{k}: {[].concat(v.receipts ?? v.receipt ?? v.source ?? []).join(', ')}{v.caption ? ` · ${v.caption}` : ''}</div>
            ))}
            {view && (<>
              <h3>{MAYOR_LABEL[mayor]} · phase {phase} scoreboard ({view.scoreboard.receipts?.length ?? 0} call_ids)</h3>
              <div className="receipt-list">{(view.scoreboard.receipts ?? []).map((r) => <span key={r}>{r}</span>)}</div>
            </>)}
            <p className="card-foot">Every reply is in data/raw/replies/&lt;call_id&gt;.json and its ledger line in data/ledger/.</p>
          </div>
        </div>
      )}

      {earthTurn && <div className="earth-banner">{(scene?.title ?? "Earth's turn").toUpperCase()}</div>}

      <footer className="chronicler panel">
        📜 {scene ? `${scene.title}: ${scene.text}` : view
          ? `Phase ${phase}: the ${MAYOR_LABEL[mayor]} moved ${fmt(view.scoreboard.people_moved)} people from ${view.vacated.length} tiles. Landslide ${fmt(today?.today?.landslide)} → ${fmt(after.landslide)}, wildfire ${fmt(today?.today?.wildfire)} → ${fmt(after.wildfire)}.`
          : `Today: ${fmt(today?.today?.wildfire)} people in the wildfire zone, ${fmt(today?.today?.landslide)} in the landslide zone. Pick a mayor.`}
        <span className="src">{data.meta.people.caption}</span>
      </footer>
    </div>
  )
}
