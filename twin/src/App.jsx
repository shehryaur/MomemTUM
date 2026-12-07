import { useEffect, useMemo, useRef, useState } from 'react'
import { loadTwinData, adoptedView } from './data'
import TwinMap from './TwinMap'
import CameraHud, { FlyOverlay } from './CameraHud'
import { SplatStrip, SplatView, useSplats } from './SplatGallery.jsx'
import { BuildStory } from './BuildStory.jsx'
import Solutions from './Solutions.jsx'
import { Timeline, phaseBoard, phaseProjects } from './Timeline.jsx'
import CouncilPanel from './CouncilPanel.jsx'
import { Legend } from './Legend.jsx'
import { PHASE_HOLD_MS, STORY_HOLD_MS } from './map/story'
import { createSound } from './sound'
import { HAS_PHOTOREAL } from './map/base'
import { hazardSfx, playSfx, preloadSfx, stopAllSfx } from './sfx'
import { HAZARDS, HAZARD_COLORS, HAZARD_LABELS, fmt } from './theme'

const MOVABLE = ['flood_coast', 'flood_river', 'landslide', 'wildfire']
const MAYORS = ['engineer', 'gardener', 'neighbour', 'planner']
// The quake is city-wide: the chip plays it, and the panel says why moving people cannot lower it.
const QUAKE = 'liquefaction' // the hazard key the quake is scored through (PangeAI liquefaction zones)
const CHIP_LABELS = { ...HAZARD_LABELS, [QUAKE]: 'Earthquake' }
const EARTH_STAGE_LABELS = { ...HAZARD_LABELS, finale: 'Heat and earthquake · whole city' }
const HAZARD_SHORT = { flood_coast: 'Coast', flood_river: 'River', landslide: 'Slide', wildfire: 'Fire' }
const TODAY_SRC = 'check_city 533b3725f338e2f4'
const ADOPT_SRC = 'computed:scoring/adopt.py'
const BOTH_SRC = `${TODAY_SRC} · ${ADOPT_SRC}`
const SCOREBOARD_SRC = 'runs/final/adopted_scoreboard.json'

const withTool = (id) => (/^[0-9a-f]{16}$/.test(id) ? `check_city ${id}` : id)

function compact(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`
  return fmt(n)
}
const pct = (share) => `${(share * 100).toFixed(1)}%` // one decimal everywhere, like the MW and ha values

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
  const label = CHIP_LABELS[h]
  let delta = h === QUAKE ? 'whole city · retrofit only' : 'city-wide'
  let exact = ''
  if (h !== 'hot_days' && h !== QUAKE && board) {
    const t = board.today?.[h] ?? 0
    delta = utopia ? `${compact(t)} → ${compact(board.after?.[h] ?? t)}` : compact(t)
    exact = utopia ? `${fmt(t)} → ${fmt(board.after?.[h] ?? t)}` : fmt(t)
  }
  return (
    <button data-testid={`hz-${h}`} data-source={h === 'hot_days' ? TODAY_SRC : source} title={`${exact ? exact + ' people · ' : ''}source: ${h === 'hot_days' ? TODAY_SRC : source}`} className={`chip ${on ? 'on' : ''}`} style={{ '--c': HAZARD_COLORS[h] }} onClick={onClick}>
      <span className="dot" />
      <span className="chip-name">{label}</span>
      <span className="chip-delta">{delta}</span>
    </button>
  )
}

function Numbers({ board, hazard, utopia }) {
  if (!board) return <p className="note">Adoption data not built yet (run build_layers.py).</p>
  if (hazard === 'hot_days') {
    return <p className="note">Heat days are city-wide (source: {TODAY_SRC}). No one is moved for heat, so there is no per-zone count.</p>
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
  const power = board.power
  const clean = power?.clean_mw
  const local = power?.clean_share_local
  const reach = [['Shelter', power?.shelter_coverage], ['Tram stop', power?.transit_coverage]].filter(([, c]) => Number.isFinite(c?.value))
  const powerSrc = board.sources?.power ?? 'computed'
  return (
    <>
      {hazard === QUAKE && (
        <p className="note quake-note" data-testid="quake-note">
          An earthquake shakes the whole city, so moving people cannot lower it: only retrofitting buildings can. It is reported, not counted among the 4 movable hazards. It is scored through PangeAI's liquefaction zones, shown below.
        </p>
      )}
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
          {clean && <NumRow label="Clean power" from={clean.value} unit="MW" source={powerSrc} note={Number.isFinite(local?.value) ? `${pct(local.value)} of demand met locally` : undefined} />}
          {reach.length > 0 && (
            <div className="num-row" data-testid="num-row" data-source={reach.map(([name, c]) => `${name}: ${c.source} (${c.formula})`).join(' | ')} title={reach.map(([name, c]) => `${name}: ${c.formula} (${c.source}, ${SCOREBOARD_SRC})`).join('\n')}>
              <div className="num-label">Residents within reach</div>
              {reach.map(([name, c]) => <div key={name} className="mini"><span>{name}</span><b>{pct(c.value)}</b></div>)}
            </div>
          )}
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
  const best = {}
  for (const h of MOVABLE) {
    for (const m of metrics) {
      const key = `${h}.${m}`
      best[key] = Math.min(...MAYORS.map((x) => adoption.cells[x]?.[key] ?? Infinity))
    }
  }
  const cell = (x, h, m) => {
    const v = adoption.cells[x]?.[`${h}.${m}`]
    return <span data-source={ADOPT_SRC} className={`${m === 'people' ? 'ppl' : 'm2'} ${v === best[`${h}.${m}`] ? 'win' : ''}`} title={`${fmt(v)} ${m === 'people' ? 'people' : 'm² of buildings'}`}>{v === undefined ? '–' : compact(v)}</span>
  }
  return (
    <div className="why">
      <h3>Why this plan <small>still in the zone: people, then m² of buildings</small></h3>
      <table>
        <colgroup><col className="who-col" />{MOVABLE.map((h) => <col key={h} />)}<col className="won-col" /></colgroup>
        <thead>
          <tr><th />{MOVABLE.map((h) => <th key={h}>{HAZARD_SHORT[h]}</th>)}<th>Won</th></tr>
        </thead>
        <tbody>
          {MAYORS.map((x) => (
            <tr key={x} className={x === adoption.adopted ? 'adopted' : ''}>
              <td className="who">{x}{x === adoption.adopted && <span title="adopted"> ★</span>}</td>
              {MOVABLE.map((h) => <td key={h}>{cell(x, h, 'people')}{cell(x, h, 'buildings_m2')}</td>)}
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

const Icon = {
  play: <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.8v10.4c0 .6.6.9 1.1.6l8.2-5.2a.7.7 0 0 0 0-1.2L5.1 2.2C4.6 1.9 4 2.2 4 2.8Z" /></svg>,
  layers: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d="M8 2 14.5 5.3 8 8.6 1.5 5.3z" /><path d="m1.5 8.2 6.5 3.3 6.5-3.3M1.5 11 8 14.3l6.5-3.3" /></svg>,
  cube: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d="M8 1.8 14 5v6L8 14.2 2 11V5z" /><path d="M2 5l6 3.2L14 5M8 8.2v6" /></svg>,
  fly: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="1.5" y="4" width="9.5" height="8" rx="1.5" /><path d="m11 7 3.5-2v6L11 9" /></svg>,
  on: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2.5 6h2.5l3.5-3v10L5 10H2.5z" /><path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.6a6 6 0 0 1 0 8.8" /></svg>,
  off: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2.5 6h2.5l3.5-3v10L5 10H2.5z" /><path d="m11 6 4 4m0-4-4 4" /></svg>,
}

function Hero({ board }) {
  const moved = board?.people_moved
  if (!Number.isFinite(Number(moved))) return null
  const housed = board?.housed
  return (
    <div className="hero" data-source="computed:scoring/adopt.py" title="source: computed:scoring/adopt.py">
      <div className="hero-num">{fmt(moved)}</div>
      <div className="hero-label">people moved to safe ground</div>
      <div className="hero-sub">{Number.isFinite(Number(housed)) ? `${fmt(housed)} housed, all inside the city · ` : ''}<SourceChip source="computed:scoring/adopt.py" /></div>
    </div>
  )
}

export default function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [phase, setPhase] = useState(5) // 0 = today … 5 = utopia (layers/phases.json)
  const utopia = phase > 0
  const setUtopia = (u) => setPhase(u ? 5 : 0)
  const [council, setCouncil] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [hazard, setHazard] = useState(null)
  const [fly, setFly] = useState(false)
  const [tourTick, setTourTick] = useState(0)
  const [earthTurn, setEarthTurn] = useState(0)
  const [earthStage, setEarthStage] = useState(null)
  const [hudOpen, setHudOpen] = useState(false)
  const [sideOpen, setSideOpen] = useState(true) // the numbers panel on the right; × hides it, "Numbers" brings it back
  const [showMoves, setShowMoves] = useState(false)
  const [showFinds, setShowFinds] = useState(false)
  const [picked, setPicked] = useState(null)
  const [viewer, setViewer] = useState(null)
  const [photoreal, setPhotoreal] = useState(false)
  const spots = useSplats()
  const [showSplats, setShowSplats] = useState(false)
  const [splat, setSplat] = useState(null)
  const [storyRun, setStoryRun] = useState(false)
  const [storyStep, setStoryStep] = useState(null)
  const sound = useRef(null)
  sound.current ??= createSound()
  const [muted, setMuted] = useState(() => sound.current.muted)
  const sfx = (fn, ...a) => { const e = sound.current; e.unlock(); e[fn]?.(...a) }

  useEffect(() => {
    loadTwinData().then(setData).catch((e) => setError(String(e)))
  }, [])

  useEffect(() => { preloadSfx() }, [])

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return undefined
    const e = sound.current
    e.ambient(true)
    return e.attachCamera(viewer)
  }, [viewer])

  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return
      const k = e.key.toLowerCase()
      if (k === 'f') { sfx('click'); setFly((v) => !v) }
      if (k === 'm') toggleMute()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const board = useMemo(() => phaseBoard(data?.adoption, data?.phases, phase, data?.runs), [data, phase])
  const lastPhase = (data?.phases?.phases?.length ?? 6) - 1
  const phasePlan = data?.phases?.phases?.[phase] ?? null
  const view = useMemo(() => (utopia && data ? adoptedView(data.runs, data.adoption) : null), [utopia, data])
  const shownProjects = useMemo(() => (utopia && data ? phaseProjects(data.projects, data.phases, phase) : []), [utopia, data, phase])

  function toggleMute() {
    const e = sound.current
    e.unlock()
    e.setMuted(!e.muted)
    setMuted(e.muted)
    if (e.muted) stopAllSfx()
  }
  const toggleHazard = (h) => {
    sound.current.unlock() // recorded hazard bed replaces the synth blip
    hazardSfx(hazard !== h ? h : null)
    setEarthTurn(0)
    setHazard((cur) => (cur === h ? null : h))
  }
  const earth = () => {
    sound.current.unlock() // recorded boom + siren carry Earth's turn
    hazardSfx(null)
    playSfx('boom', 0.9)
    playSfx('siren', 0.55)
    setHazard(null)
    setEarthStage(null)
    setEarthTurn((n) => n + 1)
  }
  const tour = () => {
    sound.current.unlock() // recorded whoosh opens the tour
    hazardSfx(null)
    playSfx('whoosh', 0.7)
    setUtopia(true)
    setTourTick((n) => n + 1)
  }
  const startStory = () => {
    if (storyRun) return
    sound.current.unlock()
    hazardSfx(null)
    playSfx('whoosh', 0.6)
    setHazard(null); setEarthTurn(0); setFly(false); setSplat(null); setShowSplats(false); setPicked(null)
    setUtopia(true)
    setStoryRun(true)
  }
  const pickMode = (u) => {
    if (u === utopia && phase === (u ? lastPhase : 0)) return
    if (u) { sound.current.unlock(); playSfx('chime', 0.6) } else sfx('click')
    setPlaying(false)
    setUtopia(u)
  }

  // Story step "25 years": walk the phases from today to utopia inside the step's hold.
  useEffect(() => {
    if (storyStep !== 'phases' || !data) return undefined
    setPhase(0)
    let k = 0
    const t = setInterval(() => { k += 1; setPhase(Math.min(lastPhase, k)); if (k >= lastPhase) clearInterval(t) }, STORY_HOLD_MS / (lastPhase + 1))
    return () => { clearInterval(t); setPhase(lastPhase) }
  }, [storyStep, data]) // eslint-disable-line react-hooks/exhaustive-deps

  // Play: walk the phases from today to utopia, one hold each, then let the Earth hit the final city.
  useEffect(() => {
    if (!playing || !data) return undefined
    if (phase >= lastPhase) { setPlaying(false); earth(); return undefined }
    const t = setTimeout(() => { playSfx('chime', 0.4); setPhase((k) => Math.min(lastPhase, k + 1)) }, phase === 0 ? PHASE_HOLD_MS / 3 : PHASE_HOLD_MS)
    return () => clearTimeout(t)
  }, [playing, phase, data]) // eslint-disable-line react-hooks/exhaustive-deps

  const pickPhase = (k) => {
    if (k === phase) return
    sound.current.unlock()
    playSfx(k ? 'chime' : 'click', 0.5)
    setPlaying(false)
    setPhase(k)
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
  if (!data) {
    return (
      <div className="veil" data-testid="boot">
        <h1>Valparaíso Utopia</h1>
        <p className="veil-tag">Four simulated worlds in different sandboxes redesign the city to survive the Earth's worst case</p>
        <p>Reading the city's layers…</p>
        <div className="bar"><i /></div>
      </div>
    )
  }

  const srcs = board?.sources ?? {}
  const chipSource = [srcs.today ? withTool(srcs.today) : TODAY_SRC, ...(utopia ? [srcs.after ?? ADOPT_SRC] : [])].join(' · ')
  const project = picked?.kind === 'project' ? data.projectById[picked.id] : null
  const tile = picked?.kind === 'tile' ? data.tileById[picked.id] : null
  const find = picked?.kind === 'find' ? findFor(data.finds, picked.id) : null
  const home = picked?.kind === 'home' ? data.plan?.placed.find((p) => p.tile === picked.id) : null

  return (
    <div className={`app ${earthTurn ? 'earth' : ''} ${storyRun ? 'storying' : ''} ${council ? 'council-open' : ''} ${hudOpen ? 'hud-open' : ''} ${sideOpen ? '' : 'side-closed'}`}>
      <TwinMap
        data={data}
        hazard={earthTurn ? null : hazard}
        view={view}
        projects={shownProjects}
        phasePlan={phasePlan}
        earthTurn={earthTurn}
        onEarthTurnDone={() => setEarthTurn(0)}
        onEarthStage={setEarthStage}
        onViewer={setViewer}
        photoreal={photoreal}
        showMoves={showMoves}
        onPick={setPicked}
        tourTick={tourTick}
        fly={fly}
        showFinds={showFinds}
        story={storyStep}
      />

      <header className="topbar">
        <div className="brand">
          <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 19h20" stroke="#5eead4" strokeWidth="2" strokeLinecap="round" /><path d="M4 19V11l4-3 4 3v8M12 19v-6l4-4 4 4v6" fill="none" stroke="#eaeff4" strokeWidth="1.8" strokeLinejoin="round" /></svg>
          <b>Valparaíso Utopia</b><span>Utopia vs the Earth</span>
        </div>
        <div className="seg" role="group" aria-label="View">
          <button className={!utopia ? 'on' : ''} aria-pressed={!utopia} onClick={() => pickMode(false)}>Today</button>
          <button className={utopia ? 'on utopia' : 'utopia'} aria-pressed={utopia} onClick={() => pickMode(true)}>{phase > 0 && phase < lastPhase ? `Phase ${phase}` : 'Utopia'}</button>
        </div>
        <div className="actions">
          <button data-testid="tour" className="btn primary" onClick={tour}>{Icon.play}Tour</button>
          <button data-testid="story-btn" className={`btn ${storyRun ? 'on' : ''}`} onClick={startStory} title="The twin built up layer by layer, with every source">{Icon.layers}How it's built</button>
          {spots.length > 0 && <button data-testid="drone3d" className={`btn ${showSplats ? 'on' : ''}`} onClick={() => { sfx('click'); setShowSplats((v) => !v) }} title="Real places rebuilt in 3D from drone video">{Icon.cube}Drone 3D</button>}
          <button data-testid="fly" className={`btn ${fly ? 'on' : ''}`} onClick={() => { sfx('click'); setFly((v) => !v) }} title="WASD to fly, Q/E up/down">
            {Icon.fly}Fly{fly && <span className="hint-inline">WASD to fly, Q/E up/down</span>}
          </button>
          {HAS_PHOTOREAL && <button data-testid="photoreal" className={`btn ${photoreal ? 'on' : ''}`} onClick={() => { sfx('click'); setPhotoreal((v) => !v) }} title="Google Photorealistic 3D Tiles (via Cesium ion)">Photoreal</button>}
          <button data-testid="sound" className="btn icon" onClick={toggleMute} title={muted ? 'Sound off (M)' : 'Sound on (M)'} aria-label={muted ? 'Turn sound on' : 'Turn sound off'}>{muted ? Icon.off : Icon.on}</button>
          <button className="btn earth-btn" onClick={earth}><span className="pip" />Earth's turn</button>
        </div>
      </header>

      <div className="map-top">
        <div className="chips">
          {HAZARDS.map((h) => (
            <Chip key={h} h={h} on={hazard === h && !earthTurn} board={board} utopia={utopia} source={chipSource} onClick={() => toggleHazard(h)} />
          ))}
          <button data-testid="moves" className={`chip ${showMoves ? 'on' : ''}`} style={{ '--c': '#4ade80' }} onClick={() => { sfx('toggle', !showMoves); setShowMoves((v) => !v) }}>
            <span className="dot" /><span className="chip-name">Relocation routes</span>
          </button>
          {data.finds && (
            <button data-testid="finds" data-source="computed:bonus/finds.py" className={`chip ${showFinds ? 'on' : ''}`} style={{ '--c': '#db2777' }} onClick={() => { sfx('toggle', !showFinds); setShowFinds((v) => !v) }}>
              <span className="dot" /><span className="chip-name">Satellite model finds</span><span className="chip-delta">{fmt(data.finds.finds.length)}</span>
            </button>
          )}
        </div>
        <Legend dotResidents={data.people?.dot_residents} />
      </div>

      {!sideOpen && <button className="side-toggle" data-testid="side-toggle" onClick={() => { sfx('click'); setSideOpen(true) }} aria-expanded="false" title="Show the numbers panel">{Icon.layers}Numbers</button>}
      <aside className="side" aria-hidden={!sideOpen}>
        <button className="side-close" data-testid="side-close" onClick={() => { sfx('click'); setSideOpen(false) }} aria-expanded="true" aria-label="Hide the numbers panel" title="Hide the numbers panel">×</button>
        {project && <ProjectCard project={project} onClose={() => setPicked(null)} />}
        {tile && <TileCard tile={tile} onClose={() => setPicked(null)} />}
        {home && <HomeCard home={home} tile={data.tileById[home.tile]} onClose={() => setPicked(null)} />}
        {find && <FindCard find={find} onClose={() => setPicked(null)} />}
        {utopia && !hazard && <Hero board={board} />}
        <h2>{hazard === QUAKE ? 'Earthquake · whole city' : hazard ? HAZARD_LABELS[hazard] : '4 movable hazards'} · {!utopia ? 'today' : phase < lastPhase ? `today → phase ${phase} (${phasePlan?.years ?? ''})` : 'today → utopia'}</h2>
        <Numbers board={board} hazard={hazard} utopia={utopia} />
        {hazard && <Solutions hazard={hazard} utopia={utopia} />}
        <WhyTable adoption={board} />
      </aside>

      {earthTurn ? <div className="earth-banner"><b>EARTH'S TURN</b>{earthStage && <span data-testid="earth-stage">{EARTH_STAGE_LABELS[earthStage] ?? earthStage} · worst case</span>}</div> : null}
      <CameraHud viewer={viewer && !viewer.isDestroyed() ? viewer : null} boundary={data.boundary} fly={fly} open={hudOpen} onToggle={() => { sfx('click'); setHudOpen((v) => !v) }} />
      <FlyOverlay active={fly} />
      <BuildStory run={storyRun} data={data} spots={spots} viewer={viewer && !viewer.isDestroyed() ? viewer : null}
        onStep={(id) => { setStoryStep(id); if (id) sfx('click') }} onDone={() => { setStoryRun(false); if (spots.length) setShowSplats(true) }} />
      <SplatStrip spots={spots} open={showSplats && !splat} onPick={(sp) => { sound.current.unlock(); playSfx('whoosh', 0.6); setFly(false); setSplat(sp) }} onClose={() => setShowSplats(false)} />
      <SplatView spot={splat} viewer={viewer && !viewer.isDestroyed() ? viewer : null} onClose={() => { sfx('click'); setSplat(null) }} />
      <Timeline phases={data.phases} phase={phase} onPhase={pickPhase} council={council} onCouncil={() => { sfx('click'); setCouncil((v) => !v) }}
        playing={playing} onPlay={() => { sound.current.unlock(); if (!playing && phase >= lastPhase) setPhase(0); setPlaying((v) => !v) }} />
      <CouncilPanel data={data} phases={data.phases} phase={phase} open={council && !storyRun} onClose={() => setCouncil(false)}
        onAdopt={(k) => { pickPhase(k) }} />
      <footer className="hint">Drag to orbit · scroll to zoom · click a pin for its numbers · <kbd>F</kbd> fly · <kbd>M</kbd> sound</footer>
    </div>
  )
}
