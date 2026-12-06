// Run: node twin/src/map/people.test.mjs (no browser; uses the real layers, flows are built here for the test only)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { allocateDots, jitterInRing, addPeople } from './people.js'

const layers = new URL('../../public/layers/', import.meta.url)
const people = JSON.parse(readFileSync(new URL('people.json', layers)))
const tiles = JSON.parse(readFileSync(new URL('tiles.json', layers))).tiles
const tileById = Object.fromEntries(tiles.map((t) => [t.id, t]))
const dots = people.dots
const dest = tiles.filter((t) => t.kind === 'destination').map((t) => t.id).sort()
const sources = [...new Set(dots.map((d) => d[2]))].sort()
const vacated = sources.filter((_, i) => i % 2 === 0)
// three flows per vacated source, uneven weights
const flows = vacated.flatMap((s, i) => [0, 1, 2].map((k) => ({ from: s, to: dest[(i + k) % dest.length], people: 10 + 7 * k + (i % 5) })))

const a = allocateDots(dots, flows, vacated)
const b = allocateDots(dots, flows, vacated)
assert.deepEqual(a, b, 'deterministic')
assert.equal(a.unassigned, 0)

const vac = new Set(vacated)
let onVacated = 0
dots.forEach((d, i) => {
  if (vac.has(d[2])) {
    onVacated++
    assert.ok(a.to[i], 'every dot on a vacated tile is assigned')
  } else assert.equal(a.to[i], null, 'dots elsewhere stay')
})
assert.ok(onVacated > 100)

for (const s of vacated) {
  const idx = dots.map((d, i) => (d[2] === s ? i : -1)).filter((i) => i >= 0)
  const mine = flows.filter((f) => f.from === s)
  const total = mine.reduce((x, f) => x + f.people, 0)
  const got = new Map()
  for (const i of idx) got.set(a.to[i], (got.get(a.to[i]) ?? 0) + 1)
  assert.equal([...got.values()].reduce((x, v) => x + v, 0), idx.length)
  const wanted = new Map()
  for (const f of mine) wanted.set(f.to, (wanted.get(f.to) ?? 0) + f.people)
  for (const [to, p] of wanted) assert.ok(Math.abs((got.get(to) ?? 0) - (idx.length * p) / total) < 1, `flow ${s} -> ${to} within 1 dot`)
}

// a vacated tile with no outgoing flow keeps its dots and is reported
const lone = allocateDots(dots, [], [sources[0]])
assert.ok(lone.unassigned > 0 && lone.to.every((t) => t === null))

// jitter: inside the ring, deterministic, spread out
const ring = tileById[dest[0]].ring
const p1 = jitterInRing(ring, 7)
assert.deepEqual(p1, jitterInRing(ring, 7))
assert.notDeepEqual(p1, jitterInRing(ring, 8))
const xs = ring.map((c) => c[0])
const ys = ring.map((c) => c[1])
assert.ok(p1[0] >= Math.min(...xs) && p1[0] <= Math.max(...xs) && p1[1] >= Math.min(...ys) && p1[1] <= Math.max(...ys))

// layer behaviour on a stub scene (animate: false, so no GL is needed)
const scene = {
  primitives: { add: (c) => c, remove() {} },
  preRender: { listeners: new Set(), addEventListener(f) { this.listeners.add(f) }, removeEventListener(f) { this.listeners.delete(f) } },
  requestRender() {},
  isDestroyed: () => false,
}
const layer = addPeople(scene, people, { tileById }, new Map())
assert.deepEqual(layer.counts(), { dots: dots.length, moved: 0, exposed: 0 })
await layer.setPhase({ k: 1, vacated, flows }, { animate: false })
assert.equal(layer.counts().moved, onVacated)
layer.setHazard('all')
const withHazard = layer.counts().exposed
assert.ok(withHazard > 0)
layer.setHazard(null)
assert.equal(layer.counts().exposed, 0)
await layer.setPhase(null, { animate: false })
assert.equal(layer.counts().moved, 0)
layer.destroy()
assert.equal(scene.preRender.listeners.size, 0, 'listener removed')
console.log(`people.test: ok (${dots.length} dots, ${onVacated} on vacated tiles, ${withHazard} exposed in layer test)`)
