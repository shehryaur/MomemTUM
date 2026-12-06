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

// Rates for a built tile the exported plan does not cover (destination tiles), read from the
// plan's own placed homes: floor space per resident, the fewest storeys, and one storey's height.
function planRates(data) {
  const known = (data?.plan?.placed ?? []).filter((p) => p.footprint_m2 > 0 && p.residents > 0 && p.height_m > 0)
  if (!known.length) return null
  const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
  return {
    floorSpacePerResident: median(known.map((p) => (p.footprint_m2 / p.residents) * p.floors)),
    minFloors: Math.min(...known.map((p) => p.floors)),
    storey: median(known.map((p) => p.storey_m)),
  }
}

// A home on a built tile missing from plan.json, sized inside the tile's real ring from
// layers/tiles.json (centroid and area), not at a median of other homes' footprints.
function tileHome(t, residents, rates) {
  const ring = t.ring.length > 1 && t.ring[0][0] === t.ring.at(-1)[0] && t.ring[0][1] === t.ring.at(-1)[1]
    ? t.ring.slice(0, -1) : t.ring
  const lat = ring.reduce((s, p) => s + p[1], 0) / ring.length
  const mx = 111320 * Math.cos((lat * Math.PI) / 180)
  const my = 110540
  let twice = 0
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i]
    const [x1, y1] = ring[(i + 1) % ring.length]
    twice += x0 * mx * (y1 * my) - x1 * mx * (y0 * my)
  }
  const area = Math.abs(twice) / 2
  const floorSpace = residents * rates.floorSpacePerResident
  const floors = Math.max(rates.minFloors, Math.ceil(floorSpace / area))
  return {
    tile: t.id,
    residents,
    floors,
    footprint_m2: Math.min(floorSpace / floors, area),
    storey_m: rates.storey,
    height_m: floors * rates.storey,
    source: 'computed: tile ring from layers/tiles.json; floor space and storey from plan.json',
  }
}

// The 3D winner view: the step's vacated/built tiles, with home geometry looked up
// from the exported adopted plan (layers/plan.json) where that tile has a footprint.
export function planFromStep(step, data) {
  if (!step) return null
  const known = new Map((data?.plan?.placed ?? []).map((p) => [p.tile, p]))
  const rates = planRates(data)
  const placed = (step.built ?? [])
    .filter((b) => data?.tileById?.[b.tile])
    .map((b) => {
      const g = known.get(b.tile)
      if (g) return { ...g, residents: b.residents ?? g.residents }
      if (!rates || !(b.residents > 0)) return { tile: b.tile, residents: b.residents ?? 0 }
      return tileHome(data.tileById[b.tile], b.residents, rates)
    })
  const flows = (step.decisions ?? [])
    .filter((d) => d.people > 0 && d.tile && d.to && data?.tileById?.[d.tile] && data?.tileById?.[d.to])
    .map((d) => ({ from: d.tile, to: d.to, people: d.people }))
  return { vacated: step.vacated ?? [], placed, flows }
}
