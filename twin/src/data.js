// The twin reads only the compact layers built from receipted data by
// twin/scripts/build_layers.py (served from twin/public/layers/). No synthetic data.
const BASE = `${import.meta.env.BASE_URL}layers/`

async function get(name) {
  const r = await fetch(`${BASE}${name}`)
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`)
  return r.json()
}

export async function loadTwinData() {
  const [meta, boundary, tiles, people, flood, runs, buildings] = await Promise.all([
    get('meta.json'),
    get('boundary.json'),
    get('tiles.json'),
    get('people.json'),
    get('flood.json'),
    get('runs.json'),
    get('buildings.json'),
  ])
  const finds = await fetch(`${BASE}finds.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  const tileById = Object.fromEntries(tiles.tiles.map((t) => [t.id, t]))
  for (const t of tiles.tiles) {
    let x = 0
    let y = 0
    for (const [lon, lat] of t.ring) {
      x += lon
      y += lat
    }
    t.centroid = [x / t.ring.length, y / t.ring.length]
  }
  return { meta, boundary, tiles: tiles.tiles, tileById, people, flood, runs, buildings, finds }
}

// Today's exposure per hazard and total residents, from the first scoreboard's "today" (check_city receipt).
export function todayFrom(runs) {
  for (const run of Object.values(runs)) {
    for (const [phase, mayors] of Object.entries(run)) {
      if (phase === 'bulletins' || phase === 'ethics' || phase === 'frontier') continue
      const first = Object.values(mayors)[0]
      if (first?.scoreboard?.today) return first.scoreboard
    }
  }
  return null
}
