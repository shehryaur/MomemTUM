import * as Cesium from 'cesium'
import { HAZARD_COLORS } from '../theme'

// "How we fight it" as 3D pieces standing in the Utopia view: one low-poly kit per kind of fix (tree belt, terraced
// slope, green ravine, flood park, living shoreline, evacuation tower, shelter, masts, braced and isolated buildings,
// lifeline loop, goat herd ...), drawn at the sites src/fixSites.js resolves from the plan's data.
//
// const fx = addFixModels(viewer, { hazard, fixes: SOLUTIONS[hazard], sites: fixSites(hazard, data) })
//   fx.ready        Promise<boolean>: true once everything is in the scene
//   fx.show(bool)   show or hide every piece
//   fx.focus(name)  fly to that fix's sites and highlight it; focus() with no name frames all and clears the highlight
//   fx.destroy()    remove everything
//   fx.sites        the resolved sites (name, kind, idea, assumption, points)
//
// The pieces are a picture, not a survey: they are drawn far larger than life (a tree here is tens of metres tall) so they read
// from the twin's camera, and each stands at its site's point. No size, count or colour in this file is a data value.
// Everything is static (no frame loop): it costs nothing while the camera rests under requestRenderMode.

const SINK_M = 18 // parts that touch the ground start this far under it, so a slope shows no gap
const SAMPLE_LEVEL = 13 // the terrain level the twin's buildings are sampled at
const M_PER_DEG = 111320
const LABEL_UP_M = 150
const FRAME_M = 2600 // focus() with no name frames the sites this close to the first one
const S = 1.8 // picture scale: the kits below are laid out in a ~110 m radius, then drawn this much larger

// ---------------------------------------------------------------- palette (the twin's: theme.js + map/markers.js)
const C = {
  g1: '#15803d', g2: '#16a34a', g3: '#22c55e', g4: '#4ade80', olive: '#65a30d', lime: '#bef264',
  trunk: '#7c4a1e', wood: '#a16207', crate: '#d6a25a', straw: '#d9b44a', sand: '#e9d8a6',
  stone: '#cbd5e1', conc: '#e5e7eb', plaster: '#ece5da', white: '#f8fafc', steel: '#64748b', dark: '#334155', ink: '#111827',
  water: '#38bdf8', deep: '#0ea5e9', marsh: '#5eead4', teal: '#7ee8d6', glass: '#7dd3fc',
  roof: '#c2410c', amber: '#f59e0b', yellow: '#facc15', red: '#ef4444', rose: '#f43f5e', purple: '#a855f7',
  pink: '#f472b6', solar: '#1e3a8a', mint: '#34d399', skin: '#f1c9a5',
}
const PASTEL = ['#fda4af', '#93c5fd', '#fde68a', '#86efac', C.plaster, '#c4b5fd']
// accent of each kit: the colour of its label dot, its ground disc and its highlight
const ACCENT = {
  tree_belt: C.g2, forest: C.g3, terraced_slope: '#92400e', green_ravine: C.deep, flood_park: '#2563eb',
  living_shoreline: '#06b6d4', evac_tower: C.amber, shelter: '#fbbf24', fog_catcher: C.water, cool_roofs: '#fb923c',
  shade_corridor: C.g3, cool_plaza: C.teal, siren_mast: '#3b82f6', camera_mast: C.red, sensor_mast: C.wood,
  gauge_mast: '#3b82f6', base_isolation: C.purple, seismic_brace: C.rose, lifeline_loop: C.purple,
  solar_microgrid: C.yellow, goat_herd: C.olive, ember_homes: '#dc2626', relief_depot: C.mint, neighbour_hub: C.yellow,
}

// ---------------------------------------------------------------- builder: parts in metres around the site
// k.at(e, n) sets the anchor (its ground height is sampled); parts are then placed relative to it:
//   box(dx, dy, z, sx, sy, sz, colour, rot, [tiltX, tiltY])    z = height of the part's underside above the ground
//   cyl(dx, dy, z, r, h, colour, { top, slices, rot, tilt })   top = top radius (0 makes a cone or pyramid)
//   ball(dx, dy, zCentre, rx, ry, rz, colour)
// Ground-draped patches (they follow the terrain): disc(e, n, rx, ry, colour, alpha), ribbon(points, width, colour, alpha)
function builder(seed) {
  let a = (seed >>> 0) + 0x9e3779b9
  const rnd = () => { // small deterministic generator, so a site always looks the same
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const parts = []
  const patches = []
  let ax = 0
  let ay = 0
  const k = {
    rnd, parts, patches,
    at(e, n) { ax = e * S; ay = n * S; return k },
    box(dx, dy, z, sx, sy, sz, color, rot = 0, tilt = null) { parts.push({ t: 'box', ax, ay, dx: dx * S, dy: dy * S, z: z * S, sx: sx * S, sy: sy * S, sz: sz * S, color, rot, tilt }); return k },
    cyl(dx, dy, z, r, h, color, o = {}) { parts.push({ t: 'cyl', ax, ay, dx: dx * S, dy: dy * S, z: z * S, r: r * S, h: h * S, color, top: (o.top ?? r) * S, slices: o.slices ?? 8, rot: o.rot ?? 0, tilt: o.tilt ?? null }); return k },
    ball(dx, dy, z, rx, ry, rz, color) { parts.push({ t: 'ball', ax, ay, dx: dx * S, dy: dy * S, z: z * S, rx: rx * S, ry: ry * S, rz: rz * S, color }); return k },
    disc(e, n, rx, ry, color, alpha = 0.5) { patches.push({ t: 'disc', e: e * S, n: n * S, rx: rx * S, ry: ry * S, color, alpha }); return k },
    ribbon(pts, width, color, alpha = 0.8) { patches.push({ t: 'ribbon', pts: pts.map(([e, n]) => [e * S, n * S]), width: width * S, color, alpha }); return k },
  }
  return k
}

// ---------------------------------------------------------------- shared pieces
function tree(k, e, n, s = 1, kind = 0, z = 0) {
  k.at(e, n).cyl(0, 0, z, 2 * s, 11 * s, C.trunk, { slices: 6 })
  if (kind === 1) { // conical native
    k.cyl(0, 0, z + 8 * s, 11 * s, 16 * s, C.g1, { top: 0, slices: 7 }).cyl(0, 0, z + 18 * s, 8 * s, 14 * s, C.g2, { top: 0, slices: 7 })
  } else if (kind === 2) { // fruit tree of a food forest
    k.ball(0, 0, z + 15 * s, 11 * s, 11 * s, 8 * s, C.olive)
    for (let i = 0; i < 4; i++) k.ball(8 * s * Math.cos(i * 1.7), 8 * s * Math.sin(i * 1.7), z + (15 + (i % 2) * 4) * s, 2 * s, 2 * s, 2 * s, C.amber)
  } else {
    k.ball(0, 0, z + 18 * s, 10 * s, 10 * s, 11 * s, C.g2).ball(4 * s, 3 * s, z + 25 * s, 7 * s, 7 * s, 7 * s, C.g3)
  }
}
const shrub = (k, e, n, s = 1, color = C.g2) => k.at(e, n).ball(0, 0, 3 * s, 6 * s, 6 * s, 5 * s, color)
function house(k, e, n, o = {}) {
  const { w = 20, d = 16, h = 12, wall = C.plaster, roof = C.roof, flat = false, rot = 0 } = o
  k.at(e, n).box(0, 0, 0, w, d, h, wall, rot)
  if (flat) k.box(0, 0, h, w + 2, d + 2, 1.6, roof, rot)
  else k.cyl(0, 0, h, Math.max(w, d) * 0.74, h * 0.55, roof, { top: 0, slices: 4, rot: rot + Math.PI / 4 })
}
function person(k, e, n, color = C.teal, z = 0) {
  k.at(e, n).cyl(0, 0, z, 1.8, 6.5, color, { slices: 6 }).ball(0, 0, z + 8.6, 2.2, 2.2, 2.2, C.skin)
}
function people(k, n, r, colors = [C.teal, C.rose, C.amber, C.white]) {
  for (let i = 0; i < n; i++) {
    const a = k.rnd() * Math.PI * 2
    const d = r * (0.3 + 0.7 * k.rnd())
    person(k, d * Math.cos(a), d * Math.sin(a), colors[i % colors.length])
  }
}
function goat(k, e, n, rot, color) {
  const c = Math.cos(rot)
  const s = Math.sin(rot)
  k.at(e, n).box(0, 0, 4.5, 9, 4.2, 4.6, color, rot).box(6 * c, 6 * s, 7.5, 4, 3, 3.6, color, rot)
  k.cyl(6.5 * c, 6.5 * s, 11, 0.8, 2.6, C.dark, { top: 0, slices: 4 })
  for (const [lx, ly] of [[3, 1.4], [3, -1.4], [-3, 1.4], [-3, -1.4]]) k.box(lx * c - ly * s, lx * s + ly * c, 0, 1.2, 1.2, 4.6, C.dark, rot)
}
// a horn pointing outward from a pole (sirens)
function horn(k, z, yaw, color) {
  k.cyl(6.5 * Math.sin(yaw), -6.5 * Math.cos(yaw), z, 1.4, 9, color, { top: 4.6, slices: 8, rot: yaw, tilt: [Math.PI / 2, 0] })
}
function pole(k, h, accent) {
  k.at(0, 0).cyl(0, 0, 0, 2.4, h, C.steel, { slices: 6 })
  k.box(10, 0, 0, 10, 8, 7, C.conc).box(10, 0, 7, 11, 9, 1.4, accent)
  k.box(0, -4.5, h * 0.6, 11, 7, 0.9, C.solar, 0, [0.6, 0])
}
const path = (x0, x1, n, f) => Array.from({ length: n + 1 }, (_, i) => { const x = x0 + ((x1 - x0) * i) / n; return [x, f(x)] })

// ---------------------------------------------------------------- the kits (each fits a ~110 m radius)
const KITS = {
  // native tree belt / food-forest firebreak between the hill and the homes
  tree_belt(k) {
    const wave = (x) => 16 * Math.sin(x / 55)
    k.ribbon(path(-105, 105, 8, wave), 72, C.g2, 0.42)
    k.ribbon(path(-105, 105, 8, (x) => wave(x) - 46), 14, C.sand, 0.85)
    for (let i = 0; i < 10; i++) {
      const x = -96 + i * 21
      tree(k, x, wave(x) + 15, 0.9 + k.rnd() * 0.3, i % 3 === 1 ? 1 : 0)
      tree(k, x + 10, wave(x) - 14, 0.75 + k.rnd() * 0.2, 2)
      shrub(k, x + 4, wave(x) + 2, 0.8, C.g3)
    }
    for (let i = 0; i < 3; i++) house(k, -60 + i * 60, -78, { wall: PASTEL[i], rot: 0.1 * i })
  },
  // vacated land given back to native forest
  forest(k) {
    k.disc(0, 0, 105, 105, C.g1, 0.4)
    for (let i = 0; i < 26; i++) {
      const a = k.rnd() * Math.PI * 2
      const d = 96 * Math.sqrt(k.rnd())
      tree(k, d * Math.cos(a), d * Math.sin(a), 0.8 + k.rnd() * 0.5, i % 2)
    }
    for (let i = 0; i < 8; i++) shrub(k, (k.rnd() - 0.5) * 170, (k.rnd() - 0.5) * 170, 0.9, C.g4)
  },
  // terraces held by living walls, a drain down the middle, the homes that stay on top
  terraced_slope(k) {
    k.disc(0, 0, 100, 96, '#92400e', 0.22)
    for (let i = 0; i < 4; i++) {
      const w = 150 - i * 16
      const h = 8 + i * 9
      k.at(0, -52 + i * 30).box(0, 0, 0, w, 28, h, C.stone).box(0, -14.6, 0, w, 1.8, h, C.g3)
      for (let j = 0; j < 6; j++) k.ball(-w / 2 + 12 + (j * (w - 24)) / 5, -8, h + 3, 5, 5, 4, j % 2 ? C.g2 : C.g4)
      k.box(0, -15.8, 0, 7, 1.2, h, C.water)
    }
    k.ribbon([[0, -70], [0, -100]], 8, C.water, 0.85)
    house(k, -30, 74, { wall: PASTEL[0] })
    house(k, 28, 76, { wall: PASTEL[1] })
  },
  // a quebrada as a green ravine: a stepped channel with weirs and pools, trees on both banks, a footbridge
  green_ravine(k) {
    const pts = [[-104, -40], [-58, -10], [-16, -26], [26, 6], [66, -8], [106, 26]]
    k.ribbon(pts, 50, C.g3, 0.45).ribbon(pts, 14, C.water, 0.9)
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i]
      const rot = Math.atan2(pts[i + 1][1] - pts[i - 1][1], pts[i + 1][0] - pts[i - 1][0]) + Math.PI / 2
      k.disc(x + 8, y + 3, 13, 10, C.deep, 0.9)
      k.at(x, y).box(0, 0, 0, 24, 5, 5, C.stone, rot).box(0, 0, 0, 9, 5.4, 3, C.water, rot)
    }
    for (let i = 0; i < pts.length; i++) {
      tree(k, pts[i][0] + 4, pts[i][1] + 32, 0.8 + k.rnd() * 0.3, i % 2)
      tree(k, pts[i][0] - 6, pts[i][1] - 32, 0.8 + k.rnd() * 0.3, (i + 1) % 2)
    }
    k.at(46, -1).box(0, 0, 7, 9, 44, 1.8, C.wood, -0.3).cyl(-5, -19, 0, 1.4, 7, C.wood, { slices: 6 }).cyl(5, 19, 0, 1.4, 7, C.wood, { slices: 6 })
    person(k, 46, -1, C.rose, 8.8)
  },
  // floodplain park / water plaza: public space that can safely fill
  flood_park(k) {
    k.disc(0, 0, 104, 104, C.g3, 0.42)
    k.at(0, 0).cyl(0, 0, 0, 70, 1.2, C.conc, { slices: 28 }).cyl(0, 0, 0, 62, 2.6, C.stone, { slices: 28 })
    k.cyl(0, 0, 2.6, 54, 0.8, C.water, { slices: 28 }).cyl(0, 0, 3.4, 13, 2, C.g3, { slices: 10 })
    tree(k, 0, 0, 0.8, 0, 5.4)
    k.at(0, 0)
    for (let i = 0; i < 6; i++) k.box(64 * Math.cos(i * 1.05), 64 * Math.sin(i * 1.05), 1.2, 8, 3, 2, C.wood, i * 1.05 + Math.PI / 2)
    for (let i = 0; i < 9; i++) tree(k, 88 * Math.cos(i * 0.7), 88 * Math.sin(i * 0.7), 0.8 + k.rnd() * 0.25, i % 3 === 0 ? 1 : 0)
    people(k, 4, 100)
  },
  // living shoreline: sea, dunes with grass, wetland, a raised promenade, then the homes that stay (sea drawn north)
  living_shoreline(k) {
    k.ribbon([[-110, 96], [110, 96]], 36, C.deep, 0.55).ribbon([[-110, 62], [110, 62]], 36, C.sand, 0.9).ribbon([[-110, 30], [110, 30]], 26, C.marsh, 0.55)
    for (let i = 0; i < 6; i++) {
      const x = -92 + i * 37
      k.at(x, 60 + (i % 2) * 7).ball(0, 0, 0, 21, 13, 8 + (i % 3) * 2, C.sand)
      for (let j = 0; j < 3; j++) k.cyl(-8 + j * 8, -2 + j, 6, 2.4, 7, C.olive, { top: 0, slices: 5 })
      k.at(x + 14, 30).cyl(0, 0, 0, 1, 9, C.g1, { slices: 5 }).cyl(4, 3, 0, 1, 7, C.g2, { slices: 5 }).cyl(-3, 4, 0, 1, 8, C.g1, { slices: 5 })
    }
    for (let i = 0; i < 5; i++) {
      k.at(-88 + i * 44, 2).box(0, 0, 6, 44, 14, 2.2, C.conc).box(0, 6.6, 8.2, 44, 0.8, 2.4, C.white)
      k.cyl(-16, 0, 0, 2, 6, C.steel, { slices: 6 }).cyl(16, 0, 0, 2, 6, C.steel, { slices: 6 })
      k.cyl(0, -5.5, 8.2, 0.7, 11, C.dark, { slices: 5 }).ball(0, -5.5, 20, 1.8, 1.8, 1.8, C.yellow)
      person(k, -88 + i * 44 + 9, 2, [C.teal, C.rose, C.amber][i % 3], 8.2)
    }
    for (let i = 0; i < 4; i++) house(k, -78 + i * 52, -52, { wall: PASTEL[i] })
  },
  // vertical evacuation tower on the flat strip: open decks above the water, a signed way up
  evac_tower(k) {
    k.disc(0, 0, 70, 70, C.amber, 0.28)
    k.at(0, 0)
    for (const [x, y] of [[15, 15], [15, -15], [-15, 15], [-15, -15]]) k.cyl(x, y, 0, 2.6, 66, C.steel, { slices: 6 })
    k.box(0, 0, 0, 9, 9, 66, '#94a3b8')
    for (const z of [22, 44]) {
      k.box(0, 0, z, 38, 38, 2.4, C.conc)
      for (const [x, y, r] of [[0, 19, 0], [0, -19, 0], [19, 0, 1], [-19, 0, 1]]) k.box(x, y, z + 2.4, 38, 0.8, 3.2, C.amber, r * Math.PI / 2)
    }
    k.cyl(0, 0, 66, 28, 12, C.amber, { top: 0, slices: 4, rot: Math.PI / 4 })
    for (const s of [1, -1]) k.box(0, -15, 10.4, 37, 1.2, 1.2, C.steel, 0, [0, s * 0.63]).box(15, 0, 10.4, 37, 1.2, 1.2, C.steel, Math.PI / 2, [0, s * 0.63])
    person(k, 8, 9, C.teal, 24.4); person(k, -9, 6, C.rose, 24.4); person(k, 6, -8, C.white, 46.4); person(k, -7, -6, C.teal, 46.4)
    person(k, 34, -30, C.rose); person(k, 46, -42, C.teal); person(k, 26, -44, C.amber)
    k.ribbon([[60, -58], [22, -22]], 8, C.yellow, 0.85)
  },
  // shelter on safe ground with its signed route
  shelter(k) {
    k.disc(0, 12, 84, 70, '#fbbf24', 0.24)
    k.at(0, 14).box(0, 0, 0, 64, 38, 18, C.plaster).box(0, 0, 18, 62, 5, 8, C.plaster)
    k.box(0, -10, 21.6, 67, 23, 1.8, C.amber, 0, [0.42, 0]).box(0, 10, 21.6, 67, 23, 1.8, C.amber, 0, [-0.42, 0])
    k.cyl(0, -19.4, 11, 6.5, 1, C.white, { slices: 14, tilt: [Math.PI / 2, 0] })
    k.box(0, -20.3, 9.9, 8, 0.6, 2.4, C.g2).box(0, -20.3, 7.1, 2.4, 0.6, 8, C.g2)
    k.box(-14, -19.3, 0, 9, 0.8, 11, C.dark)
    k.cyl(40, -14, 0, 0.9, 30, C.steel, { slices: 5 }).box(45, -14, 24, 10, 0.6, 6, C.g3)
    const route = [[-104, -84], [-52, -66], [-10, -38], [-14, -10]]
    k.ribbon(route, 9, C.yellow, 0.9)
    for (let i = 0; i < 3; i++) {
      const [x, y] = route[i]
      k.at(x + 8, y + 12).cyl(0, 0, 0, 0.9, 13, C.steel, { slices: 5 }).box(0, 0, 9, 9, 0.8, 4.5, C.g2, 0.4)
      person(k, x + 22, y + 4, [C.teal, C.rose, C.white][i])
      person(k, x + 30, y + 10, [C.amber, C.teal, C.rose][i])
    }
  },
  // fog-catcher nets on the ridge feeding a tank and young trees
  fog_catcher(k) {
    k.disc(0, 0, 96, 80, C.olive, 0.3)
    for (let i = 0; i < 4; i++) {
      const x = -72 + i * 48
      const y = 24 + (i % 2) * 22
      k.at(x, y).cyl(-22, 0, 0, 1.3, 36, C.wood, { slices: 6 }).cyl(22, 0, 0, 1.3, 36, C.wood, { slices: 6 })
      k.box(0, 0, 10, 44, 0.8, 24, '#dbeafe').box(0, 0, 34, 46, 1.2, 1.2, C.steel).box(0, 0, 8, 44, 2.6, 1.8, C.deep)
      k.ribbon([[x, y], [0, -30]], 3, C.deep, 0.9)
    }
    k.at(0, -34).cyl(0, 0, 0, 11, 14, C.deep, { slices: 12 }).cyl(0, 0, 14, 12, 1.4, C.steel, { slices: 12 })
    for (let i = 0; i < 10; i++) shrub(k, -72 + i * 16, -62 - (i % 2) * 10, 0.7, C.g4)
  },
  // cool city kit: cool roofs, shade canopies, street trees, a water point
  cool_roofs(k) {
    k.disc(0, 0, 100, 78, '#fb923c', 0.2).ribbon([[-104, 0], [104, 0]], 18, '#e2e8f0', 0.75)
    for (let i = 0; i < 6; i++) house(k, -62 + (i % 3) * 62, i < 3 ? 40 : -40, { w: 26, d: 22, h: 13 + (i % 2) * 5, wall: PASTEL[i], roof: C.white, flat: true })
    const sails = [C.teal, C.amber, C.pink]
    for (let i = 0; i < 3; i++) {
      k.at(-31 + i * 62, 0)
      for (const [x, y] of [[10, 8], [10, -8], [-10, 8], [-10, -8]]) k.cyl(x, y, 0, 0.8, 13, C.steel, { slices: 5 })
      k.box(0, 0, 13, 24, 19, 0.9, sails[i], 0, [0, 0.12])
      tree(k, -62 + i * 62, 13, 0.6, 0)
      tree(k, -62 + i * 62, -13, 0.6, 0)
    }
    k.at(4, -3).cyl(0, 0, 0, 3, 6, C.deep, { slices: 8 }).ball(0, 0, 8, 2.6, 2.6, 2.6, C.water)
    person(k, -8, 2, C.rose); person(k, 44, -3, C.teal); person(k, -52, 3, C.white)
  },
  // shade corridor: a tree-lined ravine path between hill and port
  shade_corridor(k) {
    const pts = path(-106, 106, 8, (x) => 22 * Math.sin(x / 48))
    k.ribbon(pts, 54, C.g3, 0.4).ribbon(pts, 12, C.sand, 0.95).ribbon(pts.map(([x, y]) => [x, y - 11]), 5, C.water, 0.9)
    for (let i = 0; i < 10; i++) {
      const x = -98 + i * 21.5
      const y = 22 * Math.sin(x / 48)
      tree(k, x, y + 17, 0.78 + k.rnd() * 0.2, 0)
      tree(k, x + 10, y - 21, 0.78 + k.rnd() * 0.2, i % 3 === 0 ? 1 : 0)
      if (i % 3 === 1) person(k, x + 5, y, [C.teal, C.rose, C.amber][i % 3])
      if (i % 4 === 2) k.at(x, y + 7).box(0, 0, 0, 8, 2.6, 2.4, C.wood)
    }
  },
  // public square as a cool refuge: shade umbrellas, a fountain, benches, a ring of trees
  cool_plaza(k) {
    k.disc(0, 0, 100, 100, C.g3, 0.34)
    k.at(0, 0).cyl(0, 0, 0, 62, 1.6, '#f1f5f9', { slices: 28 })
    const sails = [C.teal, C.amber, C.pink]
    ;[[-27, 12], [27, 12], [0, -32]].forEach(([x, y], i) => k.cyl(x, y, 1.6, 1.4, 24, C.steel, { slices: 6 }).cyl(x, y, 20, 2, 7, sails[i], { top: 21, slices: 8 }))
    k.cyl(0, 0, 1.6, 9, 2.5, C.stone, { slices: 12 }).cyl(0, 0, 4.1, 7.6, 0.6, C.water, { slices: 12 }).cyl(0, 0, 4.1, 1.2, 6, C.stone, { slices: 6 }).ball(0, 0, 11.5, 3, 3, 3, C.water)
    for (let i = 0; i < 6; i++) k.box(48 * Math.cos(i * 1.05 + 0.5), 48 * Math.sin(i * 1.05 + 0.5), 1.6, 8, 2.6, 2.2, C.wood, i * 1.05 + 0.5 + Math.PI / 2)
    for (let i = 0; i < 8; i++) tree(k, 82 * Math.cos(i * 0.785), 82 * Math.sin(i * 0.785), 0.8, 0)
    for (const [x, y, c] of [[-22, 6, C.rose], [-30, 16, C.teal], [24, 6, C.white], [4, -26, C.amber], [-6, -36, C.teal]]) person(k, x, y, c, 1.6)
  },
  // tide / flood sirens
  siren_mast(k) {
    k.disc(0, 0, 52, 52, '#3b82f6', 0.28)
    pole(k, 62, '#3b82f6')
    for (let i = 0; i < 4; i++) horn(k, 56, (i * Math.PI) / 2, C.red)
    k.ball(0, 0, 65, 3.4, 3.4, 3.4, C.amber)
    person(k, -16, -12, C.teal); person(k, -24, -6, C.rose)
  },
  // fire cameras and sirens
  camera_mast(k) {
    k.disc(0, 0, 52, 52, C.red, 0.24)
    pole(k, 62, C.red)
    k.box(0, 0, 62, 8, 6, 5.5, C.white).cyl(0, -5, 64.7, 1.8, 4, C.ink, { slices: 8, tilt: [Math.PI / 2, 0] })
    k.box(0, 0, 67.5, 2, 2, 1, C.dark).ball(0, 0, 70, 2, 2, 2, C.red)
    horn(k, 50, 0.6, C.amber); horn(k, 50, 0.6 + Math.PI, C.amber)
    tree(k, 30, 26, 0.7, 1); tree(k, -28, 30, 0.75, 0)
  },
  // rain-threshold slope sensors
  sensor_mast(k) {
    k.disc(0, 0, 60, 56, C.wood, 0.26)
    pole(k, 50, C.yellow)
    k.box(0, 0, 50, 6, 6, 6, C.yellow).cyl(0, 0, 56, 0.5, 12, C.dark, { slices: 5 })
    k.cyl(-12, 8, 0, 0.9, 12, C.steel, { slices: 5 }).cyl(-12, 8, 12, 2, 5, C.water, { top: 4.5, slices: 8 })
    const stakes = [[-34, -26], [-10, -40], [18, -34], [40, -16]]
    k.ribbon([[0, 0], ...stakes, [0, 0]], 2.5, C.dark, 0.8)
    for (const [x, y] of stakes) k.at(x, y).cyl(0, 0, 0, 1.6, 9, C.steel, { slices: 6 }).ball(0, 0, 11, 2.6, 2.6, 2.6, C.yellow)
    horn(k.at(0, 0), 40, 0, C.red)
  },
  // river gauge with a siren and a small weather station
  gauge_mast(k) {
    k.disc(0, 0, 58, 52, '#3b82f6', 0.24).disc(30, -4, 26, 16, C.deep, 0.85)
    pole(k, 56, '#3b82f6')
    horn(k, 50, Math.PI / 2, C.red); horn(k, 50, -Math.PI / 2, C.red)
    k.box(0, 0, 56, 14, 1, 1, C.dark)
    for (const x of [-7, 0, 7]) k.ball(x, 0, 58.5, 1.8, 1.8, 1.8, C.white)
    k.at(30, -4)
    for (let i = 0; i < 6; i++) k.box(0, 0, i * 5, 3.6, 3.6, 5, i % 2 ? C.deep : C.white)
    k.box(0, 0, 30, 5, 5, 1.2, C.red)
  },
  // key building on base isolators: the building floats on pucks above its foundation
  base_isolation(k) {
    k.disc(0, 0, 86, 70, C.purple, 0.24)
    k.at(0, 0).box(0, 0, 0, 86, 56, 3, C.dark)
    for (const x of [-33, -11, 11, 33]) for (const y of [-19, 19]) k.cyl(x, y, 3, 4.4, 6, C.ink, { slices: 10 }).cyl(x, y, 9, 5.4, 1.2, C.yellow, { slices: 10 })
    k.box(0, 0, 10.2, 78, 46, 28, C.white).box(-12, 0, 38.2, 44, 40, 12, C.white)
    for (const z of [17, 27]) k.box(0, -23.3, z, 72, 0.8, 4.5, C.glass)
    k.box(-12, -20.4, 43, 13, 0.8, 3.6, C.red).box(-12, -20.4, 38.6, 3.6, 0.8, 12.4, C.red)
    k.cyl(24, 0, 38.2, 11, 0.8, '#fca5a5', { slices: 14 })
    k.at(56, -46).box(0, 0, 0, 14, 7, 6, C.white).box(0, 0, 6, 14, 7, 1, C.red)
    tree(k, -66, -40, 0.7, 0); tree(k, -60, 46, 0.7, 0); tree(k, 66, 44, 0.7, 1)
  },
  // seismic retrofit: existing buildings with steel cross braces and a strengthened base
  seismic_brace(k) {
    k.disc(0, 0, 80, 66, C.rose, 0.24)
    k.at(-22, 2).box(0, 0, 0, 46, 40, 3, C.steel).box(0, 0, 3, 40, 34, 46, C.plaster).box(0, 0, 49, 42, 36, 1.8, C.roof)
    for (const z of [18, 33]) k.box(0, 0, z, 41, 35, 1, '#94a3b8')
    for (const z of [10, 25, 40]) {
      for (const s of [1, -1]) k.box(0, -17.8, z, 40.6, 1.4, 1.8, C.rose, 0, [0, s * 0.36]).box(20.8, 0, z, 36.6, 1.4, 1.8, C.rose, Math.PI / 2, [0, s * 0.39])
    }
    k.at(38, -12).box(0, 0, 0, 24, 20, 16, PASTEL[1]).box(0, 0, 16, 26, 22, 1.6, C.roof)
    for (const s of [1, -1]) k.box(0, -10.8, 7, 27, 1.2, 1.6, C.rose, 0, [0, s * 0.55])
    house(k, 36, 36, { wall: PASTEL[2] })
    k.at(36, 36)
    for (const s of [1, -1]) k.box(0, -8.8, 5, 22, 1.2, 1.6, C.rose, 0, [0, s * 0.5])
    person(k, 4, -34, C.amber); person(k, 12, -38, C.white)
  },
  // looped lifelines: a pipe ring and a power ring around the buildings that must stay connected
  lifeline_loop(k) {
    k.disc(0, 0, 100, 100, C.purple, 0.18)
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14
      k.at(78 * Math.cos(a), 78 * Math.sin(a)).box(0, 0, 5, 36, 4.6, 4.6, i % 2 ? C.purple : '#c084fc', a + Math.PI / 2).cyl(0, 0, 0, 1.6, 5, C.steel, { slices: 5 })
    }
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2
      k.at(96 * Math.cos(a), 96 * Math.sin(a)).cyl(0, 0, 0, 5, 52, C.steel, { top: 1, slices: 4 })
      k.box(0, 0, 40, 22, 1.4, 1.4, C.dark, a + Math.PI / 2).box(0, 0, 47, 15, 1.4, 1.4, C.dark, a + Math.PI / 2).ball(0, 0, 53.5, 2, 2, 2, C.yellow)
    }
    k.at(-28, 22)
    for (const [x, y] of [[7, 7], [7, -7], [-7, 7], [-7, -7]]) k.cyl(x, y, 0, 1.4, 24, C.steel, { slices: 5 })
    k.cyl(0, 0, 24, 12, 12, C.deep, { slices: 12 }).cyl(0, 0, 36, 13, 5, C.steel, { top: 0, slices: 12 })
    k.at(24, -14).box(0, 0, 0, 34, 24, 18, C.white).box(0, 0, 18, 36, 26, 1.6, C.conc).box(0, -12.4, 9, 9, 0.8, 2.6, C.red).box(0, -12.4, 5.8, 2.6, 0.8, 9, C.red)
    house(k, -26, -34, { w: 28, d: 18, h: 11, wall: '#fde68a' })
    k.at(26, 34).box(0, 0, 0, 14, 10, 9, C.mint).box(0, 0, 9, 15, 11, 1.2, C.dark)
  },
  // solar microgrid: tilted panels, a battery container, the homes it feeds
  solar_microgrid(k) {
    k.disc(0, 0, 90, 72, C.yellow, 0.24)
    for (let i = 0; i < 12; i++) {
      k.at(-52 + (i % 4) * 26, 34 - Math.floor(i / 4) * 22).cyl(0, 0, 0, 1, 7, C.steel, { slices: 5 }).box(0, 0, 6, 22, 13, 0.9, C.solar, 0, [0.45, 0]).box(0, 0, 5.4, 23, 14, 0.5, C.white, 0, [0.45, 0])
    }
    k.at(58, 20).box(0, 0, 0, 12, 28, 11, C.mint).box(-6.2, 0, 4, 0.6, 20, 3, C.white)
    k.at(58, -20).cyl(0, 0, 0, 3.5, 40, C.steel, { top: 1, slices: 4 }).box(0, 0, 33, 16, 1.2, 1.2, C.dark)
    for (let i = 0; i < 3; i++) house(k, -50 + i * 44, -50, { wall: PASTEL[i], roof: C.white, flat: true })
  },
  // goat grazing fuel break: a herd keeps the dry grass short along the hill edge
  goat_herd(k) {
    k.disc(0, -8, 84, 62, C.lime, 0.5).ribbon(path(-104, 104, 6, (x) => 76 + 8 * Math.sin(x / 40)), 30, C.straw, 0.7)
    for (let i = 0; i < 16; i++) k.at(-98 + i * 13, 74 + (i % 3) * 5).cyl(0, 0, 0, 2.6, 10, C.straw, { top: 0, slices: 5 }).cyl(4, 3, 0, 2.2, 8, '#c9a13a', { top: 0, slices: 5 })
    const coats = [C.white, C.plaster, '#d6a25a', C.white, '#78716c']
    for (let i = 0; i < 10; i++) goat(k, -58 + (i % 5) * 28 + k.rnd() * 10, 22 - Math.floor(i / 5) * 34 + k.rnd() * 12, k.rnd() * 6.3, coats[i % coats.length])
    for (let i = 0; i < 12; i++) k.at(-88 + i * 16, -66).cyl(0, 0, 0, 1, 7, C.wood, { slices: 5 }).box(8, 0, 4.5, 16, 0.6, 0.9, C.wood)
    house(k, 66, -40, { w: 14, d: 12, h: 9, wall: C.wood, roof: C.straw })
    person(k, 46, -30, C.rose)
    k.at(-64, -44).box(0, 0, 0, 14, 5, 3, C.deep)
  },
  // ember-proof homes: non-combustible roofs and a clean gravel strip, the native plants left standing
  ember_homes(k) {
    k.disc(0, 0, 96, 78, '#dc2626', 0.16)
    const spots = [[-58, 32], [0, 40], [58, 30], [-30, -34], [32, -36]]
    spots.forEach(([x, y], i) => {
      k.disc(x, y, 24, 22, C.conc, 0.85)
      house(k, x, y, { w: 22, d: 18, h: 12, wall: PASTEL[i], roof: '#94a3b8' })
      k.box(0, 9.6, 9, 4, 0.8, 2.4, C.dark).cyl(14, -8, 0, 3, 7, C.deep, { slices: 8 })
      for (let j = 0; j < 3; j++) shrub(k, x - 26 + j * 4, y - 22 + j * 20, 0.8, j % 2 ? C.g2 : C.g1)
    })
    tree(k, 86, -6, 0.8, 1); tree(k, -88, -8, 0.8, 0)
  },
  // community relief stockpile: a store, crates, water tanks, the neighbours who run it
  relief_depot(k) {
    k.disc(0, 0, 84, 66, C.mint, 0.26)
    k.at(0, 16).box(0, 0, 0, 60, 32, 14, '#e2e8f0').cyl(0, 0, 14, 16, 60, C.mint, { slices: 14, tilt: [0, Math.PI / 2] }).box(0, -16.3, 0, 14, 0.8, 11, C.dark)
    k.box(18, -16.4, 8.5, 8, 0.6, 2.4, C.red).box(18, -16.4, 5.7, 2.4, 0.6, 8, C.red)
    k.at(-38, -32)
    for (let i = 0; i < 6; i++) k.box((i % 3) * 9 - 9, Math.floor(i / 3) * 9 - 4, 0, 8, 8, 8, i % 2 ? C.crate : '#c48a3f')
    k.box(-4, 0, 8, 8, 8, 8, C.crate).box(5, 2, 8, 8, 8, 8, '#c48a3f')
    k.at(36, -32)
    for (let i = 0; i < 3; i++) k.cyl(i * 12 - 12, 0, 0, 5, 12, C.deep, { slices: 10 }).cyl(i * 12 - 12, 0, 12, 5.4, 1, C.steel, { slices: 10 })
    k.cyl(-28, 22, 0, 0.9, 30, C.steel, { slices: 5 }).box(-23, 22, 24, 10, 0.6, 6, C.mint)
    person(k, 0, -30, C.teal); person(k, 8, -36, C.rose); person(k, -10, -40, C.amber)
  },
  // neighbour check-in network: a community house linked to the homes it looks after
  neighbour_hub(k) {
    k.disc(0, 0, 98, 98, C.yellow, 0.18)
    house(k, 0, 0, { w: 28, d: 22, h: 14, wall: C.white, roof: C.amber })
    k.cyl(18, 0, 0, 0.9, 32, C.steel, { slices: 5 }).box(23, 0, 26, 10, 0.6, 6, C.teal)
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + 0.3
      const [x, y] = [72 * Math.cos(a), 72 * Math.sin(a)]
      k.ribbon([[0, 0], [x, y]], 5, C.yellow, 0.85)
      house(k, x, y, { w: 18, d: 15, h: 10, wall: PASTEL[i], rot: a })
      person(k, x * 0.55, y * 0.55, C.teal)
      person(k, x * 0.55 + 6 * Math.sin(a), y * 0.55 - 6 * Math.cos(a), C.rose)
    }
  },
  // anything without a kit yet: a plain marker in the hazard's colour
  generic(k, accent) {
    k.disc(0, 0, 48, 48, accent, 0.3)
    k.at(0, 0).cyl(0, 0, 0, 12, 4, C.stone, { slices: 10 }).cyl(0, 0, 4, 5, 46, accent, { top: 0.6, slices: 4 }).ball(0, 0, 54, 4, 4, 4, C.white)
  },
}
export const FIX_KITS = Object.keys(KITS)

// ---------------------------------------------------------------- geometry
const colours = new Map()
const colour = (hex, alpha = 1) => {
  const key = `${hex}/${alpha}`
  if (!colours.has(key)) colours.set(key, Cesium.Color.fromCssColorString(hex).withAlpha(alpha))
  return colours.get(key)
}
const VF = Cesium.PerInstanceColorAppearance.VERTEX_FORMAT
const offset = ([lon, lat], e, n) => [lon + e / (M_PER_DEG * Math.cos(Cesium.Math.toRadians(lat))), lat + n / M_PER_DEG]

function partInstance(p, lonLat, ground) {
  let { z } = p
  let h = p.t === 'box' ? p.sz : p.h
  if (p.z === 0 && p.t !== 'ball' && (p.t === 'box' || p.top === p.r) && !p.tilt) { z -= SINK_M; h += SINK_M }
  let geometry
  let up
  if (p.t === 'box') {
    geometry = Cesium.BoxGeometry.fromDimensions({ dimensions: new Cesium.Cartesian3(p.sx, p.sy, h), vertexFormat: VF })
    up = z + h / 2
  } else if (p.t === 'cyl') {
    geometry = new Cesium.CylinderGeometry({ length: h, topRadius: p.top, bottomRadius: p.r, slices: p.slices, vertexFormat: VF })
    up = z + h / 2
  } else {
    geometry = new Cesium.EllipsoidGeometry({ radii: new Cesium.Cartesian3(p.rx, p.ry, p.rz), stackPartitions: 7, slicePartitions: 9, vertexFormat: VF })
    up = z
  }
  const [lon, lat] = offset(lonLat, p.ax, p.ay)
  const m = Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(lon, lat, ground))
  Cesium.Matrix4.multiply(m, Cesium.Matrix4.fromTranslation(new Cesium.Cartesian3(p.dx, p.dy, up)), m)
  if (p.rot) Cesium.Matrix4.multiply(m, Cesium.Matrix4.fromRotation(Cesium.Matrix3.fromRotationZ(p.rot)), m)
  if (p.tilt?.[1]) Cesium.Matrix4.multiply(m, Cesium.Matrix4.fromRotation(Cesium.Matrix3.fromRotationY(p.tilt[1])), m)
  if (p.tilt?.[0]) Cesium.Matrix4.multiply(m, Cesium.Matrix4.fromRotation(Cesium.Matrix3.fromRotationX(p.tilt[0])), m)
  return new Cesium.GeometryInstance({ geometry, modelMatrix: m, attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(colour(p.color)) } })
}

function patchInstance(p, lonLat) {
  const attributes = { color: Cesium.ColorGeometryInstanceAttribute.fromColor(colour(p.color, p.alpha)) }
  if (p.t === 'disc') {
    const [lon, lat] = offset(lonLat, p.e, p.n)
    const wide = p.rx >= p.ry
    return new Cesium.GeometryInstance({
      attributes,
      geometry: new Cesium.EllipseGeometry({
        center: Cesium.Cartesian3.fromDegrees(lon, lat), semiMajorAxis: Math.max(p.rx, p.ry), semiMinorAxis: Math.min(p.rx, p.ry),
        rotation: wide ? 0 : Math.PI / 2, granularity: Cesium.Math.toRadians(4),
      }),
    })
  }
  return new Cesium.GeometryInstance({
    attributes,
    geometry: new Cesium.CorridorGeometry({
      positions: Cesium.Cartesian3.fromDegreesArray(p.pts.flatMap(([e, n]) => offset(lonLat, e, n))), width: p.width, cornerType: Cesium.CornerType.ROUNDED,
    }),
  })
}

// ---------------------------------------------------------------- labels: the fix's name, "idea", and its placement assumption
function wrap(g, text, max) {
  const lines = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && g.measureText(next).width > max) { lines.push(line); line = word } else line = next
  }
  if (line) lines.push(line)
  return lines
}
function chip(name, accent, idea, assumption) {
  const K = 2 // drawn at 2x for sharp text
  const c = window.document.createElement('canvas')
  const g = c.getContext('2d')
  const nameFont = `600 ${13 * K}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`
  const smallFont = `500 ${10 * K}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`
  g.font = nameFont
  const nameW = g.measureText(name).width
  g.font = smallFont
  const tagW = idea ? g.measureText('IDEA').width + 12 * K : 0
  const top = (10 + 12) * K + nameW + (idea ? 8 * K + tagW : 0) + 12 * K
  const lines = assumption ? wrap(g, assumption, Math.max(top, 230 * K) - 24 * K) : []
  const w = Math.ceil(Math.max(top, lines.length ? 230 * K : 0))
  const h = (28 + lines.length * 13 + (lines.length ? 6 : 0)) * K
  c.width = w
  c.height = h + 8 * K
  g.fillStyle = 'rgba(10, 18, 28, 0.9)'
  g.strokeStyle = accent
  g.lineWidth = 1.5 * K
  g.beginPath()
  g.roundRect(K, K, w - 2 * K, h - 2 * K, 9 * K)
  g.fill()
  g.stroke()
  g.beginPath() // the little pointer under the chip
  g.moveTo(w / 2 - 6 * K, h - K); g.lineTo(w / 2, h + 7 * K); g.lineTo(w / 2 + 6 * K, h - K)
  g.fillStyle = accent
  g.fill()
  g.beginPath()
  g.arc(15 * K, 14 * K, 5 * K, 0, Math.PI * 2)
  g.fill()
  g.textBaseline = 'middle'
  g.font = nameFont
  g.fillStyle = '#f8fafc'
  g.fillText(name, 26 * K, 14.5 * K)
  g.font = smallFont
  if (idea) {
    const x = 26 * K + nameW + 8 * K
    g.fillStyle = '#fbbf24'
    g.beginPath()
    g.roundRect(x, 6 * K, tagW, 16 * K, 8 * K)
    g.fill()
    g.fillStyle = '#1f2937'
    g.fillText('IDEA', x + 6 * K, 14.5 * K)
  }
  g.fillStyle = '#cbd5e1'
  lines.forEach((line, i) => g.fillText(line, 12 * K, (34 + i * 13) * K))
  return { canvas: c, width: c.width / K, height: c.height / K }
}

// ---------------------------------------------------------------- public
export function addFixModels(viewer, { hazard, fixes = [], sites = [] } = {}) {
  const scene = viewer.scene
  const alive = () => !destroyed && !viewer.isDestroyed()
  const fallback = HAZARD_COLORS[hazard] ?? '#94a3b8'
  const wanted = new Set(fixes.map((f) => f.name))
  const rows = sites.filter((s) => s.points?.length && (!wanted.size || wanted.has(s.name)))
  const layers = new Map() // fix name -> { prims: [], halo, labels: [], centres: [] }
  const all = new Cesium.PrimitiveCollection()
  const labels = new Cesium.BillboardCollection({ scene })
  let destroyed = false
  let shown = true
  let focused = null
  scene.primitives.add(all)
  all.add(labels)

  async function heights(points) {
    const out = new Float64Array(points.length)
    const terrain = scene.terrainProvider
    if (!terrain || terrain instanceof Cesium.EllipsoidTerrainProvider || !points.length) return out
    const carto = points.map(([x, y]) => Cesium.Cartographic.fromDegrees(x, y))
    try {
      await Cesium.sampleTerrain(terrain, SAMPLE_LEVEL, carto)
    } catch (e) {
      window.console.warn('Fix models: terrain sampling failed, drawn at 0 m', String(e?.message ?? e).split('?')[0])
      return out
    }
    carto.forEach((c, i) => { out[i] = Number.isFinite(c.height) && c.height > -100 && c.height < 5000 ? c.height : 0 })
    return out
  }

  const ready = (async () => {
    // 1. lay every site out (pure data), 2. sample the ground under every anchor in one go, 3. build one batch per fix
    const plans = []
    const anchors = []
    rows.forEach((row, r) => row.points.forEach((lonLat, i) => {
      const accent = ACCENT[row.kind] ?? fallback
      const k = builder(r * 131 + i * 17 + row.name.length)
      ;(KITS[row.kind] ?? KITS.generic)(k, accent)
      const at = new Map()
      for (const p of k.parts) {
        const key = `${p.ax},${p.ay}`
        if (!at.has(key)) { at.set(key, anchors.length); anchors.push(offset(lonLat, p.ax, p.ay)) }
        p.anchor = at.get(key)
      }
      plans.push({ row, i, lonLat, accent, k, centre: anchors.push(lonLat) - 1 })
    }))
    const ground = await heights(anchors)
    if (!alive()) return false
    try { await Cesium.GroundPrimitive.initializeTerrainHeights() } catch { /* patches then load on their own */ }
    if (!alive()) return false

    const solid = () => new Cesium.PerInstanceColorAppearance({ translucent: false, closed: true })
    const draped = () => new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true })
    for (const row of rows) {
      const mine = plans.filter((p) => p.row === row)
      const layer = { prims: [], labels: [], centres: [], halo: null }
      const parts = mine.flatMap((pl) => pl.k.parts.map((p) => partInstance(p, pl.lonLat, ground[p.anchor])))
      const patches = mine.flatMap((pl) => pl.k.patches.map((p) => patchInstance(p, pl.lonLat)))
      if (parts.length) layer.prims.push(all.add(new Cesium.Primitive({ geometryInstances: parts, appearance: solid(), asynchronous: false, allowPicking: false })))
      if (patches.length) layer.prims.push(all.add(new Cesium.GroundPrimitive({ geometryInstances: patches, appearance: draped(), classificationType: Cesium.ClassificationType.BOTH, asynchronous: false, allowPicking: false })))
      layer.halo = all.add(new Cesium.GroundPrimitive({
        geometryInstances: mine.map((pl) => patchInstance({ t: 'disc', e: 0, n: 0, rx: 128 * S, ry: 128 * S, color: C.white, alpha: 0.3 }, pl.lonLat)),
        appearance: draped(), classificationType: Cesium.ClassificationType.BOTH, asynchronous: false, allowPicking: false, show: false,
      }))
      for (const pl of mine) {
        const g = ground[pl.centre]
        const art = chip(row.name, pl.accent, !!row.idea, pl.i === 0 ? row.assumption : null)
        layer.centres.push(Cesium.Cartesian3.fromDegrees(pl.lonLat[0], pl.lonLat[1], g + 30))
        layer.labels.push(labels.add({
          image: art.canvas, width: art.width, height: art.height,
          position: Cesium.Cartesian3.fromDegrees(pl.lonLat[0], pl.lonLat[1], g + LABEL_UP_M),
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          scaleByDistance: new Cesium.NearFarScalar(1200, 1.0, 16000, 0.5),
          translucencyByDistance: new Cesium.NearFarScalar(14000, 1.0, 40000, 0.0),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        }))
      }
      layers.set(row.name, layer)
    }
    all.show = shown
    scene.requestRender()
    return true
  })().catch((e) => {
    window.console.warn('Fix models failed to build', String(e?.message ?? e).split('?')[0])
    return false
  })

  function show(on) {
    shown = !!on
    if (!alive()) return
    all.show = shown
    scene.requestRender()
  }

  function highlight(name) {
    focused = layers.has(name) ? name : null
    for (const [n, layer] of layers) {
      layer.halo.show = n === focused
      for (const b of layer.labels) {
        b.scale = n === focused ? 1.18 : 1
        b.color = Cesium.Color.WHITE.withAlpha(!focused || n === focused ? 1 : 0.4)
      }
    }
    scene.requestRender()
  }

  // Fly to one fix's sites and highlight it; with no name, frame every piece and clear the highlight.
  async function focus(name, { heading = 18, pitch = -30, duration = 2.2 } = {}) {
    if (!(await ready) || !alive()) return false
    highlight(name ?? null)
    let pts = focused ? layers.get(focused).centres : [...layers.values()].flatMap((l) => l.centres)
    if (!focused && pts.length > 3) { // frame the cluster around the first fix, not the far outliers
      const near = pts.filter((p) => Cesium.Cartesian3.distance(p, pts[0]) < FRAME_M)
      if (near.length >= 3) pts = near
    }
    if (!pts.length) return false
    const sphere = Cesium.BoundingSphere.fromPoints(pts)
    await new Promise((resolve) => viewer.camera.flyToBoundingSphere(sphere, {
      offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(heading), Cesium.Math.toRadians(pitch), Math.max(focused ? 1100 : 1800, sphere.radius * 2.4)),
      duration, complete: resolve, cancel: resolve,
    }))
    if (alive()) scene.requestRender()
    return true
  }

  function destroy() {
    if (destroyed) return
    destroyed = true
    layers.clear()
    if (!viewer.isDestroyed()) {
      scene.primitives.remove(all) // destroys the batches and the labels with it
      scene.requestRender()
    }
  }

  return { ready, show, focus, destroy, sites: rows, get focused() { return focused } }
}
