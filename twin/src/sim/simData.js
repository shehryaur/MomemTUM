// Shared helpers for the simulation UI. Everything shown comes from layers/sim.json
// (built by twin/scripts/build_layers.py) or, in the e2e test only, its fixture.

export const WORLD_ORDER = ['engineer', 'gardener', 'neighbour', 'planner', 'hybrid']
export const MAYORS = WORLD_ORDER.slice(0, 4)
export const HAZARDS = ['landslide', 'wildfire', 'flood_river', 'flood_coast']
export const HAZARD_SHORT = { landslide: 'Slide', wildfire: 'Fire', flood_river: 'River', flood_coast: 'Coast' }

export const WORLD_LABEL = {
  engineer: 'Engineer', gardener: 'Gardener', neighbour: 'Neighbour', planner: 'Planner', hybrid: 'Hybrid (§7 council)',
}
export const WORLD_ICON = {
  engineer: '🛠', gardener: '🌿', neighbour: '🤝', planner: '🏙', hybrid: '⚖',
}
export const WORLD_COLOR = {
  engineer: '#38bdf8', gardener: '#4ade80', neighbour: '#fbbf24', planner: '#f472b6', hybrid: '#a78bfa',
}

export const fmt = (n) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US'))

export function compact(n) {
  if (n === null || n === undefined) return '–'
  const v = Math.abs(n)
  if (v >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (v >= 1e4) return `${Math.round(n / 1e3)}k`
  return fmt(n)
}

export function maxSteps(sim) {
  if (sim?.meta?.max_steps) return sim.meta.max_steps
  return Math.max(0, ...WORLD_ORDER.map((w) => sim?.worlds?.[w]?.length ?? 0))
}

export function yearAt(sim, step) {
  const m = sim?.meta ?? {}
  return (m.start_year ?? 0) + step * (m.step_years ?? 0)
}

export function stepOf(sim, world, step) {
  if (!step) return null
  return sim?.worlds?.[world]?.[step - 1] ?? null
}

export function winnerAt(sim, step) {
  return (sim?.winner_by_step ?? []).find((w) => w.step === step) ?? null
}

export function floodTotal(after) {
  return (after?.flood_river ?? 0) + (after?.flood_coast ?? 0)
}

// People out of the four worst-case zones: sum of (today - step) per hazard.
export function peopleCut(sim, after) {
  const today = sim?.today?.after ?? {}
  return HAZARDS.reduce((sum, h) => sum + (today[h] ?? 0) - (after?.[h] ?? 0), 0)
}

export function sourceFile(sim) {
  return sim?.meta?.fixture ? 'e2e/fixtures/sim.fixture.json' : 'layers/sim.json'
}

export function srcPath(sim, world, step, field) {
  return `${sourceFile(sim)} · worlds.${world}[${step - 1}].${field}`
}

// Geometry for a built tile the exported plan does not cover (destination tiles): the median of
// the plan's own placed homes, computed from plan.json, never hard-coded.
function medianHome(data) {
  const known = (data?.plan?.placed ?? []).filter((p) => p.footprint_m2 > 0 && p.residents > 0 && p.height_m > 0)
  if (!known.length) return null
  const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
  return {
    perResident: median(known.map((p) => p.footprint_m2 / p.residents)),
    floors: median(known.map((p) => p.floors)),
    storey: median(known.map((p) => p.storey_m)),
  }
}

// The 3D winner view: the step's vacated/built tiles, with home geometry looked up
// from the exported adopted plan (layers/plan.json) where that tile has a footprint.
export function planFromStep(step, data) {
  if (!step) return null
  const known = new Map((data?.plan?.placed ?? []).map((p) => [p.tile, p]))
  const fb = medianHome(data)
  const placed = (step.built ?? [])
    .filter((b) => data?.tileById?.[b.tile])
    .map((b) => {
      const g = known.get(b.tile)
      if (g) return { ...g, residents: b.residents ?? g.residents }
      if (!fb || !(b.residents > 0)) return { tile: b.tile, residents: b.residents ?? 0 }
      return {
        tile: b.tile,
        residents: b.residents,
        floors: fb.floors,
        footprint_m2: b.residents * fb.perResident,
        storey_m: fb.storey,
        height_m: fb.floors * fb.storey,
        source: 'assumption: median of plan.json placed homes',
      }
    })
  const flows = (step.decisions ?? [])
    .filter((d) => d.people > 0 && d.tile && d.to && data?.tileById?.[d.tile] && data?.tileById?.[d.to])
    .map((d) => ({ from: d.tile, to: d.to, people: d.people }))
  return { vacated: step.vacated ?? [], placed, flows }
}
