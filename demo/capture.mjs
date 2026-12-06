// One-minute capture of the twin. Start it keyless or keyed: cd twin && npm run dev (default :5173).
// Run from the repo root: node demo/capture.mjs   (env: TWIN_URL, OUT_DIR, PLAYWRIGHT_PATH)
// Needs: playwright with chromium (PLAYWRIGHT_PATH or `npm i playwright`); ffmpeg + ffprobe; zip.
// Output: $OUT_DIR/film.mp4 + film.zip (default demo/out). Exits non-zero if a control is missing or the film is off length.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const TARGET_S = 60;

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
const missing = [];
const shots = [];
const click = async (name, locator) => {
  if (await locator.count()) { await locator.first().click(); shots.push(name); }
  else missing.push(name);
};
const shotStart = Date.now();
await page.waitForTimeout(20000);
for (const hz of ['flood_coast', 'flood_river', 'landslide', 'wildfire']) {
  await click(hz, page.locator(`[data-testid=hz-${hz}]`));
  await page.waitForTimeout(6000);
}
await click('earths_turn', page.getByRole('button', { name: /earth/i }));
await page.waitForTimeout(15000);
const shotEnd = Date.now();

const video = page.video();
const closeStart = Date.now();
await ctx.close(); await browser.close();
const closedAt = closeStart;
const raw = await video.path();
const probe = (f) => parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${f}"`).toString());

// The recording clock starts at context creation and page load time varies, so anchor the cut to
// the END of the recording: the shot list is the last (shotEnd - shotStart) seconds before close.
const rawDur = probe(raw);
const len = (shotEnd - shotStart) / 1000;
const tail = (closedAt - shotEnd) / 1000;
const ss = Math.max(0, rawDur - tail - len);
const film = path.join(OUT, 'film.mp4');
execSync(`ffmpeg -y -ss ${ss.toFixed(2)} -t ${len.toFixed(2)} -i "${raw}" -vf "setpts=PTS*${TARGET_S}/${len.toFixed(3)},fps=30" -an -c:v libx264 -pix_fmt yuv420p "${film}"`, { stdio: 'ignore' });
execSync('zip -q film.zip film.mp4', { cwd: OUT });

const dur = probe(film);
console.log(`shots run: ${shots.join(', ')}; film ${dur.toFixed(1)} s (cut ${len.toFixed(1)} s of video from ${ss.toFixed(1)} s)`);
const problems = [];
if (missing.length) problems.push(`controls not found: ${missing.join(', ')}`);
if (shots.at(-1) !== 'earths_turn') problems.push("last shot (Earth's turn) did not run");
if (Math.abs(dur - TARGET_S) > 3) problems.push(`film is ${dur.toFixed(1)} s, expected about ${TARGET_S} s`);
const stretch = len / TARGET_S;
console.log(`shot list took ${len.toFixed(1)} s of real time; film plays at ${stretch.toFixed(2)}x`);
if (stretch > 2 || stretch < 0.5) problems.push(`shot list took ${len.toFixed(1)} s, too far from ${TARGET_S} s for a clean speed change`);
if (problems.length) { console.error(`FAIL: ${problems.join('; ')}`); process.exit(1); }
console.log(`wrote ${OUT}/film.mp4 and film.zip`);
