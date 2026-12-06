// Sim E2E: node twin/e2e/sim.e2e.mjs
// Starts a keyless vite dev server on 5191 (unless BASE_URL is given), opens the app with
// ?sim=e2e/fixtures/sim.fixture.json, and checks the simulation mode end to end.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const PW = process.env.PLAYWRIGHT_PATH ?? `${process.env.HOME}/.npm/_npx/d6c95a2c1e52845a/node_modules/playwright`
const { chromium } = require(PW)

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TWIN = path.resolve(HERE, '..')
const FIXTURE = 'e2e/fixtures/sim.fixture.json'
const SIM_JSON = path.join(TWIN, 'public/layers/sim.json')
const SIM_BAK = `${SIM_JSON}.e2e-bak`
const PORT = 5191
const BASE = process.env.BASE_URL ?? `http://localhost:${PORT}`
const HEADED = process.env.HEADED === '1'
const fmt = (n) => Number(n).toLocaleString('en-US')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
fs.mkdirSync(path.join(HERE, 'shots'), { recursive: true })

const sim = JSON.parse(fs.readFileSync(path.join(TWIN, FIXTURE), 'utf8'))
const MAX = sim.meta.max_steps
const lastPlanner = sim.worlds.planner[MAX - 1]

let server = null
const results = []
const consoleErrors = []

function startServer() {
  if (process.env.BASE_URL) return null
  const bin = path.join(TWIN, 'node_modules', '.bin', 'vite')
  if (!fs.existsSync(bin)) throw new Error(`vite not installed: ${bin}`)
  const p = spawn(bin, ['--port', String(PORT), '--strictPort'], {
    cwd: TWIN, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, VITE_ARCGIS_KEY: '' },
  })
  p.stderr.on('data', (d) => process.env.DEBUG && process.stderr.write(d))
  return p
}

async function ready() {
  for (let i = 0; i < 80; i += 1) {
    try { const r = await fetch(BASE); if (r.ok) return } catch { /* not up yet */ }
    await sleep(250)
  }
  throw new Error(`vite did not start on ${BASE}`)
}

async function check(name, fn) {
  const t0 = Date.now()
  const rec = { name, pass: false, evidence: [] }
  const ev = (...a) => rec.evidence.push(a.join(' '))
  try { await fn(ev); rec.pass = true } catch (e) { rec.evidence.push(`FAIL: ${e.message.split('\n')[0]}`) }
  rec.secs = ((Date.now() - t0) / 1000).toFixed(1)
  results.push(rec)
  console.log(`${rec.pass ? 'PASS' : 'FAIL'} ${name} (${rec.secs}s)\n  ${rec.evidence.join('\n  ')}`)
}

const browser = await chromium.launch({
  headless: !HEADED,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
})
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)) })
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message.slice(0, 300)}`))

const counter = () => page.locator('[data-testid=sim-step-counter]').innerText()
const counters = () => page.$$eval('.sim-counts', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))
const setHorizon = async (target) => {
  const slider = page.locator('[data-testid=sim-horizon]')
  await slider.focus()
  let cur = Number(await slider.inputValue())
  while (cur !== target) {
    await page.keyboard.press(cur < target ? 'ArrowRight' : 'ArrowLeft')
    cur += cur < target ? 1 : -1
  }
}
const runToEnd = async () => {
  await page.locator('[data-testid=sim-run]').click()
  await page.waitForFunction(
    (max) => document.querySelector('[data-testid=sim-step-counter]')?.textContent.includes(`step ${max}/${max}`),
    MAX, { timeout: 15000, polling: 100 },
  )
}

server = startServer()
try {
  await ready()

  await check('boots with the e2e fixture', async (ev) => {
    await page.goto(`${BASE}/?sim=${FIXTURE}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid=sim]', { timeout: 30000 })
    await page.locator('[data-testid=sim]').click()
    await page.waitForSelector('[data-testid=sim-worlds]')
    const fixtureBadge = await page.locator('.sim-fixture').count()
    if (!fixtureBadge) throw new Error('fixture badge missing')
    ev(`fixture badge shown · ${sim.meta.run_id} · ${MAX} steps`)
  })

  await check('five 2D worlds and the live feed render', async (ev) => {
    for (const w of ['engineer', 'gardener', 'neighbour', 'planner', 'hybrid']) {
      if (!(await page.locator(`[data-testid=sim-world-${w}]`).count())) throw new Error(`world ${w} missing`)
    }
    const canvases = await page.$$eval('.sim-map', (els) => els.filter((c) => c.width > 0 && c.height > 0).length)
    if (canvases !== 5) throw new Error(`expected 5 painted 2D maps, got ${canvases}`)
    // Advance one step: the feed streams decisions as the replay happens.
    await setHorizon(1)
    await page.locator('[data-testid=sim-run]').click()
    await page.waitForFunction(
      (max) => document.querySelector('[data-testid=sim-step-counter]')?.textContent.includes(`step 1/${max}`),
      MAX, { timeout: 8000, polling: 100 },
    )
    for (const w of ['engineer', 'gardener', 'neighbour', 'planner', 'hybrid']) {
      if (!(await page.locator(`[data-testid=sim-feed-${w}]`).count())) throw new Error(`feed ${w} missing`)
    }
    const decisions = await page.$$eval('.sim-decisions li', (els) => els.length)
    if (!decisions) throw new Error('no decisions in the feed')
    ev(`5 worlds · 5 feed blocks · ${canvases} painted maps · ${decisions} decisions at step 1`)
  })

  await check('slider snaps to steps and is labelled', async (ev) => {
    const ticks = await page.$$eval('.sim-ticks span', (els) => els.map((e) => e.textContent))
    if (ticks[0] !== String(sim.meta.start_year) || ticks.at(-1) !== String(sim.meta.start_year + MAX * sim.meta.step_years)) {
      throw new Error(`tick labels look wrong: ${ticks.join(',')}`)
    }
    await setHorizon(2)
    const text = await counter()
    if (!text.includes('step 2/5')) throw new Error(`counter after slider: ${text}`)
    ev(`ticks ${ticks.join(' ')} · counter "${text}"`)
  })

  await check('Run replays to the final step with recorded counters', async (ev) => {
    await setHorizon(MAX)
    await page.locator('[data-testid=sim-reset]').click()
    await runToEnd()
    const text = await counter()
    if (!text.includes(`Year ${sim.meta.start_year + MAX * sim.meta.step_years}`)) throw new Error(`year missing: ${text}`)
    const banner = await page.locator('[data-testid=sim-banner]').innerText()
    if (!banner.includes(`step ${MAX}`)) throw new Error(`banner: ${banner}`)
    if (!banner.includes('Leading sandbox') || !banner.includes('The judged Utopia is')) throw new Error(`banner text: ${banner}`)
    const shown = await page.locator('[data-testid=sim-counter-planner-landslide]').innerText()
    if (!shown.includes(fmt(lastPlanner.scoreboard.after.landslide))) {
      throw new Error(`planner slide shows ${shown}, fixture has ${fmt(lastPlanner.scoreboard.after.landslide)}`)
    }
    const receipts = await page.$$eval('[data-testid=sim-feed-hybrid] .sim-decisions li', (els) => els.map((e) => e.dataset.receipt).filter(Boolean))
    if (!receipts.length) throw new Error('hybrid decisions carry no receipt ids')
    ev(`"${text}" · banner "${banner}" · planner slide ${shown} · ${receipts.length} hybrid receipts`)
  })

  await check('the 3D plan layer follows the step', async (ev) => {
    const winner = (k) => sim.winner_by_step.find((w) => w.step === k)
    const vacatedAt = (k) => sim.worlds[winner(k).mayor][k - 1].vacated.length
    await page.waitForFunction(() => typeof window.__twin?.planCounts === 'function', null, { timeout: 20000 })
    await setHorizon(1)
    await page.waitForFunction(
      (n) => document.querySelector('[data-testid=sim-step-counter]')?.textContent.includes(`step 1/${n}`), MAX, { timeout: 8000 },
    )
    await page.waitForFunction((n) => window.__twin.planCounts().vacated === n, vacatedAt(1), { timeout: 15000 })
    const first = await page.evaluate(() => window.__twin.planCounts())
    await setHorizon(MAX)
    await page.waitForFunction((n) => window.__twin.planCounts().vacated === n, vacatedAt(MAX), { timeout: 15000 })
    const last = await page.evaluate(() => window.__twin.planCounts())
    if (!(last.vacated > first.vacated)) throw new Error(`vacated did not grow: ${first.vacated} → ${last.vacated}`)
    if (!(last.placed > 0)) throw new Error('no new homes in the 3D plan at the last step')
    ev(`step 1 vacated ${first.vacated} → step ${MAX} vacated ${last.vacated} · placed ${last.placed}`)
  })

  await check('run twice gives identical counters', async (ev) => {
    const first = await counters()
    await page.locator('[data-testid=sim-reset]').click()
    await runToEnd()
    const second = await counters()
    if (JSON.stringify(first) !== JSON.stringify(second)) throw new Error('counters differ between runs')
    ev(`${first.length} counters identical across two runs: ${first.slice(0, 3).join(' | ')} …`)
  })

  await check('offline imagery stands in when the online basemap cannot load', async (ev) => {
    // Block the public Esri tiles on purpose: the local Sentinel-2 tile must still render.
    await page.route('**://services.arcgisonline.com/**', (route) => route.abort())
    const before = consoleErrors.length
    try {
      const offlineTile = page.waitForRequest((r) => r.url().includes('/offline/sentinel2.jpg'), { timeout: 20000 })
      await page.goto(`${BASE}/?sim=${FIXTURE}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid=sim]', { timeout: 30000 })
      await page.locator('[data-testid=sim]').click()
      await page.waitForSelector('[data-testid=sim-worlds]')
      await offlineTile
      const meta = await page.evaluate(async () => (await fetch('offline/imagery.json')).json())
      ev(`esri tiles blocked · offline tile requested · ${meta.scene} ${meta.pixels.join('×')} over ${meta.rectangle.join(', ')}`)
    } finally {
      await page.unroute('**://services.arcgisonline.com/**')
      // The aborted Esri tiles log network errors by design; they are not app errors.
      for (let i = consoleErrors.length - 1; i >= before; i -= 1) {
        if (/Failed to load resource|net::ERR_FAILED/.test(consoleErrors[i])) consoleErrors.splice(i, 1)
      }
    }
  })

  await check('Council tab restores the five panels', async (ev) => {
    await page.locator('[data-testid=sim-tab-council]').click()
    await page.waitForSelector('[data-testid=sim-council]')
    const panels = await page.$$eval('.sim-council-panel summary', (els) => els.map((e) => e.textContent))
    if (panels.length !== 5) throw new Error(`expected 5 council panels, got ${panels.length}`)
    const tables = await page.$$eval('[data-testid=sim-council] table', (els) => els.length)
    if (tables < 2) throw new Error(`expected compare and ethics tables, got ${tables}`)
    const charts = await page.$$eval('[data-testid=sim-council] svg', (els) => els.length)
    if (charts < 2) throw new Error(`expected frontier and learning charts, got ${charts}`)
    ev(`panels: ${panels.join(' · ')} · ${tables} tables · ${charts} charts`)
  })

  await page.screenshot({ path: path.join(HERE, 'shots', 'sim-e2e.png'), fullPage: false })

  await check('without sim.json it says so and never uses the fixture', async (ev) => {
    if (fs.existsSync(SIM_BAK)) fs.rmSync(SIM_BAK)
    if (fs.existsSync(SIM_JSON)) fs.renameSync(SIM_JSON, SIM_BAK)
    try {
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid=sim]', { timeout: 30000 })
      await page.locator('[data-testid=sim]').click()
      await page.waitForSelector('[data-testid=sim-missing]', { timeout: 15000 })
      const text = (await page.locator('[data-testid=sim-missing]').innerText()).replace(/\s+/g, ' ')
      if (!text.includes('Simulation not built yet (run build_layers.py)')) throw new Error(`notice: ${text}`)
      if (await page.locator('[data-testid=sim-worlds]').count()) throw new Error('fixture worlds appeared without ?sim=')
      ev(text.slice(0, 140))
    } finally {
      if (fs.existsSync(SIM_BAK)) fs.renameSync(SIM_BAK, SIM_JSON)
    }
  })

  await check('no console errors', async () => {
    if (consoleErrors.length) throw new Error(`${consoleErrors.length} console errors:\n${consoleErrors.join('\n')}`)
  })
} finally {
  await browser.close()
  if (server) server.kill()
}

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} sim e2e checks passed`)
process.exit(failed.length ? 1 : 0)
