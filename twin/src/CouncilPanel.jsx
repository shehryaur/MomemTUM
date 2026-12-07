import { useEffect, useMemo, useRef, useState } from 'react'
import { buildModel, buildScene, drawFrame, CANVAS_H, CANVAS_W, FRAME_MS, MS_PER_S, TIE_RATIO, STEP_MS, HOLD_MS, NAMED_PLACES } from './map/sandbox'
import { fmt } from './theme'
import './council.css'

const MAYORS = [
  { id: 'engineer', name: 'Engineer', lean: 'Codes and lifelines first.' },
  { id: 'gardener', name: 'Gardener', lean: 'Nature-based ravines, native fire belts.' },
  { id: 'neighbour', name: 'Neighbour', lean: 'Early warning, shelters, consent.' },
  { id: 'planner', name: 'Planner', lean: 'Compact infill, upgrade settlements.' },
]
const HAZARD_NAMES = { landslide: 'landslide', wildfire: 'wildfire', flood_coast: 'coastal flood', flood_river: 'river flood' }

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
    const r = run?.[String(k)]?.[m.id]
    const plan = { weights: r?.weights, reasons: r?.reasons ?? {} }
    if (fromPhases?.[m.id]) {
      const c = fromPhases[m.id]
      return { ...m, ...plan, added: c.new_vacated ?? [], flows: c.flows ?? [], moved: c.people_moved, after: c.after ?? {}, floorLeft: c.floor_left, cut: c.cut, worst: c.worst_off_name, won: !!c.won }
    }
    const sb = r?.scoreboard ?? {}
    const cand = ethics?.candidates?.[m.id] ?? {}
    return { ...m, ...plan, added: r?.vacated ?? [], flows: r?.flows ?? [], moved: sb.people_moved, after: sb.after ?? {}, floorLeft: sb.floor_left ?? cand.floor_left, cut: cand.cut, worst: cand.worst_off_name, won: ethics?.adopted === m.id }
  })
  const cuts = cards.map((c) => c.cut).filter((c) => Number.isFinite(c))
  const spread = cuts.length ? (Math.max(...cuts) - Math.min(...cuts)) / Math.max(...cuts) : 1
  return { cards, prior, meta, src, ethics, tie: cuts.length === cards.length && spread <= TIE_RATIO }
}

const nameOf = (id) => MAYORS.find((m) => m.id === id)?.name ?? id
const listNames = (ids) => (ids?.length ? ids.map(nameOf).join(', ') : '–')

function places(tileById, ids) {
  const names = [...new Set(ids.map((id) => tileById?.[id]?.neighbourhood).filter(Boolean))]
  if (!names.length) return ''
  const more = names.length - NAMED_PLACES
  return ` in ${names.slice(0, NAMED_PLACES).join(', ')}${more > 0 ? ` and ${more} more neighbourhoods` : ''}`
}

// The agent's reasoning for this phase, rebuilt step by step from the saved run (no live model call).
function traceOf(c, view, tileById) {
  const steps = []
  const w = c.weights
  if (w) {
    const parts = Object.entries(HAZARD_NAMES).filter(([key]) => w[key] !== undefined).map(([key, label]) => `${label} ${w[key]}`)
    steps.push({ label: 'Weighs the hazards', text: parts.join(' · '), quote: c.reasons.weights, hi: { kind: 'hazard' } })
  }
  if (view.prior.length) steps.push({ label: 'Starts from earlier phases', text: `Keeps the ${fmt(view.prior.length)} tiles already vacated and rewilded.`, hi: { kind: 'prior' } })
  steps.push({ label: 'Picks who moves', text: `Vacates ${fmt(c.added.length)} new tiles${places(tileById, c.added)}.`, quote: c.reasons.caps, hi: { kind: 'added' } })
  const dest = new Set(c.flows.map((f) => f[1])).size
  steps.push({ label: 'Routes them to safe ground', text: `${fmt(c.flows.length)} routes to ${fmt(dest)} destination tiles. People moved so far (all phases): ${fmt(c.moved)}.`, hi: { kind: 'flows' } })
  steps.push({ label: 'Checks what is left', text: `Still in the landslide zone: ${fmt(c.after.landslide)}. Still in the wildfire zone: ${fmt(c.after.wildfire)}.`, hi: { kind: 'hazard' } })
  steps.push({ label: 'Checks the floor', text: `Still facing 2+ hazards: ${fmt(c.floorLeft)}.`, note: 'Lit tiles: where hazard zones overlap on the map (a picture, not that count).', hi: { kind: 'floor' } })
  if (c.worst) steps.push({ label: 'Finds the worst off', text: `Worst-off neighbourhood: ${c.worst}.`, hi: { kind: 'worst', name: c.worst } })
  steps.push({ label: 'Hands in its plan', text: `§7 score (total exposure cut, not a head count): ${fmt(c.cut)}.`, hi: { kind: 'added' } })
  steps.push({ label: 'The §7 rule decides', ...verdictOf(c, view), hi: c.won ? { kind: 'flows' } : { kind: 'floor' } })
  return steps
}

function verdictOf(c, view) {
  const e = view.ethics
  if (!e) return { text: c.won ? 'Picked by the §7 rule.' : 'Not picked.', won: c.won }
  const inFloor = e.floor_tier?.includes(c.id)
  const inBand = e.band?.includes(c.id)
  const winner = nameOf(e.adopted)
  const checks = [
    `Floor tier (fewest left facing 2+ hazards): ${inFloor ? 'in' : 'out'}.`,
    inFloor ? `Near-tie band (score within 1% of the best): ${inBand ? 'in' : 'out'}.` : null,
    e.max_regret?.[c.id] !== undefined ? `Largest regret across the three ethics lenses: ${e.max_regret[c.id]}.` : null,
  ].filter(Boolean)
  let outcome = `Picked by the §7 rule.`
  if (!c.won) {
    if (!inFloor) outcome = `Not picked: out of the floor tier, so ${winner}'s plan wins.`
    else if (!inBand) outcome = `Not picked: outside the near-tie band, so ${winner}'s plan wins.`
    else outcome = `Not picked: in the near-tie band; the rule picked ${winner}.`
  }
  return { text: checks.join(' '), outcome, won: c.won }
}

export default function CouncilPanel({ data, phases, phase, onAdopt, open, onClose }) {
  const k = Math.max(1, phase ?? 1)
  const canvases = useRef([])
  const hiRef = useRef({ idx: -1, hi: null })
  const paintRef = useRef(null)
  const thinkRef = useRef(null)
  const [reduced, setReduced] = useState(false)
  const [picked, setPicked] = useState(null) // last hovered, focused or clicked agent; sticky so the trace stays readable
  const [shown, setShown] = useState(0)
  const [hl, setHl] = useState(0)
  const [held, setHeld] = useState(false) // pointer on a step: stop walking the highlight

  const scene = useMemo(() => (data?.boundary && data?.tiles ? buildScene(data) : null), [data])
  const view = useMemo(() => (data ? resolveCards(data, phases, k) : null), [data, phases, k])
  const models = useMemo(
    () => (scene && view ? view.cards.map((c) => buildModel(scene, { prior: view.prior, added: c.added, flows: c.flows })) : []),
    [scene, view],
  )
  const winnerIdx = view ? Math.max(0, view.cards.findIndex((c) => c.won)) : 0
  const activeIdx = view ? Math.max(0, view.cards.findIndex((c) => c.id === picked)) : 0
  const idx = picked && view?.cards.some((c) => c.id === picked) ? activeIdx : winnerIdx
  const card = view?.cards[idx]
  const steps = useMemo(() => (card && view ? traceOf(card, view, data?.tileById) : []), [card, view, data])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Reveal the trace one step at a time, then walk the highlight through the steps.
  useEffect(() => {
    if (!open || !steps.length) return undefined
    if (reduced) {
      setShown(steps.length)
      setHl(steps.length - 1)
      return undefined
    }
    let n = 1
    setShown(1)
    setHl(0)
    let id = setInterval(() => {
      n += 1
      setShown(Math.min(n, steps.length))
      setHl(Math.min(n, steps.length) - 1)
      if (n >= steps.length) {
        clearInterval(id)
        let j = steps.length - 1
        id = setInterval(() => { j = (j + 1) % steps.length; setHl(j) }, HOLD_MS)
      }
    }, STEP_MS)
    return () => clearInterval(id)
  }, [open, steps, reduced])

  const hlStep = held ? held.i : hl
  useEffect(() => {
    hiRef.current = { idx, hi: steps[hlStep]?.hi ?? null }
    if (reduced) paintRef.current?.()
  }, [idx, steps, hlStep, reduced])

  // keep the step the sandbox is showing in view inside the trace pane (never scrolls the page)
  useEffect(() => {
    const box = thinkRef.current
    const el = box?.querySelector('.cn-step.is-hl') ?? box?.querySelector('.cn-caret')
    if (!box || !el) return
    const top = el.offsetTop - box.offsetTop
    if (top < box.scrollTop + 24 || top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - 28)
  }, [hlStep, shown, idx])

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
    const paint = (secs, still) => ctxs.forEach((ctx, i) => ctx && models[i] && drawFrame(ctx, scene, models[i], secs, still, hiRef.current.idx === i ? hiRef.current.hi : null))
    if (reduced) {
      paintRef.current = () => paint(0, true)
      paint(0, true)
      return () => { paintRef.current = null }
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
  const e = view.ethics
  const winner = view.cards[winnerIdx]
  const shownPick = view.meta?.pick && view.meta.pick !== winner?.id ? view.meta : null
  const thinking = shown < steps.length

  return (
    <section className="council" aria-label="Council of four sandbox worlds">
      <header className="cn-head">
        <div className="cn-title">
          <strong title={years ? phases?.years_source : undefined}>Council · Phase {k}{years ? ` (${years})` : ''}</strong>
          <span>Four simulated worlds, each in its own sandbox. Hover or tab to one to watch it think.</span>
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
      <div className="cn-body">
        <div className="cn-grid" role="group" aria-label="Sandbox worlds">
          {view.cards.map((c, i) => {
            const active = i === idx
            const step = active ? steps[hlStep] : null
            return (
              <article
                key={c.id}
                data-testid="cn-tile"
                data-mayor={c.id}
                className={`cn-card cn-tile ${c.won ? 'is-won' : ''} ${active ? 'is-active' : ''}`}
                role="button"
                tabIndex={0}
                aria-pressed={active}
                aria-label={`${c.name}${c.won ? `, the §7 pick for phase ${k}` : ' proposal'}. Show its thinking`}
                onMouseEnter={() => setPicked(c.id)}
                onFocus={() => setPicked(c.id)}
                onClick={() => setPicked(c.id)}
                onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setPicked(c.id) } }}
              >
                <canvas ref={(el) => { canvases.current[i] = el }} className="cn-canvas" aria-label={`${c.name} sandbox: hazards and moves for phase ${k}`} role="img" />
                <div className="cn-tile-head">
                  <span className="cn-name">{c.won && <b className="cn-star" aria-hidden="true">★</b>}{c.name}</span>
                  {c.won && <span className="cn-pick" title="Chosen by the §7 ethics rule">§7 pick</span>}
                </div>
                <p className="cn-lean">{c.lean}</p>
                <p className="cn-tile-foot">{step ? step.label : 'hover to see its thinking'}</p>
              </article>
            )
          })}
        </div>
        <aside className="cn-side">
          <div className="cn-verdict" data-testid="cn-verdict">
            <strong>★ §7 rule picks {winner?.name ?? '–'}</strong>
            <span>
              Floor tier: {listNames(e?.floor_tier)}. Near-tie band: {listNames(e?.band)}.
              {e && ` Ethics lenses ${e.lenses_disagree ? 'disagree' : 'agree'}.`}
            </span>
            {shownPick && <span className="cn-shown">City shown for {shownPick.years ?? `phase ${k}`}: {nameOf(shownPick.pick)}, {shownPick.pick_source}.</span>}
            {view.tie && <span className="cn-shown">All four plans score within 0.1% of each other, so the pick is a near tie.</span>}
          </div>
          <div className="cn-think" ref={thinkRef} data-testid="cn-trace" data-mayor={card?.id} aria-live="polite">
            <div className="cn-think-head">
              <b>{card?.name}</b>
              <span className={thinking ? 'is-thinking' : ''}>{thinking ? 'thinking' : 'reasoning'}</span>
            </div>
            <ol className="cn-steps">
              {steps.slice(0, shown).map((s, i) => (
                <li
                  key={`${card?.id}-${i}`}
                  data-testid="cn-step"
                  className={`cn-step ${i === hlStep ? 'is-hl' : ''} ${s.outcome ? (s.won ? 'is-won' : 'is-lost') : ''}`}
                  onMouseEnter={() => setHeld({ i })}
                  onMouseLeave={() => setHeld(false)}
                >
                  <span className="cn-step-label">{s.label}</span>
                  <span className="cn-step-text">{s.text}</span>
                  {s.quote && <q className="cn-quote" title="The agent's own words, saved in the run">{s.quote}</q>}
                  {s.note && <span className="cn-step-note">{s.note}</span>}
                  {s.outcome && <span className="cn-outcome">{s.outcome}</span>}
                </li>
              ))}
              {thinking && <li className="cn-caret" aria-hidden="true"><i /><i /><i /></li>}
            </ol>
          </div>
          <p className="cn-honest" data-testid="cn-honest">Sandboxes are a picture: moving dots show where people go, not how many; hazards are drawn on PangeAI hazard zones (illustrative); rewilding of vacated land is an assumption. The thinking replays each agent's saved run ({view.src}, runs/final), not a live model call; every number in it comes from the scoreboards.</p>
        </aside>
      </div>
    </section>
  )
}
