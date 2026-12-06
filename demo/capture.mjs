// Records the raw footage for the 1-minute film. Normally run through demo/make_film.sh.
// Writes $OUT_DIR/raw/main.webm (keyless app), raw/splat.webm (keyed app) and marks.json (seconds into each video).
// Env: TWIN_URL (keyless, default :5190), TWIN_KEYED_URL (keyed, default :5195), OUT_DIR, PLAYWRIGHT_PATH, GPU=0 for software GL.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_PATH || `${process.env.HOME}/.npm/_npx/d6c95a2c1e52845a/node_modules/playwright`;
const { chromium } = require(PW);
const MAIN = process.env.TWIN_URL || 'http://localhost:5190';
const KEYED = process.env.TWIN_KEYED_URL || 'http://localhost:5195';
const OUT = path.resolve(process.env.OUT_DIR || 'demo/out');
const RAW = path.join(OUT, 'raw');
fs.rmSync(RAW, { recursive: true, force: true });
fs.mkdirSync(RAW, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({
  args: process.env.GPU === '0'
    ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
    : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const marks = { main: {}, splat: {}, warnings: [] };
const warn = (m) => { console.warn('WARN', m); marks.warnings.push(m); };

async function session(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: path.join(RAW, name), size: { width: 1920, height: 1080 } } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  const mark = (k) => { marks[name][k] = +((Date.now() - t0) / 1000).toFixed(2); };
  try { await fn(page, mark); } finally {
    const v = page.video();
    await ctx.close();
    fs.copyFileSync(await v.path(), path.join(RAW, `${name}.webm`));
    fs.rmSync(path.join(RAW, name), { recursive: true, force: true });
  }
}

// Open the app and wait until the veil lifts and the camera has settled.
async function open(page, url) {
  await page.goto(url);
  await page.waitForFunction(() => window.__twin?.ready === true, null, { timeout: 90000 });
  await page.locator('[data-testid=veil]').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  await sleep(1500);
}

await session('main', async (page, mark) => {
  // 1. Tour highlights
  await open(page, MAIN);
  await page.locator('[data-testid=tour]').click();
  mark('tour_start');
  await sleep(13000);
  mark('tour_end');

  // 2. Earth's turn on a fresh page, so the tour cannot interfere
  await open(page, MAIN);
  await page.getByRole('button', { name: "Earth's turn" }).click();
  mark('earth_start');
  const stage = page.locator('[data-testid=earth-stage]');
  let last = '';
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    const banner = await page.locator('.earth-banner').count();
    if (!banner && Date.now() - t0 > 4000) break;
    const txt = (await stage.first().textContent({ timeout: 500 }).catch(() => '')) || '';
    if (txt && txt !== last) {
      last = txt;
      const key = /coast/i.test(txt) ? 'coast' : /river/i.test(txt) ? 'river' : /slide/i.test(txt) ? 'landslide' : /fire/i.test(txt) ? 'wildfire' : /heat|earthquake/i.test(txt) ? 'finale' : txt;
      mark(`stage_${key}`);
    }
    await sleep(150);
  }
  mark('earth_end');
  if (!marks.main.stage_wildfire) warn('no wildfire stage seen in Earth\'s turn');
  await sleep(1000);

  // 3. One hazard chip with its "How we fight it" panel
  await page.locator('[data-testid=hz-landslide]').click();
  await page.locator('[data-testid=solutions]').waitFor({ state: 'visible', timeout: 10000 });
  await sleep(1500);
  mark('chip_start');
  await sleep(7500);
  mark('chip_end');
  await page.locator('[data-testid=hz-landslide]').click(); // chip off

  // 4. Council: four mayor sandboxes, hover each
  await page.locator('[data-testid=council-btn]').click();
  await page.locator('[data-testid=cn-tile]').first().waitFor({ state: 'visible', timeout: 15000 });
  await sleep(1500);
  mark('council_start');
  const tiles = page.locator('[data-testid=cn-tile]');
  const n = await tiles.count();
  if (n !== 4) warn(`expected 4 mayor tiles, saw ${n}`);
  for (const i of [0, 2, 1]) { if (i < n) { await tiles.nth(i).hover(); await sleep(2400); } }
  mark('council_end');
  await page.getByRole('button', { name: 'Close council panel' }).click(); // close
  await page.locator('[data-testid=cn-tile]').first().waitFor({ state: 'hidden', timeout: 10000 }).catch(() => warn('council did not close'));
  await sleep(1500);

  // 5. Final number: Utopia city, no hazard chip on
  await page.locator('.hero-num').waitFor({ state: 'visible', timeout: 10000 }).catch(() => warn('hero number not visible'));
  mark('hero_start');
  await sleep(6500);
  mark('hero_end');
});

await session('splat', async (page, mark) => {
  await open(page, KEYED);
  await page.locator('[data-testid=drone3d]').click();
  const card = page.locator('[data-testid=splat-shot12]');
  await card.waitFor({ state: 'visible', timeout: 10000 });
  await sleep(800);
  mark('splat_click');
  await card.click();
  await page.locator('[data-testid=splat-view]').waitFor({ state: 'attached', timeout: 30000 }).catch(() => warn('splat view did not open'));
  await sleep(16000); // fly in and let the splat load
  mark('splat_loaded');
  await sleep(5000);
  mark('splat_end');
});

await browser.close();
fs.writeFileSync(path.join(OUT, 'marks.json'), JSON.stringify(marks, null, 1));
console.log(JSON.stringify(marks));
