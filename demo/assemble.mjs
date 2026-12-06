// Cuts the raw footage into clips with ffmpeg and joins them into $OUT_DIR/film.mp4 (about 60 s).
// Reads $OUT_DIR/marks.json and raw/*.webm from capture.mjs. Adds demo/out/blender_fire.mp4 after Earth's wildfire if it exists.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(process.env.OUT_DIR || 'demo/out');
const BLENDER = path.resolve(process.env.BLENDER_CLIP || 'demo/out/blender_fire.mp4');
const m = JSON.parse(fs.readFileSync(path.join(OUT, 'marks.json'), 'utf8'));
const W = 1920, H = 1080, FPS = 30, XF = 0.6, BLEND_S = 4.5;
const T = path.join(OUT, 'clips');
fs.rmSync(T, { recursive: true, force: true });
fs.mkdirSync(T, { recursive: true });

const ff = (args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
const dur = (f) => parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
const vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,fps=${FPS},format=yuv420p,setsar=1`;
const enc = ['-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18'];

// clip(name, source, start, length, speed): speed 2 plays twice as fast. start/length are seconds of source.
const clips = [];
function clip(name, src, start, len, speed = 1) {
  if (start == null || Number.isNaN(start)) { console.warn(`skip ${name}: no mark`); return; }
  const out = path.join(T, `${name}.mp4`);
  ff(['-ss', start.toFixed(2), '-t', len.toFixed(2), '-i', src, '-vf', `setpts=PTS/${speed},${vf}`, ...enc, out]);
  clips.push({ name, out });
}

const main = path.join(OUT, 'raw/main.webm');
const splat = path.join(OUT, 'raw/splat.webm');
const mm = m.main, ms = m.splat;

clip('tour', main, mm.tour_start + 1, Math.min(11, mm.tour_end - mm.tour_start - 1));                       // tour highlights
const E = (k) => mm[`stage_${k}`];
clip('earth_coast', main, E('coast') + 1.0, 4.8);
clip('earth_river', main, E('river') + 1.0, 4.8);
clip('earth_slide', main, E('landslide') + 1.0, 4.8);
clip('earth_fire', main, E('wildfire') + 1.0, 4.8);
if (fs.existsSync(BLENDER)) {
  const o = path.join(T, 'blender.mp4');
  const d = dur(BLENDER);
  ff(['-t', Math.min(BLEND_S, d).toFixed(2), '-i', BLENDER, '-vf', vf, ...enc, o]);
  clips.push({ name: 'blender', out: o });
} else console.log('no blender_fire.mp4, skipping the Blender clip');
if (E('finale') != null) clip('earth_finale', main, E('finale') + 1.0, 2.5);
clip('chip', main, mm.chip_start, Math.min(6.5, mm.chip_end - mm.chip_start)); // "How we fight it"
clip('council', main, mm.council_start, Math.min(8, mm.council_end - mm.council_start));
clip('splat', splat, ms.splat_click + 6, Math.min(9, ms.splat_end - ms.splat_click - 6)); // after the fly-in, once the splat has loaded
clip('hero', main, mm.hero_start + 0.3, Math.min(5.5, mm.hero_end - mm.hero_start - 0.3));

// Cross-fade every join (Blender gets the longest fade); then trim to 62 s at most.
const lens = clips.map((c) => dur(c.out));
const inputs = clips.flatMap((c) => ['-i', c.out]);
let chain = '', prev = '[0:v]', t = lens[0];
for (let i = 1; i < clips.length; i++) {
  const fade = clips[i].name === 'blender' || clips[i - 1].name === 'blender' ? 0.9 : XF;
  const off = (t - fade).toFixed(3);
  chain += `${prev}[${i}:v]xfade=transition=fade:duration=${fade}:offset=${off}[v${i}];`;
  prev = `[v${i}]`;
  t = t + lens[i] - fade;
}
chain += `${prev}fade=t=in:st=0:d=0.5,fade=t=out:st=${(t - 0.8).toFixed(2)}:d=0.8[vout]`;
const film = path.join(OUT, 'film.mp4');
ff([...inputs, '-filter_complex', chain, '-map', '[vout]', '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', film]);
console.log(`film ${dur(film).toFixed(1)} s from ${clips.map((c) => c.name).join(', ')} -> ${film}`);
