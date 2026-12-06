// Twin E2E: start the twin keyless (VITE_ARCGIS_KEY= npx vite --port 5190), then: node twin/e2e/twin.e2e.mjs (PLAYWRIGHT_PATH=<playwright package dir>)
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const PW = process.env.PLAYWRIGHT_PATH ?? `${process.env.HOME}/.npm/_npx/d6c95a2c1e52845a/node_modules/playwright`
const { chromium } = require(PW)

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SHOTS = process.env.SHOTS ?? path.resolve(HERE, 'shots')
const BASE = process.env.TWIN_URL ?? process.env.BASE_URL ?? 'http://localhost:5190'
const HEADED = process.env.HEADED === '1'
fs.mkdirSync(SHOTS, { recursive: true })

const results = []
const consoleErrors = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const redact = (s) => String(s).replace(/https?:\/\/[^\s)'"]+/g, (u) => { try { return `<${new URL(u).host}${new URL(u).pathname.slice(0, 24)}>` } catch { return '<url>' } })
const fmt = (n) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US'))

async function step(name, fn) {
  const t0 = Date.now()
  const rec = { name, pass: false, evidence: [], shot: `shots/e2e-${name}.png` }
  const ev = (...a) => rec.evidence.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '))
  const errBefore = consoleErrors.length
  try {
    await fn(ev, rec)
    rec.pass = true
  } catch (e) {
    rec.evidence.push(`FAIL: ${redact(e.message).split('\n')[0]}`)
  }
  const newErr = consoleErrors.length - errBefore
  if (newErr) rec.evidence.push(`console errors during step: ${newErr}`)
  rec.secs = ((Date.now() - t0) / 1000).toFixed(1)
  results.push(rec)
  console.log(`${rec.pass ? 'PASS' : 'FAIL'} ${name} (${rec.secs}s)\n  ${rec.evidence.join('\n  ')}`)
}

const browser = await chromium.launch({
  headless: !HEADED,
  // GPU=1 uses the machine's real GPU (fast); default is software GL so it runs anywhere.
  args: process.env.GPU ? ['--ignore-gpu-blocklist', '--enable-webgl'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
})
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
page.on('crash', () => console.log('PAGE CRASHED (renderer died)'))
browser.on('disconnected', () => console.log('BROWSER DISCONNECTED (closed or killed from outside)'))
const tokenReqs = []
const tileStatus = {}
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(redact(m.text()).slice(0, 300)) })
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${redact(e.message).slice(0, 300)}`))
page.on('request', (r) => { if (/[?&]token=/i.test(r.url())) tokenReqs.push(new URL(r.url()).host) })
const missing = []
page.on('response', (r) => { if (r.status() === 404) missing.push(redact(r.url())) })
page.on('response', (r) => { const h = new URL(r.url()).host; if (/arcgis/.test(h)) tileStatus[`${h} ${r.status()}`] = (tileStatus[`${h} ${r.status()}`] ?? 0) + 1 })

const shot = (name) => page.screenshot({ path: `${SHOTS}/e2e-${name}.png` })
const cam = () => page.evaluate(() => window.__twin.camera())
const camDist = (a, b) => Math.hypot((a.lon - b.lon) * 91000, (a.lat - b.lat) * 111000, a.height - b.height)

async function settle(timeout = 8000) {
  let prev = await cam()
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    await sleep(500)
    const c = await cam()
    if (camDist(prev, c) < 0.5) return c
    prev = c
  }
  return prev
}

// Pixel variance of the page screenshot (canvas dominates it): std-dev of luma, plus distinct colours.
async function pixelStats(buf) {
  return page.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width; c.height = img.height
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    let n = 0, s = 0, s2 = 0
    const seen = new Set()
    for (let i = 0; i < d.length; i += 40) {
      const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
      s += y; s2 += y * y; n++
      seen.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4))
    }
    const mean = s / n
    return { std: Math.sqrt(s2 / n - mean * mean), mean, colours: seen.size }
  }, buf.toString('base64'))
}
async function canvasDiff(a, b) {
  return page.evaluate(async ([x, y]) => {
    const load = async (b64) => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data }
    const p = await load(x), q = await load(y)
    let diff = 0, n = 0
    for (let i = 0; i < p.length; i += 40) { n++; if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 30) diff++ }
    return diff / n
  }, [a.toString('base64'), b.toString('base64')])
}

// ECEF position straight above lon/lat at height h, to look straight down.
const ecef = (lon, lat, h) => {
  const a = 6378137, e2 = 0.00669437999014
  const [lo, la] = [lon * Math.PI / 180, lat * Math.PI / 180]
  const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2)
  return [(N + h) * Math.cos(la) * Math.cos(lo), (N + h) * Math.cos(la) * Math.sin(lo), (N * (1 - e2) + h) * Math.sin(la)]
}
const lookDown = (p, h) => page.evaluate(([x, y, z]) => {
  const v = window.__twin.viewer
  const C3 = v.camera.position.constructor
  v.camera.setView({ destination: new C3(x, y, z), orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 } })
  v.scene.requestRender()
}, ecef(p.lon, p.lat, h))

const projectsJson = await (await fetch(`${BASE}/layers/projects.json`)).json()
const buildingsJson = await (await fetch(`${BASE}/layers/buildings.json`)).json()
const adoptionJson = await (await fetch(`${BASE}/layers/adoption.json`)).json()
const byId = Object.fromEntries(projectsJson.projects.map((p) => [p.id, p]))

// 1
await step('load', async (ev) => {
  const t0 = Date.now()
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__twin?.ready === true, null, { timeout: 60000 })
  ev(`__twin.ready after ${((Date.now() - t0) / 1000).toFixed(1)}s`)
  const nProj = await page.evaluate(() => window.__twin.projects.length)
  ev('projects registered:', nProj, `(json ${projectsJson.projects.length})`)
  if (nProj !== projectsJson.projects.length) throw new Error(`registered ${nProj} != projects.json ${projectsJson.projects.length}`)
  await sleep(4000)
  await page.screenshot({ path: `${SHOTS}/e2e-load.png` })
  const canvasBuf = await page.locator('canvas').first().screenshot()
  const st = await pixelStats(canvasBuf)
  ev('pixel stats', { std: +st.std.toFixed(1), colours: st.colours })
  if (st.std < 15 || st.colours < 30) throw new Error('screenshot looks blank')
  const gl = await page.evaluate(() => { const c = document.querySelector('canvas'); return !!(c && (c.getContext('webgl2') || c.getContext('webgl'))) })
  ev('webgl context', gl)
})

// 2
await step('nokey', async (ev) => {
  const info = await page.evaluate(() => {
    const layers = window.__twin.viewer.imageryLayers
    const prov = layers.length ? layers.get(0).imageryProvider : null
    return { n: layers.length, kind: prov?.constructor?.name, url: String(prov?.url ?? '') }
  })
  ev('imagery layers', info.n, info.kind, 'url host', new URL(info.url.replace(/[{}]/g, 'x')).host)
  if (!info.n) throw new Error('no imagery layer')
  if (/token/i.test(info.url)) throw new Error('imagery url has a token param')
  ev('requests with token= param:', tokenReqs.length)
  if (tokenReqs.length) throw new Error(`token param sent to ${[...new Set(tokenReqs)].join(',')}`)
  ev('arcgis responses', tileStatus)
  const panel = await page.locator('.cesium-widget-errorPanel').count()
  const bootErr = await page.locator('.boot-error').count()
  ev('cesium error panels', panel, 'boot-error', bootErr)
  if (panel || bootErr) throw new Error('error panel shown')
  const ok = Object.entries(tileStatus).filter(([k]) => / 200$/.test(k)).reduce((a, [, v]) => a + v, 0)
  ev('imagery tiles loaded (200):', ok)
  if (!ok) throw new Error('no imagery tile returned 200 (network blocked?)')
  await shot('nokey')
})

// 3
const pickTypes = [['asset', 'wind'], ['asset', 'shelter'], ['asset', 'rooftop_solar'], ['measure', 'native_fire_belt'], ['measure', 'quebrada_drainage'], ['land_use', 'native_forest']]
const registered = new Set(await page.evaluate(() => window.__twin.projects))
for (const [kind, type] of pickTypes) {
  const cands = projectsJson.projects.filter((p) => p.kind === kind && p.type === type)
  const p = cands.find((c) => c.numbers.some((n) => n.value === null) && c.numbers.some((n) => n.value !== null)) ?? cands[0]
  await step(`click-${type}`, async (ev) => {
    if (!p) throw new Error('no such project in projects.json')
    ev('project', p.id, 'tile', p.tile)
    if (kind !== 'land_use' && !registered.has(p.id)) throw new Error('not in __twin.projects')
    const tryClick = async (label, wait = 700) => {
      await sleep(wait)
      const pos = await page.evaluate((id) => window.__twin.screenPos(id), p.id)
      if (!pos) return `${label}: screenPos null`
      const hit = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e?.tagName === 'CANVAS' }, [pos.x, pos.y])
      if (!hit) return `${label}: point (${pos.x | 0},${pos.y | 0}) covered by UI`
      await page.mouse.move(pos.x, pos.y)
      await page.mouse.click(pos.x, pos.y)
      await sleep(900)
      const picked = await page.evaluate(() => window.__twin.picked())
      if (picked?.id !== p.id) return `${label}: click at (${pos.x | 0},${pos.y | 0}) picked ${picked?.id ?? 'nothing'}`
      ev(`clicked real pixel (${pos.x | 0},${pos.y | 0}) via ${label}`)
      return null
    }
    let miss = await tryClick('current camera')
    for (const h of [1500, 500, 200]) {
      if (!miss) break
      ev(miss)
      await lookDown(p, h)
      miss = await tryClick(`top-down ${h} m`, 3500) // software GL ~2 fps: clamped billboards need seconds to re-clamp after a jump
    }
    if (miss) throw new Error(miss)
    const card = page.locator('[data-testid=project-card]')
    await card.waitFor({ state: 'visible', timeout: 5000 })
    const got = await card.evaluate((el) => ({
      head: el.querySelector('.pick-head b')?.textContent,
      rows: [...el.querySelectorAll('[data-testid=num-row]')].map((r) => ({ name: r.querySelector('span')?.textContent, val: r.querySelector('b')?.firstChild?.textContent?.trim(), src: r.dataset.source })),
      receipts: [...el.querySelectorAll('[data-testid=receipt-row]')].map((r) => ({ name: r.querySelector('span')?.textContent, src: r.dataset.source })),
    }))
    const wantRows = p.numbers.filter((n) => n.value !== null).map((n) => ({ name: n.name, val: fmt(n.value), src: n.source }))
    const wantRec = p.numbers.filter((n) => n.value === null).map((n) => ({ name: n.name, src: n.source }))
    if (got.head !== p.label) throw new Error(`card title ${got.head} != ${p.label}`)
    if (JSON.stringify(got.rows) !== JSON.stringify(wantRows)) throw new Error(`num rows differ: got ${JSON.stringify(got.rows)} want ${JSON.stringify(wantRows)}`)
    if (JSON.stringify(got.receipts) !== JSON.stringify(wantRec)) throw new Error(`receipt rows differ: got ${JSON.stringify(got.receipts)} want ${JSON.stringify(wantRec)}`)
    ev(`card "${got.head}": ${got.rows.length} num-rows + ${got.receipts.length} receipt-rows match projects.json`)
    ev('sample', got.rows[0] ?? got.receipts[0])
    await shot(`click-${type}`)
  })
}

// 4
const cls = (h) => page.locator(`[data-testid=hz-${h}]`).getAttribute('class')
const side = () => page.locator('.side h2').textContent()
await page.locator('.pick-head .x').first().click().catch(() => {})
await page.evaluate(() => window.__twin.viewer.camera.flyTo({ destination: window.__twin.viewer.camera.position, duration: 0 }))
let baseline
for (const h of ['flood_coast', 'flood_river', 'landslide', 'wildfire', 'liquefaction', 'hot_days']) {
  await step(`hazard-${h}`, async (ev) => {
    const chip = page.locator(`[data-testid=hz-${h}]`)
    if (!(await chip.count())) throw new Error('chip missing')
    const offShot = await page.screenshot()
    const h2Off = await side()
    await chip.click()
    await sleep(h.startsWith('flood') ? 4500 : 2500)
    await settle(5000)
    const on = (await cls(h)).includes('on')
    const h2On = await side()
    const onShot = await page.screenshot({ path: `${SHOTS}/e2e-hazard-${h}.png` })
    const diff = await canvasDiff(offShot, onShot)
    ev('chip on:', on, '| sidebar:', h2Off, '=>', h2On, '| pixel change', `${(diff * 100).toFixed(1)}%`)
    if (!on) throw new Error('chip did not turn on')
    if (h2On === h2Off) throw new Error('sidebar did not change')
    if (diff < 0.003) throw new Error('map did not change')
    await chip.click()
    await sleep(1200)
    const off = !(await cls(h)).includes('on')
    const h2Back = await side()
    ev('click again -> chip off:', off, '| sidebar:', h2Back)
    if (!off || h2Back !== h2Off) throw new Error('second click did not turn it off')
    await page.screenshot({ path: `${SHOTS}/e2e-hazard-${h}-off.png` })
  })
}

// 5
await step('fly', async (ev) => {
  await page.evaluate(() => window.__twin.viewer.camera.flyTo({ destination: window.__twin.viewer.camera.position, duration: 0 }))
  await page.locator('[data-testid=fly]').click()
  await sleep(500)
  const on = (await page.locator('[data-testid=fly]').getAttribute('class')).includes('on')
  ev('fly button on:', on, '(headless software GL runs ~2 fps, so keys are held 4 s)')
  if (!on) throw new Error('fly mode did not engage')
  const c0 = await cam()
  await page.keyboard.down('KeyW'); await sleep(4000); await page.keyboard.up('KeyW'); await sleep(1500)
  const c1 = await cam()
  ev('W moved camera by', +camDist(c0, c1).toFixed(1), 'm')
  if (camDist(c0, c1) < 5) throw new Error('W did not move the camera')
  await shot('fly')
  await page.keyboard.down('KeyE'); await sleep(4000); await page.keyboard.up('KeyE'); await sleep(1500)
  const c2 = await cam()
  await page.keyboard.down('KeyQ'); await sleep(4000); await page.keyboard.up('KeyQ'); await sleep(1500)
  const c3 = await cam()
  ev('height', Math.round(c1.height), '-E->', Math.round(c2.height), '-Q->', Math.round(c3.height))
  if (!(c2.height > c1.height + 5)) throw new Error('E did not raise the camera')
  if (!(c3.height < c2.height - 5)) throw new Error('Q did not lower the camera')
  await page.locator('[data-testid=fly]').click()
  await sleep(300)
  const off = !(await page.locator('[data-testid=fly]').getAttribute('class')).includes('on')
  ev('fly off again:', off)
})

// 6
await step('tour', async (ev) => {
  await page.locator('[data-testid=tour]').click()
  await sleep(300)
  // Restart through the hook so the end is known exactly (the button and the hook run the same tour()).
  await page.evaluate(() => { window.__tourDone = false; window.__twin.tour().then(() => { window.__tourDone = true }) })
  const t0 = Date.now()
  const samples = []
  let n = 0
  while (Date.now() - t0 < 300000) {
    const t = (Date.now() - t0) / 1000
    for (const mark of [0, 5, 10]) if (t >= mark && !samples.find((s) => s.mark === mark)) samples.push({ mark, c: await cam() })
    if (t >= 5 + 30 * n) { await shot(`tour-${String(n).padStart(2, '0')}`); n++ }
    if (await page.evaluate(() => window.__tourDone)) break
    await sleep(1000)
  }
  const secs = (Date.now() - t0) / 1000
  const done = await page.evaluate(() => window.__tourDone)
  ev('camera samples', samples.map((s) => `${s.mark}s:(${s.c.lon.toFixed(3)},${s.c.lat.toFixed(3)},${Math.round(s.c.height)}m)`).join(' '))
  const moves = samples.slice(1).map((s, i) => camDist(samples[i].c, s.c))
  ev('moved between samples (m)', moves.map((m) => Math.round(m)))
  ev(done ? `tour finished after ${secs.toFixed(1)}s` : `tour not finished within ${secs.toFixed(1)}s`)
  if (samples.length < 3 || moves.every((m) => m < 50)) throw new Error('camera did not move over time')
  if (!done) throw new Error('tour did not complete within 300 s')
  if (secs < 150 || secs > 240) throw new Error(`tour lasted ${secs.toFixed(0)} s, want about 3 minutes`)
  await sleep(800)
  await page.screenshot({ path: `${SHOTS}/e2e-tour-end.png` })
})

// 7
await step('earth', async (ev) => {
  const errs0 = consoleErrors.length
  const c0 = await cam()
  await page.getByRole('button', { name: "Earth's turn" }).click()
  await page.locator('.earth-banner').waitFor({ state: 'visible', timeout: 3000 })
  ev('banner visible')
  let c1 = c0
  for (let i = 0; i < 40 && camDist(c0, c1) < 50; i++) { await sleep(500); c1 = await cam() }
  await sleep(1500)
  await shot('earth')
  ev('camera moved', Math.round(camDist(c0, c1)), 'm during sequence')
  await page.locator('.earth-banner').waitFor({ state: 'hidden', timeout: 90000 }) // 4 hazards x (fly + EARTH_FX_MS + EARTH_HOLD_MS) + finale, slow under headless GL
  ev('banner gone after sequence')
  await sleep(1500)
  if (camDist(c0, c1) < 50) throw new Error('camera never moved')
  ev('new console errors in step:', consoleErrors.length - errs0)
})

// 8
await step('sidebar', async (ev) => {
  await page.locator('.pick-head .x').first().click().catch(() => {})
  for (const h of ['flood_coast', 'flood_river', 'landslide', 'wildfire', 'liquefaction', 'hot_days']) {
    if ((await cls(h)).includes('on')) await page.locator(`[data-testid=hz-${h}]`).click()
  }
  await sleep(800)
  const rows = await page.locator('.side [data-testid=num-row]').evaluateAll((els) => els.map((e) => ({ src: e.dataset.source, label: e.querySelector('.num-label')?.childNodes[0]?.textContent, big: e.querySelector('.big')?.textContent })))
  ev('num-rows', rows.length, '| big numbers', rows.filter((r) => r.big).length)
  const noSrc = rows.filter((r) => !r.src)
  if (noSrc.length) throw new Error(`${noSrc.length} num-rows lack data-source`)
  const bigs = Object.fromEntries(rows.filter((r) => r.big).map((r) => [r.label.trim(), r.big]))
  ev('big values', bigs)
  if (!rows.filter((r) => r.big).length) throw new Error('no big numbers')
  const A = adoptionJson
  const expected = {
    'People moved': [fmt(A.people_moved), 'computed:scoring/adopt.py'],
    'Clean power': [fmt(A.power?.clean_mw?.value), A.sources?.power ?? 'computed'],
    'Biomass carbon': [fmt(A.biomass_t?.after), 'computed'],
    'Green land': [fmt(A.green_ha?.after), 'computed'],
    'Rewilding gain': [fmt(A.green_ha?.gained_by_rewilding), 'assumption'],
  }
  for (const r of rows.filter((x) => x.big)) {
    const exp = expected[r.label.trim()]
    if (!exp) throw new Error(`unexpected big number row: ${r.label}`)
    if (r.big !== exp[0]) throw new Error(`${r.label} ${r.big} != adoption.json ${exp[0]}`)
    if (!r.src.includes(exp[1])) throw new Error(`${r.label} source '${r.src}' lacks '${exp[1]}'`)
  }
  ev('big numbers checked against adoption.json:', rows.filter((x) => x.big).length)
  const row = await page.locator('.why tr.adopted').first().textContent()
  ev('adopted row:', row.replace(/\s+/g, ' ').trim().slice(0, 80), '| adoption.json adopted =', adoptionJson.adopted)
  if (!/planner/.test(row) || adoptionJson.adopted !== 'planner') throw new Error('planner not shown as adopted')
  const adoptedCount = await page.locator('.why tr.adopted').count()
  if (adoptedCount !== 1) throw new Error(`${adoptedCount} adopted rows`)
  await page.locator('[data-testid=hz-liquefaction]').click()
  await sleep(800)
  const liqSrc = await page.locator('.side [data-testid=num-row]').evaluateAll((els) => els.find((e) => /Buildings/.test(e.textContent))?.dataset.source)
  ev('liquefaction buildings source:', liqSrc)
  if (!liqSrc?.includes(adoptionJson.sources?.liquefaction_after ?? 'build_layers.py')) throw new Error(`liquefaction buildings-after source '${liqSrc}' is not sources.liquefaction_after`)
  await page.locator('[data-testid=hz-liquefaction]').click()
  await sleep(800)
  ev('assumption-tagged rows', await page.locator('.side .src.amber').count())
  await shot('sidebar')
})

// 9
await step('story', async (ev) => {
  await page.locator('[data-testid=story-btn]').click()
  const story = page.locator('[data-testid=story]')
  await story.waitFor({ state: 'visible', timeout: 5000 })
  const seen = []
  const t0 = Date.now()
  while (Date.now() - t0 < 60000 && seen.length < 3) {
    const id = await story.getAttribute('data-step').catch(() => null)
    if (id && !seen.includes(id)) {
      seen.push(id)
      if (id === 'buildings') {
        await sleep(3000)
        const shown = await page.locator('[data-testid=story-count]').innerText()
        ev('buildings counter reads', shown.split('\n')[0], 'of', buildingsJson.rings.length.toLocaleString('en-US'))
        if (!shown.startsWith(buildingsJson.rings.length.toLocaleString('en-US'))) throw new Error('counter does not match buildings.json')
      }
      await shot(`story-${id}`)
    }
    await sleep(500)
  }
  ev('steps seen:', seen.join(' → '))
  if (seen.slice(0, 3).join() !== 'ground,buildings,heights') throw new Error('story did not run ground → buildings → heights')
  const panelHidden = await page.locator('.app').getAttribute('class')
  if (!panelHidden.includes('storying')) throw new Error('side panel not hidden during the story')
  await page.keyboard.press('Escape')
  await story.waitFor({ state: 'detached', timeout: 3000 })
  ev('Esc ended the story; app class:', (await page.locator('.app').getAttribute('class')).trim())
  await sleep(3000)
  ev('resolution scale after flights settle:', await page.evaluate(() => window.__twin.resolution?.()))
})

// 10
await step('drone3d', async (ev) => {
  const btn = page.locator('[data-testid=drone3d]')
  if (!(await btn.count())) throw new Error('no Drone 3D button (twin/public/splats/index.json missing or empty?)')
  const cards = page.locator('[data-testid=splat-strip] .splat-card')
  // the story's end already opens the strip; only click when it is closed
  if (!(await cards.first().isVisible().catch(() => false))) await btn.click()
  await cards.first().waitFor({ state: 'visible', timeout: 3000 })
  const n = await cards.count()
  await page.waitForFunction(() => [...document.querySelectorAll('.splat-card img')].every((i) => i.complete), null, { timeout: 15000 }).catch(() => {})
  const thumbs = await page.locator('.splat-card img').evaluateAll((els) => els.filter((i) => i.complete && i.naturalWidth > 0).length)
  ev('places in strip:', n, 'thumbnails loaded:', thumbs)
  if (thumbs < n) throw new Error(`${n - thumbs} thumbnails failed to load (run splat/sync_twin.sh)`)
  await shot('drone3d-strip')
  const c0 = await cam()
  await cards.first().click()
  const frame = page.locator('[data-testid=splat-view] iframe')
  await frame.waitFor({ state: 'attached', timeout: 30000 })
  ev('camera flew', Math.round(camDist(c0, await cam())), 'm before the splat opened')
  const src = await frame.getAttribute('src')
  const ok = await page.evaluate((u) => fetch(u).then((r) => r.ok && r.headers.get('content-type')?.includes('html')), src)
  ev('viewer page', src, ok ? 'served' : 'NOT served')
  if (!ok) throw new Error('splat viewer page not served')
  ev('bar says:', await page.locator('.splat-bar').innerText())
  await sleep(8000)
  await shot('drone3d-view')
  await page.keyboard.press('Escape')
  await page.locator('[data-testid=splat-view]').waitFor({ state: 'detached', timeout: 3000 })
  ev('Esc closed the view')
})

await shot('final')
const fails = results.filter((r) => !r.pass)
console.log('\nconsole errors:', consoleErrors.length)
for (const e of consoleErrors.slice(0, 30)) console.log('  ', e)
console.log('arcgis responses', tileStatus)
if (missing.length) console.log('404s:', [...new Set(missing)].slice(0, 10))
fs.writeFileSync(path.resolve(HERE, 'last-run.json'), JSON.stringify({ results, consoleErrors, tileStatus }, null, 1))
await browser.close()
const bad = fails.length || consoleErrors.length
console.log(`\n${bad ? 'FAIL' : 'PASS'}: ${results.length - fails.length}/${results.length} steps, ${consoleErrors.length} console errors`)
process.exit(bad ? 1 : 0)
