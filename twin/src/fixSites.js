// Where each "How we fight it" fix stands in the Utopia view, and which 3D kit draws it (map/fixes3d.js).
//
// Data only. To add a fix: add it to hazardFixes.js (or pass the new batch as `fixes`), then either
//   - give it a row in FIX_KINDS below (key = `${hazard}|${name}`), or
//   - put `kind` (a kit name from KITS) and optionally `project` (a projects.json type) on the fix itself, or
//   - do nothing: KEYWORD_KINDS guesses the kit from the name and the fix is drawn as an idea in its hazard zone.
//
// Placement rules (no coordinate is written in this file):
//   in-plan fix -> the points of the adopted plan's projects of that `type` (twin/public/layers/projects.json)
//   idea fix    -> a stated rule over the hazard layers; its site carries `assumption: ...`, shown in the 3D label
// Only a few sites per fix are drawn (MAX_SITES, nearest the hazard's busiest tile): a picture choice, not a count.
import { SOLUTIONS } from './hazardFixes.js'

// Every kit map/fixes3d.js can draw.
export const KITS = [
  'tree_belt', 'forest', 'terraced_slope', 'green_ravine', 'flood_park', 'living_shoreline', 'evac_tower', 'shelter',
  'fog_catcher', 'cool_roofs', 'shade_corridor', 'cool_plaza', 'siren_mast', 'camera_mast', 'sensor_mast', 'gauge_mast',
  'base_isolation', 'seismic_brace', 'lifeline_loop', 'solar_microgrid', 'goat_herd', 'ember_homes', 'relief_depot',
  'neighbour_hub', 'generic',
]

// Idea placement rules. `zone`: the hazard's tiles with most residents in the zone (tiles.json in_zone).
// `flood`: the largest polygons of that flood (flood.json). `project`: beside the plan's projects of a type
// (for hazards with no zone tiles in the data: heat and the quake).
const zone = (hazard, why) => ({ rule: 'zone', hazard, assumption: `assumption: drawn on the ${why} tiles with most residents in the zone; the plan does not place it` })
const flood = (hazard, why) => ({ rule: 'flood', hazard, assumption: `assumption: drawn on the largest ${why} polygons; the plan does not place it` })
const beside = (type, label) => ({ rule: 'project', type, assumption: `assumption: drawn at the plan's ${label} sites; the plan does not place it` })

// key = `${hazard}|${fix name}`. `project` = the projects.json type whose points place it (in-plan fixes).
export const FIX_KINDS = {
  'flood_coast|Living shoreline': { kind: 'living_shoreline', project: 'living_shoreline' },
  'flood_coast|Tide alerts and sirens': { kind: 'siren_mast', project: 'flood_warning' },
  'flood_coast|Shelters on safe ground': { kind: 'shelter', project: 'shelters_and_routes' },
  'flood_coast|Looped lifelines': { kind: 'lifeline_loop', project: 'lifeline_redundancy' },
  'flood_coast|Vertical evacuation towers': { kind: 'evac_tower', place: flood('flood_coast', 'coastal flood') },

  'flood_river|Quebradas as green ravines': { kind: 'green_ravine', project: 'quebrada_drainage' },
  'flood_river|River gauges and sirens': { kind: 'gauge_mast', project: 'flood_warning' },
  'flood_river|Looped lifelines': { kind: 'lifeline_loop', project: 'lifeline_redundancy' },
  'flood_river|Floodplain parks': { kind: 'flood_park', place: flood('flood_river', 'river flood') },

  'landslide|Native roots on the slope': { kind: 'tree_belt', project: 'native_fire_belt' },
  'landslide|Slope stabilisation': { kind: 'terraced_slope', project: 'slope_stabilisation' },
  'landslide|Rain-threshold alerts': { kind: 'sensor_mast', project: 'landslide_monitoring' },
  'landslide|Quebrada drainage': { kind: 'green_ravine', project: 'quebrada_drainage' },
  'landslide|Rewild what we vacate': { kind: 'forest', project: 'native_forest' },

  'wildfire|Native fire belts': { kind: 'tree_belt', project: 'native_fire_belt' },
  'wildfire|Ember-proof homes': { kind: 'ember_homes', project: 'defensible_space' },
  'wildfire|Fire cameras and sirens': { kind: 'camera_mast', project: 'fire_detection' },
  'wildfire|Signed escape routes': { kind: 'shelter', project: 'shelters_and_routes' },
  'wildfire|Goat grazing fuel breaks': { kind: 'goat_herd', place: zone('wildfire', 'wildfire') },

  'liquefaction|Seismic retrofit': { kind: 'seismic_brace', project: 'seismic_retrofit' },
  'liquefaction|Looped lifelines': { kind: 'lifeline_loop', project: 'lifeline_redundancy' },
  'liquefaction|Shelters and drill routes': { kind: 'shelter', project: 'shelters_and_routes' },
  'liquefaction|Base isolation for key buildings': { kind: 'base_isolation', place: beside('seismic_retrofit', 'seismic retrofit') },
  'liquefaction|Community relief stockpiles': { kind: 'relief_depot', place: beside('shelter', 'shelter') },

  'hot_days|Cool city kit': { kind: 'cool_roofs', project: 'cool_city' },
  'hot_days|Shade corridors along quebradas': { kind: 'shade_corridor', place: beside('quebrada_drainage', 'quebrada drainage') },
  'hot_days|Public space as cool refuge': { kind: 'cool_plaza', place: beside('cool_city', 'cool city') },
  'hot_days|Neighbour check-in network': { kind: 'neighbour_hub', place: beside('cool_city', 'cool city') },

  // second batch (ideas: the plan places none of them)
  'flood_coast|Tsunami forest belt': { kind: 'tree_belt', place: flood('flood_coast', 'coastal flood') },
  'flood_river|Sunken plazas that flood': { kind: 'flood_park', place: flood('flood_river', 'river flood') },
  'flood_river|Trash wheel at quebrada mouths': { kind: 'green_ravine', place: beside('quebrada_drainage', 'quebrada drainage') },
  'landslide|Green ring above the barrios': { kind: 'tree_belt', place: zone('landslide', 'landslide') },
  'wildfire|Vineyard and orchard firebreak': { kind: 'tree_belt', place: zone('wildfire', 'wildfire') },
  'liquefaction|Cardboard-tube community hall': { kind: 'shelter', place: beside('shelter', 'shelter') },
  'hot_days|Cool-painted steps and murals': { kind: 'cool_plaza', place: beside('cool_city', 'cool city') },
  'hot_days|Wind-catcher towers': { kind: 'cool_roofs', place: beside('cool_city', 'cool city') },
}

// For fixes with no row above and no `kind` of their own (the next batch): first match on name + text wins.
export const KEYWORD_KINDS = [
  [/fog/i, 'fog_catcher'],
  [/goat|graz|herd/i, 'goat_herd'],
  [/solar|microgrid|battery/i, 'solar_microgrid'],
  [/tower|vertical evac/i, 'evac_tower'],
  [/isolat|hospital|clinic/i, 'base_isolation'],
  [/retrofit|brace|seismic/i, 'seismic_brace'],
  [/shoreline|dune|wetland|mangrove|promenade|seawall|reef/i, 'living_shoreline'],
  [/terrace|retaining|living wall|soil nail|stabilis|stabiliz/i, 'terraced_slope'],
  [/ravine|quebrada|channel|culvert|drain|swale|creek/i, 'green_ravine'],
  [/basin|water plaza|sponge|floodplain|retention|pond|park that floods/i, 'flood_park'],
  [/camera|drone|detect/i, 'camera_mast'],
  [/gauge|river level/i, 'gauge_mast'],
  [/sensor|threshold|monitor/i, 'sensor_mast'],
  [/siren|alert|alarm|warning|radio/i, 'siren_mast'],
  [/ember|defensible|roof vent|fire-safe home/i, 'ember_homes'],
  [/firebreak|fire belt|fuel break|food forest|native|roots|orchard/i, 'tree_belt'],
  [/rewild|reforest|forest/i, 'forest'],
  [/cool roof|white roof|canop|shade sail|cooling cent/i, 'cool_roofs'],
  [/corridor|tree-lined|avenue|green street/i, 'shade_corridor'],
  [/plaza|square|refuge|fountain|mist/i, 'cool_plaza'],
  [/stockpile|depot|relief|supplies|kitchen/i, 'relief_depot'],
  [/shelter|evacuation route|escape route|drill/i, 'shelter'],
  [/lifeline|loop|redundan|pipe|power line|water main/i, 'lifeline_loop'],
  [/neighbo|check-in|volunteer|brigade|committee|network/i, 'neighbour_hub'],
]

export const MAX_SITES = 3 // sites drawn per fix (picture choice)
const SPACING_M = 480 // two fixes are not drawn closer than this when the data offers another site
const M_PER_DEG = 111320

const dist = (a, b) => Math.hypot((a[0] - b[0]) * M_PER_DEG * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * M_PER_DEG)
const mid = (ring) => {
  const n = ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.length - 1 : ring.length
  let x = 0
  let y = 0
  for (let i = 0; i < n; i++) { x += ring[i][0]; y += ring[i][1] }
  return [x / n, y / n]
}
const ringArea = (ring) => {
  let a = 0
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  return Math.abs(a / 2)
}

export function kindOf(hazard, fix) {
  const row = FIX_KINDS[`${hazard}|${fix.name}`]
  if (row) return row.kind
  if (KITS.includes(fix.kind)) return fix.kind
  const text = `${fix.name} ${fix.line ?? fix.what ?? ''}`
  return KEYWORD_KINDS.find(([re]) => re.test(text))?.[1] ?? 'generic'
}

// The projects.json type an in-plan fix names: the row above, the fix's own `project`, or the last word of `source`.
function projectType(hazard, fix) {
  const row = FIX_KINDS[`${hazard}|${fix.name}`]
  if (row) return row.project ?? null
  if (fix.project) return fix.project
  if (fix.inPlan && typeof fix.source === 'string' && fix.source.includes('projects.json')) return fix.source.trim().split(/\s+/).at(-1)
  return null
}

function ideaRule(hazard, fix) {
  const row = FIX_KINDS[`${hazard}|${fix.name}`]
  if (row?.place) return row.place
  if (hazard === 'flood_coast' || hazard === 'flood_river') return flood(hazard, hazard === 'flood_coast' ? 'coastal flood' : 'river flood')
  if (hazard === 'hot_days') return beside('cool_city', 'cool city')
  if (hazard === 'liquefaction') return beside('seismic_retrofit', 'seismic retrofit')
  return zone(hazard, hazard)
}

// Where the camera goes when the hazard is picked: its busiest in-zone tile (the same rule the hazard effects use);
// for hazards with no zone tiles, the tile with most residents.
function anchorOf(hazard, data) {
  let best = null
  let score = -1
  for (const t of data.tiles ?? []) {
    const z = t.in_zone?.[hazard]
    const v = z ? (z.share > 0 ? z.residents : -1) : t.residents ?? 0
    if (v > score) { score = v; best = t }
  }
  return best ? mid(best.ring) : null
}

function candidates(rule, data) {
  if (rule.rule === 'project') return (data.projects ?? []).filter((p) => p.type === rule.type && Number.isFinite(p.lon) && Number.isFinite(p.lat)).map((p) => [p.lon, p.lat])
  if (rule.rule === 'flood') {
    return (data.flood?.polygons ?? []).filter((p) => p.hazard === rule.hazard)
      .sort((a, b) => ringArea(b.ring) - ringArea(a.ring)).slice(0, 12).map((p) => mid(p.ring))
  }
  return (data.tiles ?? []).filter((t) => t.in_zone?.[rule.hazard]?.share > 0)
    .sort((a, b) => b.in_zone[rule.hazard].residents - a.in_zone[rule.hazard].residents).slice(0, 12).map((t) => mid(t.ring))
}

// fixSites('wildfire', data) -> [{ name, kind, idea, assumption, source, points: [[lon, lat], ...], total }]
//   data: the twin's loaded data (projects, tiles, flood). fixes: defaults to SOLUTIONS[hazard].
//   idea: true when the plan does not place it (label it "idea"); assumption: the placement rule, or null.
//   total: how many sites the data offers for this fix (points is the few that are drawn).
export function fixSites(hazard, data, fixes = SOLUTIONS[hazard] ?? []) {
  const anchor = anchorOf(hazard, data)
  const rows = fixes.map((fix) => {
    const type = fix.inPlan === false ? null : projectType(hazard, fix)
    let rule = type ? { rule: 'project', type, assumption: null } : ideaRule(hazard, fix)
    let pts = candidates(rule, data)
    if (type && !pts.length) { // the plan has no such project: fall back to an idea placement, and say so
      rule = ideaRule(hazard, fix)
      pts = candidates(rule, data)
    }
    // nearest the anchor first (idea rules have already kept only the data's top polygons or tiles)
    if (anchor) pts = [...pts].sort((a, b) => dist(a, anchor) - dist(b, anchor))
    return { name: fix.name, kind: kindOf(hazard, fix), idea: !type || rule.assumption !== null, assumption: rule.assumption, source: fix.source ?? null, pts, total: pts.length, points: [] }
  })
  // fixes with the fewest sites choose first, so a single-site fix keeps its spot and the others move to their next site
  const taken = []
  for (const row of [...rows].sort((a, b) => a.total - b.total)) {
    const free = row.pts.filter((p) => taken.every((q) => dist(p, q) >= SPACING_M))
    const pool = free.length ? free : row.pts
    for (const p of pool) {
      if (row.points.length >= MAX_SITES) break
      if (row.points.every((q) => dist(p, q) >= SPACING_M)) row.points.push(p)
    }
    if (!row.points.length && pool.length) row.points.push(pool[0])
    taken.push(...row.points)
  }
  return rows.map((row) => ({ name: row.name, kind: row.kind, idea: row.idea, assumption: row.assumption, source: row.source, total: row.total, points: row.points }))
}
