// Screenshots of the 3D fix models, one per hazard, from the standalone preview (twin/fixes-preview.html).
// Start the twin keyless on a free port:  VITE_ARCGIS_KEY= VITE_CESIUM_ION_TOKEN= npx vite --port 5241 --strictPort
// then: HEADED=1 GPU=1 node twin/e2e/fixes3d.shots.mjs   (PLAYWRIGHT_PATH=<playwright package dir>, SHOTS=<dir>, EXTRA=<final.json>)
// Fails (exit 1) on any console error or page error, or if a hazard draws no site.
import { createRequire } from 'node:module'
import fs from 'node:fs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? `${process.env.HOME}/.npm/_npx/d6c95a2c1e52845a/node_modules/playwright`)
const BASE = process.env.TWIN_URL ?? 'http://localhost:5241'
const SHOTS = process.env.SHOTS ?? '/private/tmp/claude-501/s/198424010806/scratchpad/fixes3d-shots'
const HAZARDS = ['flood_coast', 'flood_river', 'landslide', 'wildfire', 'liquefaction', 'hot_days']
const extra = process.env.EXTRA ? JSON.parse(fs.readFileSync(process.env.EXTRA, 'utf8')) : null
const extraFor = (h) => (Array.isArray(extra) ? extra.filter((f) => f.hazard === h) : extra?.[h] ?? []).slice(0, 2)
fs.mkdirSync(SHOTS, { recursive: true })

const browser = await chromium.launch({
  headless: process.env.HEADED !== '1', // HEADED=1 GPU=1 is the fast way on a laptop; the default is headless software GL
  args: process.env.GPU ? ['--ignore-gpu-blocklist', '--enable-webgl'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
})
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
const host = (s) => String(s).replace(/https?:\/\/[^\s)'"]+/g, (u) => { try { return `<${new URL(u).host}>` } catch { return '<url>' } })
page.on('console', (m) => { if (m.type() === 'error') errors.push(host(m.text()).slice(0, 300)) })
page.on('pageerror', (e) => errors.push(`pageerror: ${host(e.message).slice(0, 300)}`))

await page.goto(`${BASE}/fixes-preview.html`)
await page.waitForFunction(() => window.__fixes?.ready, null, { timeout: 180000 })
const settle = async () => {
  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => window.__fixes.viewer.scene.requestRender())
    await page.waitForTimeout(400)
    if (await page.evaluate(() => window.__fixes.tilesLoaded())) break
  }
  await page.evaluate(() => window.__fixes.viewer.scene.requestRender())
  await page.waitForTimeout(600)
}
let failed = 0
for (const h of HAZARDS) {
  const sites = await page.evaluate(([hz, ex]) => window.__fixes.show(hz, ex), [h, extraFor(h)])
  const empty = sites.filter((s) => !s.points.length).map((s) => s.name)
  if (!sites.length || empty.length) failed++
  await page.evaluate(() => window.__fixes.focus(undefined, { duration: 0 }))
  await settle()
  await page.screenshot({ path: `${SHOTS}/${h}.png` })
  // a close-up of the first fix, to check the model itself
  await page.evaluate((n) => window.__fixes.focus(n, { duration: 0 }), sites[0]?.name)
  await settle()
  await page.screenshot({ path: `${SHOTS}/${h}-close.png` })
  console.log(`${h}: ${sites.map((s) => `${s.name} [${s.kind}${s.idea ? ', idea' : ''}] x${s.points.length}`).join(' | ')}`)
}
await browser.close()
console.log(errors.length ? `console errors:\n  ${errors.join('\n  ')}` : 'no console errors')
process.exit(errors.length || failed ? 1 : 0)
