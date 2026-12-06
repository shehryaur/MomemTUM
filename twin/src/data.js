// The twin reads only the compact layers built from receipted data by
// twin/scripts/build_layers.py (served from twin/public/layers/). No synthetic data.
const BASE = `${import.meta.env.BASE_URL}layers/`

// The e2e suite may point the simulation at a fixture; production never does.
const SIM_FIXTURE = new URLSearchParams(window.location.search).get('sim')

async function getSim() {
  if (SIM_FIXTURE) {
    const url = `${import.meta.env.BASE_URL}${SIM_FIXTURE.replace(/^\/+/, '')}`
    const r = await fetch(url)
    if (!r.ok) throw new Error(`sim fixture ${SIM_FIXTURE}: HTTP ${r.status}`)
    return r.json()
  }
  const r = await fetch(`${BASE}sim.json`)
  if (r.status === 404) return null // not built yet: the UI says so, it never falls back to the fixture
  if (!r.ok) throw new Error(`sim.json: HTTP ${r.status}`)
  // Dev and SPA hosts answer a missing file with index.html; that is "not built", not bad JSON.
  if ((r.headers.get('content-type') ?? '').includes('text/html')) return null
  return r.json()
}

async function get(name, optional = false) {
  const r = await fetch(`${BASE}${name}`)
  if (optional && r.status === 404) return null // an optional layer that was not built
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`)
  return r.json()
}

const getOptional = (name) => get(name, true)

export async function loadTwinData() {
  const [boundary, tiles, flood, runs, buildings, finds, projects, adoption, plan, sim] = await Promise.all([
    get('boundary.json'),
    get('tiles.json'),
    get('flood.json'),
    get('runs.json'),
    get('buildings.json'),
    getOptional('finds.json'),
    getOptional('projects.json'),
    getOptional('adoption.json'),
    getOptional('plan.json'),
    getSim(),
  ])
  const tileById = Object.fromEntries(tiles.tiles.map((t) => [t.id, t]))
  for (const t of tiles.tiles) {
    let x = 0
    let y = 0
    const ring = t.ring.length > 1 && t.ring[0][0] === t.ring.at(-1)[0] && t.ring[0][1] === t.ring.at(-1)[1] ? t.ring.slice(0, -1) : t.ring
    for (const [lon, lat] of ring) {
      x += lon
      y += lat
    }
    t.centroid = [x / ring.length, y / ring.length]
  }
  const projectList = projects?.projects ?? []
  const projectById = Object.fromEntries(projectList.map((p) => [p.id, p]))
  return { boundary, tiles: tiles.tiles, tileById, flood, runs, buildings, finds, projects: projectList, projectById, adoption, plan, sim }
}

// The adopted plan's map view (vacated tiles and flows) from the council run.
export function adoptedView(runs, adoption) {
  const m = adoption?.adopted
  return m ? runs?.final?.['5']?.[m] ?? null : null
}
