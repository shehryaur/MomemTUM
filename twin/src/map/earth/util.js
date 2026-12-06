// Shared helpers for the Earth's turn effects (map/earth.js and map/earth/*.js).
export const clamp01 = (x) => Math.min(1, Math.max(0, x))
export const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const share = (t, h) => t.in_zone?.[h]?.share ?? 0
export const centroidOf = (ring) => {
  const pts = ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]
}
// Deterministic pseudo-random in [0,1) from an index, so replays look the same.
export const hash01 = (i) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}
export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
