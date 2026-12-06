import * as Cesium from 'cesium'
import { smooth, reducedMotion } from './util'

// Heat: a graded warm tint, ground shimmer and a soft sun glare over the whole view
// (heat is city-wide, ~28 km, so this is a whole-view effect). Visual-only constants.
const HEAT_AMOUNT = 0.85
const TINT_STRENGTH = 0.85 // how far the graded warm tone replaces the true colour
const TINT_SHADOW = [1.10, 0.88, 0.66] // multiplier in shadows (muted amber, keeps detail)
const TINT_HIGHLIGHT = [1.18, 1.00, 0.76] // multiplier in highlights (warm, not blown out)
const SHIMMER_PX = 0.0020 // max uv displacement of the heat shimmer
const SHIMMER_GROUND = 0.35 // shimmer floor away from the horizon band (0..1)
const HORIZON_Y = 0.78 // screen height (0 bottom, 1 top) where shimmer peaks
const GLARE_POS = [0.80, 0.90] // sun glare centre, in screen uv
const GLARE_STRENGTH = 0.20
const GLARE_RADIUS = 0.55
const HAZE_STRENGTH = 0.10 // pale warm haze lifted toward the horizon
const VIGNETTE_STRENGTH = 0.10 // warm edge burn, kept low so the city stays readable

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
      in vec2 v_textureCoordinates;
      void main() {
        vec2 uv = v_textureCoordinates;
        float band = ${SHIMMER_GROUND.toFixed(3)} + (1.0 - ${SHIMMER_GROUND.toFixed(3)})
          * exp(-pow((uv.y - ${HORIZON_Y.toFixed(3)}) * 2.6, 2.0));
        float s = amount * motion * ${SHIMMER_PX.toFixed(5)} * band;
        uv.x += s * sin(uv.y * 190.0 + time * 4.0);
        uv.y += s * 0.6 * sin(uv.x * 150.0 - time * 3.0);
        vec3 c = texture(colorTexture, uv).rgb;
        float lum = dot(c, vec3(0.299, 0.587, 0.114));

        // graded tint: shadows to muted amber, highlights to warm cream, luminance kept
        vec3 grade = mix(vec3(${TINT_SHADOW.join(',')}), vec3(${TINT_HIGHLIGHT.join(',')}), smoothstep(0.15, 0.85, lum));
        vec3 warm = c * grade;
        warm = mix(warm, vec3(lum) * vec3(1.12, 0.96, 0.76), 0.12);
        vec3 col = mix(c, warm, amount * ${TINT_STRENGTH.toFixed(3)});

        // pale warm haze toward the horizon
        col = mix(col, vec3(1.0, 0.84, 0.62), amount * ${HAZE_STRENGTH.toFixed(3)} * smoothstep(0.35, 1.0, v_textureCoordinates.y));

        // soft sun glare / bloom, additive, brighter where the scene already is
        float g = distance(v_textureCoordinates, vec2(${GLARE_POS.join(',')}));
        float glare = exp(-pow(g / ${GLARE_RADIUS.toFixed(3)}, 2.0) * 3.0);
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
