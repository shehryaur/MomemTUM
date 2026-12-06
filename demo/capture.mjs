// One-minute capture of the twin. Start it keyless or keyed: cd twin && npm run dev (default :5173).
// Run from the repo root: node demo/capture.mjs   (env: TWIN_URL, OUT_DIR, PLAYWRIGHT_PATH)
// Needs: playwright with chromium; ffmpeg; zip. Output: $OUT_DIR/film.mp4 + film.zip (default demo/out).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_PATH ?? `${process.env.HOME}/.npm/_npx/d6c95a2c1e52845a/node_modules/playwright`;
const { chromium } = require(PW);

const URL = process.env.TWIN_URL || 'http://localhost:5173';
const OUT = path.resolve(process.env.OUT_DIR || 'demo/out');
fs.mkdirSync(path.join(OUT, 'raw'), { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
const ctx = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: path.join(OUT, 'raw'), size: { width: 1920, height: 1080 } },
});
const page = await ctx.newPage();
await page.goto(URL);
await page.waitForTimeout(8000); // warm tile cache

// Shot list: 20 s overview; four hazard chips at 6 s each; Earth's turn 15 s (ends with all worst cases on).
const click = async (locator) => {
  if (await locator.count()) await locator.first().click();
  else console.warn('control not found, skipped');
};
await page.waitForTimeout(20000);
for (const hz of ['flood_coast', 'flood_river', 'landslide', 'wildfire']) {
  await click(page.locator(`[data-testid=hz-${hz}]`));
  await page.waitForTimeout(6000);
}
await click(page.getByRole('button', { name: /earth/i }));
await page.waitForTimeout(15000);

const video = page.video();
await ctx.close(); await browser.close();
const raw = await video.path();
execSync(`ffmpeg -y -ss 8 -i "${raw}" -t 60 -c:v libx264 -pix_fmt yuv420p "${path.join(OUT, 'film.mp4')}"`);
execSync('zip -q film.zip film.mp4', { cwd: OUT });
console.log(`wrote ${OUT}/film.mp4 and film.zip`);
