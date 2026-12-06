// Recorded sound effects for hazard events (twin/public/sfx, sources in public/sfx/CREDITS.md).
// One hazard bed plays at a time; it fades out when the hazard is turned off or another starts.
const BASE = `${import.meta.env.BASE_URL}sfx/`
export const HAZARD_SFX = {
  wildfire: 'wildfire.mp3',
  landslide: 'landslide.mp3',
  flood_coast: 'flood_coast.mp3',
  flood_river: 'flood_river.mp3',
  liquefaction: 'liquefaction.mp3',
  hot_days: 'hot_days.mp3',
}
const ONE_SHOTS = { siren: 'earth_siren.mp3', boom: 'earth_boom.mp3', chime: 'utopia_chime.mp3', whoosh: 'tour_whoosh.mp3', click: 'click.mp3' }

const cache = {}
let bed = null

const isMuted = () => {
  try { return localStorage.getItem('twin-muted') === '1' } catch { return false }
}
const audio = (file) => {
  cache[file] ??= Object.assign(new Audio(BASE + file), { preload: 'auto' })
  return cache[file]
}
function fadeOut(a, ms = 500) {
  if (!a) return
  const v0 = a.volume
  const t0 = performance.now()
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / ms)
    a.volume = v0 * (1 - k)
    if (k < 1) requestAnimationFrame(step)
    else { a.pause(); a.currentTime = 0 }
  }
  step()
}
const start = (a, volume) => {
  a.currentTime = 0
  a.volume = volume
  a.play().catch(() => {}) // blocked before the first click: stay silent
}

export function preloadSfx() {
  for (const f of [...Object.values(HAZARD_SFX), ...Object.values(ONE_SHOTS)]) audio(f)
}

// Start the hazard's bed (null stops it).
export function hazardSfx(h) {
  const file = h && HAZARD_SFX[h]
  if (bed && bed !== (file && audio(file))) fadeOut(bed)
  bed = null
  if (!file || isMuted()) return
  bed = audio(file)
  start(bed, 0.7)
}

export function playSfx(name, volume = 0.8) {
  const file = ONE_SHOTS[name]
  if (!file || isMuted()) return
  start(audio(file), volume)
}

export function stopAllSfx() {
  for (const a of Object.values(cache)) fadeOut(a, 300)
  bed = null
}
