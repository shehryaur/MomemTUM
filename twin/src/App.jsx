import { useEffect, useMemo, useState } from 'react'
import { loadTwinData, adoptedView } from './data'
import TwinMap from './TwinMap'
import SimMode from './sim/SimMode'
import Solutions from './Solutions.jsx'
import { HAZARDS, HAZARD_COLORS, HAZARD_LABELS, fmt } from './theme'

const MOVABLE = ['flood_coast', 'flood_river', 'landslide', 'wildfire']
const MAYORS = ['engineer', 'gardener', 'neighbour', 'planner']
const HAZARD_SHORT = { flood_coast: 'Coast', flood_river: 'River', landslide: 'Slide', wildfire: 'Fire' }
const TODAY_SRC = 'check_city 533b3725f338e2f4'
const HEAT_SRC = 'climate grid (NEX-GDDP-CMIP6, ~28 km)'
const ADOPT_SRC = 'computed:scoring/adopt.py'
const BOTH_SRC = `${TODAY_SRC} · ${ADOPT_SRC}`

const withTool = (id) => (/^[0-9a-f]{16}$/.test(id) ? `check_city ${id}` : id)

function compact(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`
  return fmt(n)
}

function SourceChip({ source }) {
  const s = String(source ?? 'assumption')
  if (s.startsWith('assumption')) return <span className="src amber">assumption</span>
  if (s.startsWith('computed')) return <span className="src grey" title={s}>computed</span>
  return <span className="src id" title={s}>{s.slice(0, 6)}</span>
}

function NumRow({ label, from, to, unit, source, tag, note }) {
  const same = to === undefined
  return (
    <div className="num-row" data-testid="num-row" data-source={source} title={`source: ${source}`}>
      <div className="num-label">{label}{tag && <span className="src amber">{tag}</span>}</div>
      <div className="num-val">
        <span className={same ? 'big' : 'was'}>{fmt(from)}</span>
        {!same && <><span className="arrow">→</span><span className="big good">{fmt(to)}</span></>}
        {unit && <span className="unit">{unit}</span>}
      </div>
      {note && <div className="note">{note}</div>}
    </div>
  )
}

function Chip({ h, on, board, utopia, source, onClick }) {
  const label = HAZARD_LABELS[h]
  let delta = 'city-wide'
  let exact = ''
  if (h !== 'hot_days' && board) {
    const t = board.today?.[h] ?? 0
    delta = utopia ? `${compact(t)} → ${compact(board.after?.[h] ?? t)}` : compact(t)
    exact = utopia ? `${fmt(t)} → ${fmt(board.after?.[h] ?? t)}` : fmt(t)
  }
  const src = h === 'hot_days' ? HEAT_SRC : source
  return (
    <button data-testid={`hz-${h}`} data-source={src} title={`${exact ? exact + ' people · ' : ''}source: ${src}`} className={`chip ${on ? 'on' : ''}`} style={{ '--c': HAZARD_COLORS[h] }} onClick={onClick}>
      <span className="dot" />
      <span className="chip-name">{label}</span>
      <span className="chip-delta">{delta}</span>
    </button>
  )
}

function Numbers({ board, hazard, utopia }) {
  if (!board) return <p className="note">Adoption data not built yet (run build_layers.py).</p>
  if (hazard === 'hot_days') {
    return <p className="note">Heat days are city-wide (source: {HEAT_SRC}). No one is moved for heat, so there is no per-zone count.</p>
  }
  const srcs = board.sources ?? {}
  const srcOf = (todayKey, afterKey) => {
    const t = srcs[todayKey] ? withTool(srcs[todayKey]) : TODAY_SRC
    return utopia ? `${t} · ${srcs[afterKey] ?? ADOPT_SRC}` : t
  }
  const src = srcOf('today', 'after')
  const srcBuilt = srcOf('today_built', 'after_built')
  const after = (v) => (utopia ? v : undefined)
  const hazardRows = (h) => {
    return [
      <NumRow key="p" label={`People in ${HAZARD_LABELS[h].toLowerCase()} zone`} from={board.today?.[h]} to={after(board.after?.[h])} source={src} />,
      <NumRow key="b" label="Buildings in zone" from={board.today_built?.[h]} to={after(board.after_built?.[h])} unit="m² footprint"
        source={h === 'liquefaction' && srcs.liquefaction_after ? srcOf('today_built', 'liquefaction_after') : srcBuilt} />,
    ]
  }
  const bio = board.biomass_t
  const green = board.green_ha
  const clean = board.power?.clean_mw
  return (
    <>
      {hazard ? hazardRows(hazard) : MOVABLE.map((h) => (
        <div key={h} className="num-row" data-testid="num-row" data-source={`${src} | ${srcBuilt}`} title={`people: ${src}\nm²: ${srcBuilt}`}>
          <div className="num-label">{HAZARD_LABELS[h]}</div>
          <div className="mini"><span>people</span><b>{fmt(board.today?.[h])}{utopia && ` → ${fmt(board.after?.[h])}`}</b></div>
          <div className="mini"><span>m²</span><b>{fmt(board.today_built?.[h])}{utopia && ` → ${fmt(board.after_built?.[h])}`}</b></div>
        </div>
      ))}
      {utopia && (
        <>
          <NumRow label="People moved" from={board.people_moved} source={ADOPT_SRC} />
          {clean && <NumRow label="Clean power" from={clean.value} unit="MW" source={board.sources?.power ?? 'computed'} />}
          {bio && <NumRow label="Biomass carbon" from={bio.today} to={bio.after} unit="t C" source={BOTH_SRC} note={`${fmt(bio.lost)} t C lost`} />}
          {green && <NumRow label="Green land" from={green.today} to={green.after} unit="ha" tag="includes assumption: rewilding" source={BOTH_SRC} />}
          {green && <NumRow label="Rewilding gain" from={green.gained_by_rewilding} unit="ha" tag="assumption: rewilding" source="assumption" />}
        </>
      )}
    </>
  )
}

function WhyTable({ adoption }) {
  if (!adoption?.cells) return null
  const metrics = ['people', 'buildings_m2']
  // the four mayors, plus the adopted board when it is a mix of them (the hybrid plan)
  const rows = MAYORS.includes(adoption.adopted) ? MAYORS : [...MAYORS, adoption.adopted]
  const best = {}
  for (const h of MOVABLE) {
    for (const m of metrics) {
      const key = `${h}.${m}`
      best[key] = Math.min(...MAYORS.map((x) => adoption.cells[x]?.[key] ?? Infinity))
    }
  }
  return (
    <div className="why">
      <h3>Why this plan</h3>
      <table>
        <thead>
          <tr><th />{MOVABLE.map((h) => <th key={h} colSpan={2}>{HAZARD_SHORT[h]}</th>)}<th>Won</th></tr>
          <tr className="sub"><th />{MOVABLE.flatMap((h) => [<th key={`${h}p`}>ppl</th>, <th key={`${h}b`}>m²</th>])}<th /></tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x} className={x === adoption.adopted ? 'adopted' : ''}>
              <td className="who">{x}{x === adoption.adopted && <span title="adopted"> ★</span>}</td>
              {MOVABLE.flatMap((h) => metrics.map((m) => {
                const v = adoption.cells[x]?.[`${h}.${m}`]
                return <td key={`${h}${m}`} data-source={ADOPT_SRC} className={v === best[`${h}.${m}`] ? 'win' : ''} title={fmt(v)}>{v === undefined ? '–' : compact(v)}</td>
              }))}
              <td>{adoption.cells_won?.[x] ?? 0}/8</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="rule" title={adoption.rule}>{adoption.rule}</p>
    </div>
  )
}

function findFor(finds, id) {
  const [prefix, n] = String(id).split('-')
  if (prefix === 'pick') return finds?.picks.find((p) => p.n === Number(n))
  return finds?.finds[Number(n)]
}

function HomeCard({ home, tile, onClose }) {
  const rows = [
    ['Residents placed', home.residents, '', home.source],
    ['Floors', home.floors, '', home.source],
    ['Footprint', home.footprint_m2, 'm²', home.source],
    ['Height', home.height_m, 'm', 'assumption', `assumption: floors x ${fmt(home.storey_m)} m storey`],
  ]
  return (
    <div className="pick" data-testid="home-card">
      <div className="pick-head"><b>New homes · {tile?.neighbourhood || home.tile}</b><button className="x" onClick={onClose}>×</button></div>
      {rows.map(([name, value, unit, source, tag]) => (
        <div key={name} className="pnum" data-testid="num-row" data-source={source} title={`source: ${source}`}>
          <span>{name}{tag && <small className="tag"> {tag}</small>}</span><b>{fmt(value)} <small>{unit}</small></b><SourceChip source={source} />
        </div>
      ))}
    </div>
  )
}

function ProjectCard({ project, onClose }) {
  return (
    <div className="pick" data-testid="project-card">
      <div className="pick-head"><b>{project.label}</b><button className="x" onClick={onClose}>×</button></div>
      <p className="what">{project.what}</p>
      <div className="tags">
        {project.hazards?.length ? project.hazards.map((h) => <span key={h} className="tag" style={{ '--c': HAZARD_COLORS[h] }}>{HAZARD_LABELS[h] ?? h}</span>) : <span className="tag">no hazard defended</span>}
        {project.rule && <span className="tag rule-tag">rule {project.rule}</span>}
      </div>
      {project.numbers?.map((n) => (n.value === null ? (
        <div key={n.name} className="pnum" data-testid="receipt-row" data-source={n.source}>
          <span>{n.name}</span>
          <SourceChip source={n.source} />
        </div>
      ) : (
        <div key={n.name} className="pnum" data-testid="num-row" data-source={n.source} title={`source: ${n.source}`}>
          <span>{n.name}</span>
          <b>{fmt(n.value)} <small>{n.unit}</small></b>
          <SourceChip source={n.source} />
        </div>
      )))}
    </div>
  )
}

function TileCard({ tile, onClose }) {
  return (
    <div className="pick">
      <div className="pick-head"><b>{tile.neighbourhood || tile.id}</b><button className="x" onClick={onClose}>×</button></div>
      <div className="pnum" data-testid="num-row" data-source={`read_sites ${tile.call_id}`}><span>Residents</span><b>{fmt(tile.residents)}</b></div>
      {HAZARDS.filter((h) => tile.in_zone?.[h]?.residents).map((h) => (
        <div key={h} className="pnum" data-testid="num-row" data-source={`read_sites ${tile.call_id}`}><span>{HAZARD_LABELS[h]}</span><b>{fmt(tile.in_zone[h].residents)} <small>in zone</small></b></div>
      ))}
      <div className="receipt">read_sites {tile.call_id}</div>
    </div>
  )
}

function FindCard({ find, onClose }) {
  const source = find.receipts?.length ? find.receipts.join(',') : 'computed:bonus/finds.py'
  return (
    <div className="pick">
      <div className="pick-head"><b>{find.n !== undefined ? `Pick ${find.n}: ` : ''}{find.class}</b><button className="x" onClick={onClose}>×</button></div>
      <div className="pnum" data-testid="num-row" data-source={source}><span>Zone</span><b>{HAZARD_LABELS[find.hazard] ?? find.hazard}</b></div>
      <div className="pnum" data-testid="num-row" data-source={source}><span>Zone share</span><b>{find.zone_share === undefined ? '–' : `${Math.round(find.zone_share * 100)}%`}</b></div>
      <div className="pnum" data-testid="num-row" data-source="computed:bonus/finds.py"><span>Confidence (our model)</span><b>{find.confidence === undefined ? '–' : `${Math.round(find.confidence * 100)}%`}</b></div>
      {find.chip && <img className="sat" src={`${import.meta.env.BASE_URL}layers/${find.chip}`} alt={`satellite chip, pick ${find.n}`} />}
      {find.receipts?.length > 0 && <div className="receipt">receipts · {find.receipts.join(', ')}</div>}
      <div className="receipt">Sentinel-2 RGB only</div>
    </div>
  )
}

export default function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [utopia, setUtopia] = useState(true)
  const [hazard, setHazard] = useState(null)
  const [fly, setFly] = useState(false)
  const [tourTick, setTourTick] = useState(0)
  const [earthTurn, setEarthTurn] = useState(0)
  const [allWorst, setAllWorst] = useState(false)
  const [sideOpen, setSideOpen] = useState(true) // the numbers panel on the right; × hides it, "Numbers" brings it back
  const [showMoves, setShowMoves] = useState(false)
  const [showFinds, setShowFinds] = useState(false)
  const [picked, setPicked] = useState(null)
  const [simOn, setSimOn] = useState(false)
  const [simInfo, setSimInfo] = useState(null)

  useEffect(() => {
    loadTwinData().then(setData).catch((e) => setError(String(e)))
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA/.test(e.target.tagName)) setFly((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const board = data?.adoption
  const view = useMemo(() => {
    if (simOn) return simInfo?.plan ?? null
    return utopia && data ? adoptedView(data.runs, data.adoption) : null
  }, [utopia, data, simOn, simInfo])

  const toggleHazard = (h) => {
    setEarthTurn(0)
    setAllWorst(false)
    setHazard((cur) => (cur === h ? null : h))
  }
  const toggleAll = () => {
    setEarthTurn(0)
    setHazard(null)
    setAllWorst((v) => !v)
  }
  const earth = () => {
    setHazard(null)
    setAllWorst(false)
    setEarthTurn((n) => n + 1)
  }
  const tour = () => {
    setUtopia(true)
    setTourTick((n) => n + 1)
  }

  if (error) {
    return (
      <div className="boot boot-error">
        <h1>Valparaíso Utopia</h1>
        <p>Could not load the layers.</p>
        <pre>{error}</pre>
        <p className="note">Run <code>python3 twin/scripts/build_layers.py</code> first.</p>
      </div>
    )
  }
  if (!data) return <div className="boot"><h1>Valparaíso Utopia</h1><p>Loading the city…</p></div>

  const srcs = board?.sources ?? {}
  const chipSource = [srcs.today ? withTool(srcs.today) : TODAY_SRC, ...(utopia ? [srcs.after ?? ADOPT_SRC] : [])].join(' · ')
  const project = picked?.kind === 'project' ? data.projectById[picked.id] : null
  const tile = picked?.kind === 'tile' ? data.tileById[picked.id] : null
  const find = picked?.kind === 'find' ? findFor(data.finds, picked.id) : null
  const home = picked?.kind === 'home' ? data.plan?.placed.find((p) => p.tile === picked.id) : null

  return (
    <div className={`app ${earthTurn ? 'earth' : ''} ${simOn ? 'sim-on' : ''} ${sideOpen ? '' : 'side-closed'}`}>
      <TwinMap
        data={data}
        hazard={earthTurn ? null : hazard}
        allWorst={allWorst}
        view={view}
        projects={utopia ? data.projects : []}
        earthTurn={earthTurn}
        onEarthTurnDone={() => { setEarthTurn(0); setAllWorst(true) }}
        showMoves={showMoves}
        onPick={setPicked}
        tourTick={tourTick}
        fly={fly}
        showFinds={showFinds}
      />

      <header className="topbar">
        <div className="brand">Valparaíso Utopia</div>
        <div className="seg">
          <button className={!utopia && !simOn ? 'on' : ''} onClick={() => { setUtopia(false); setSimOn(false) }}>Today</button>
          <button className={utopia && !simOn ? 'on' : ''} onClick={() => { setUtopia(true); setSimOn(false) }}>Utopia</button>
          <button data-testid="sim" className={simOn ? 'on' : ''} onClick={() => setSimOn(true)}>Simulation</button>
        </div>
        <button data-testid="tour" className="btn" onClick={tour}>Tour</button>
        <button data-testid="fly" className={`btn ${fly ? 'on' : ''}`} onClick={() => setFly((v) => !v)} title="WASD to fly, Q/E up/down">
          Fly{fly && <span className="hint-inline">WASD to fly, Q/E up/down</span>}
        </button>
        <button className="btn earth-btn" onClick={earth}>Earth's turn</button>
      </header>

      {simOn && <SimMode data={data} onStep={setSimInfo} />}

      <div className="chips">
        {HAZARDS.map((h) => (
          <Chip key={h} h={h} on={hazard === h && !earthTurn && !allWorst} board={board} utopia={utopia} source={chipSource} onClick={() => toggleHazard(h)} />
        ))}
        <button data-testid="hz-all" className={`chip ${allWorst ? 'on' : ''}`} style={{ '--c': '#f97316' }} onClick={toggleAll} title="every movable worst case at once">
          <span className="dot" /><span className="chip-name">All worst cases</span>
        </button>
        <button data-testid="moves" className={`chip ${showMoves ? 'on' : ''}`} style={{ '--c': '#16a34a' }} onClick={() => setShowMoves((v) => !v)}>
          <span className="dot" /><span className="chip-name">Moves</span>
        </button>
        {data.finds && (
          <button data-testid="finds" data-source="computed:bonus/finds.py" className={`chip ${showFinds ? 'on' : ''}`} style={{ '--c': '#db2777' }} onClick={() => setShowFinds((v) => !v)}>
            <span className="dot" /><span className="chip-name">Model sees</span><span className="chip-delta">{fmt(data.finds.finds.length)}</span>
          </button>
        )}
      </div>

      {!sideOpen && <button className="side-toggle" data-testid="side-toggle" onClick={() => setSideOpen(true)} aria-expanded="false" title="Show the numbers panel">Numbers</button>}
      <aside className="side" aria-hidden={!sideOpen}>
        <button className="side-close" data-testid="side-close" onClick={() => setSideOpen(false)} aria-expanded="true" aria-label="Hide the numbers panel" title="Hide the numbers panel">×</button>
        {project && <ProjectCard project={project} onClose={() => setPicked(null)} />}
        {tile && <TileCard tile={tile} onClose={() => setPicked(null)} />}
        {home && <HomeCard home={home} tile={data.tileById[home.tile]} onClose={() => setPicked(null)} />}
        {find && <FindCard find={find} onClose={() => setPicked(null)} />}
        <h2>{hazard ? HAZARD_LABELS[hazard] : '4 movable hazards'} · {utopia ? 'today → utopia' : 'today'}</h2>
        <Numbers board={board} hazard={hazard} utopia={utopia} />
        {hazard && <Solutions hazard={hazard} utopia={utopia} />}
        <WhyTable adoption={board} />
      </aside>

      {hazard === 'liquefaction' && <div className="map-caption">{fmt(board?.today?.liquefaction ?? 0)} residents, {fmt(board?.today_built?.liquefaction ?? 0)} m² in liquefaction zones ({withTool(board?.sources?.today)})</div>}
      {earthTurn && <div className="earth-banner">EARTH'S TURN</div>}
      <footer className="hint">drag to orbit · scroll to zoom · click any project for its numbers · F to fly</footer>
    </div>
  )
}
