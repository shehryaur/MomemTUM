// One-minute capture of the twin. Run: node demo/capture.mjs (twin dev server on :5173).
// Needs: npx playwright install chromium; ffmpeg. Output: demo/film.mp4 + demo/film.zip.
// Only record once twin/data holds real (non-synthetic) data.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const URL = process.env.TWIN_URL || 'http://localhost:5173';
const data = fs.readFileSync('twin/data/today.json', 'utf8');
if (data.includes('SYNTHETIC')) throw new Error('twin/data is synthetic; refusing to record');

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
const ctx = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: 'demo/raw', size: { width: 1920, height: 1080 } },
});
const page = await ctx.newPage();
await page.goto(URL);
await page.waitForTimeout(8000); // warm tile cache

// Shot list: 0-15 s overview orbit; 15-35 s step phases 1-5; 35-45 s frontier;
// 45-60 s Earth's turn. Selectors are best-effort; adjust to the twin's final UI.
const click = async (name) => {
  const el = page.getByRole('button', { name });
  if (await el.count()) await el.first().click();
};
await page.waitForTimeout(15000);
for (let p = 1; p <= 5; p++) { await click(new RegExp(`phase ${p}`, 'i')); await page.waitForTimeout(4000); }
await click(/frontier/i); await page.waitForTimeout(10000);
await click(/earth/i); await page.waitForTimeout(15000);

const video = page.video();
await ctx.close(); await browser.close();
const raw = await video.path();
execSync(`ffmpeg -y -ss 8 -i "${raw}" -t 60 -c:v libx264 -pix_fmt yuv420p demo/film.mp4`);
execSync('cd demo && zip -q film.zip film.mp4');
console.log('wrote demo/film.mp4 and demo/film.zip');
