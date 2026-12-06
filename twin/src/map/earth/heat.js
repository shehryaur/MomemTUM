import * as Cesium from 'cesium'
import { smooth, reducedMotion, NOISE_GLSL } from './util'

// Heat: rising shimmer that bends the view, drifting bands of hot haze and a pulsing sun glare, with only a light
// warm grade (heat is city-wide, ~28 km, so this is a whole-view effect). Visual-only constants.
const HEAT_AMOUNT = 1
const TINT_STRENGTH = 0.32 // how far the warm grade replaces the true colour: light, the motion carries the effect
const TINT_SHADOW = [1.10, 0.90, 0.70] // multiplier in shadows (muted amber, keeps detail)
const TINT_HIGHLIGHT = [1.16, 1.00, 0.80] // multiplier in highlights (warm, not blown out)
const SHIMMER_UV = 0.0055 // max uv displacement of the heat shimmer (about 8 px on a 1440 px wide view)
const SHIMMER_GROUND = 0.45 // shimmer floor away from the horizon band (0..1)
const SHIMMER_RISE = 0.9 // how fast the ripples climb the screen
const HORIZON_Y = 0.78 // screen height (0 bottom, 1 top) where shimmer and haze peak
const HAZE_RGB = '1.0, 0.80, 0.52'
const HAZE_STRENGTH = 0.34 // drifting haze bands, strongest toward the horizon
const HAZE_DRIFT = 0.05 // screen widths per second
const GLARE_POS = [0.80, 0.90] // sun glare centre, in screen uv
const GLARE_STRENGTH = 0.30
const GLARE_RADIUS = 0.55
const VIGNETTE_STRENGTH = 0.08 // warm edge burn, kept low so the city stays readable

// ctx: { scene }
export function heat(ctx, ms, still) {
  const { scene } = ctx
  const motion = !still && !reducedMotion()
  let amount = 0
  let time = 0
  const stage = scene.postProcessStages.add(new Cesium.PostProcessStage({
    name: 'earthHeatHaze',
    fragmentShader: `
      uniform sampler2D colorTexture;
      uniform float amount;
      uniform float time;
      uniform float motion;
      in vec2 v_textureCoordinates;${NOISE_GLSL}
      void main() {
        vec2 uv = v_textureCoordinates;
        float band = ${SHIMMER_GROUND.toFixed(3)} + (1.0 - ${SHIMMER_GROUND.toFixed(3)})
          * exp(-pow((uv.y - ${HORIZON_Y.toFixed(3)}) * 2.6, 2.0));
        // rising ripples: two noise layers climbing the screen, so the view wobbles like air over hot ground
        float rise = time * ${SHIMMER_RISE.toFixed(2)};
        vec2 wob = vec2(earthNoise(vec2(uv.x * 26.0, uv.y * 58.0 - rise * 2.2)),
                        earthNoise(vec2(uv.x * 34.0 + 9.0, uv.y * 44.0 - rise * 1.6)));
        uv += amount * motion * ${SHIMMER_UV.toFixed(5)} * band * wob;
        vec3 c = texture(colorTexture, uv).rgb;
        float lum = dot(c, vec3(0.299, 0.587, 0.114));

        // light warm grade: shadows to muted amber, highlights to warm cream
        vec3 grade = mix(vec3(${TINT_SHADOW.join(',')}), vec3(${TINT_HIGHLIGHT.join(',')}), smoothstep(0.15, 0.85, lum));
        vec3 col = mix(c, c * grade, amount * ${TINT_STRENGTH.toFixed(3)});

        // drifting bands of hot haze, thickest toward the horizon
        vec2 hp = vec2(v_textureCoordinates.x * 2.2 + time * ${HAZE_DRIFT.toFixed(3)}, v_textureCoordinates.y * 7.0 - time * 0.06);
        float haze = 0.5 + 0.5 * earthNoise(hp) + 0.25 * earthNoise(hp * 2.7 + 4.0);
        float lift = smoothstep(0.25, 0.95, v_textureCoordinates.y);
        col = mix(col, vec3(${HAZE_RGB}), amount * ${HAZE_STRENGTH.toFixed(3)} * clamp(haze, 0.0, 1.0) * (0.35 + 0.65 * lift));

        // sun glare that breathes, additive, brighter where the scene already is
        float g = distance(v_textureCoordinates, vec2(${GLARE_POS.join(',')}));
        float glare = exp(-pow(g / ${GLARE_RADIUS.toFixed(3)}, 2.0) * 3.0) * (0.85 + 0.15 * sin(time * 1.7) * motion);
        col += vec3(1.0, 0.72, 0.38) * glare * amount * ${GLARE_STRENGTH.toFixed(3)} * (0.6 + 0.8 * lum);

        // gentle warm edge burn
        float edge = smoothstep(0.30, 0.80, length(v_textureCoordinates - 0.5));
        col += vec3(0.14, 0.05, 0.0) * edge * amount * ${(VIGNETTE_STRENGTH / 0.14).toFixed(3)};

        out_FragColor = vec4(min(col, vec3(1.0)), 1.0);
      }`,
    uniforms: { amount: () => amount, time: () => time, motion: () => (motion ? 1 : 0) },
  }))
  return {
    t0: performance.now(), ms, live: !still,
    update(now) {
      amount = still ? HEAT_AMOUNT : HEAT_AMOUNT * smooth(0, 1, (now - this.t0) / ms)
      time = motion ? (now - this.t0) / 1000 : 0
    },
    dispose() {
      if (scene.isDestroyed()) return
      scene.postProcessStages.remove(stage)
    },
  }
}
