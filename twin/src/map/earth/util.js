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

// Noise in [-1, 1] for the effect shaders (GLSL): earthNoise(vec2) is smooth value noise, earthFbm(vec2) three
// rotated octaves of it (no visible grid).
export const NOISE_GLSL = `
  float earthHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float earthNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = mix(earthHash(i), earthHash(i + vec2(1.0, 0.0)), u.x);
    float b = mix(earthHash(i + vec2(0.0, 1.0)), earthHash(i + vec2(1.0, 1.0)), u.x);
    return mix(a, b, u.y) * 2.0 - 1.0;
  }
  float earthFbm(vec2 p) {
    mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
    float v = earthNoise(p);
    p = turn * p * 2.03 + 7.1;
    v += 0.5 * earthNoise(p);
    p = turn * p * 2.01 + 3.7;
    v += 0.25 * earthNoise(p);
    return v / 1.75;
  }`
