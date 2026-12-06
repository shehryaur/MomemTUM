import * as Cesium from 'cesium'
import { clamp01, smooth, hash01 } from './util'

// Quake: the whole city is in the zone, so the camera takes a jolt that decays and settles (restored exactly),
// with a brief dark pulse and a train of ground waves that crosses the city. While the effect is held, a fainter
// wave train keeps crossing, so the quake stays on screen until it is cleared. All of this is visual only.
const SHAKE_S = 2.8
const SHAKE_POS = 0.014 // of camera height
const SHAKE_ANGLE_DEG = 0.9
const JOLT_GAIN = 1.6 // extra amplitude right at the start, gone within about a third of a second
const JOLT_RATE = 6 // per second
const PULSE_S = 0.7
const PULSE_PEAK = 0.3 // darkest the screen gets, 0 to 1
// The waves are ILLUSTRATIVE: they start at an arbitrary point out at sea west of the city and are not an epicentre
// or a source model. They carry no text.
const RING_ORIGIN = [-71.82, -33.1] // lon, lat, offshore of the coast
const RING_MAX_M = 42000 // reaches past the far edge of the city from the origin
const RING_GAP_M = 3000 // crest to crest: several waves are over the city at any moment
const RING_SHARPNESS = 7 // higher = thinner crests
const RING_SPEED_MPS = 5200 // visual speed of the crests, not a seismic velocity
const RING_COLOR = '1.0, 0.86, 0.62'
const RING_ALPHA = 0.9
const RING_GRANULARITY = Cesium.Math.RADIANS_PER_DEGREE * 0.04 // coarse outline: the disc is only a canvas for the shader
const HOLD_STRENGTH = 0.4 // while held, the waves keep crossing at this share of the intro's strength

let ringMaterialId = 0
function ringMaterial() {
  return new Cesium.Material({
    fabric: {
      type: `EarthQuakeRing${ringMaterialId++}`,
      uniforms: { front: 0, travelled: 0, strength: 1 },
      source: `
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          float d = length(materialInput.st - vec2(0.5)) * 2.0; // 0 at the origin, 1 at ${RING_MAX_M} m
          float crest = pow(0.5 + 0.5 * cos(6.2831853 * (d - travelled) / ${(RING_GAP_M / RING_MAX_M).toFixed(5)}), ${RING_SHARPNESS.toFixed(1)});
          float reached = 1.0 - smoothstep(front - 0.04, front, d); // the first wave leads; nothing is drawn ahead of it
          float trough = pow(0.5 + 0.5 * cos(6.2831853 * (d - travelled) / ${(RING_GAP_M / RING_MAX_M).toFixed(5)} + 1.3), ${RING_SHARPNESS.toFixed(1)}); // dark band behind each crest: reads on bright land too
          m.diffuse = vec3(${RING_COLOR}) * crest / max(crest + trough * 0.5, 0.001); // drawn unlit (flat appearance)
          m.alpha = clamp(crest + trough * 0.5, 0.0, 1.0) * reached * strength * ${RING_ALPHA.toFixed(2)} * smoothstep(0.0, 0.06, d) * (1.0 - smoothstep(0.82, 1.0, d));
          return m;
        }`,
    },
  })
}

// ctx: { viewer, scene, alive }
export // ---------------------------------------------------------------- quake: jolt, pulse and ring
function quake(ctx, ms, still) {
  if (still) return null // reduced motion: no shake, pulse or waves
  const { viewer, scene, alive } = ctx
  const cam = viewer.camera
  const base = {
    position: Cesium.Cartesian3.clone(cam.position), heading: cam.heading, pitch: cam.pitch, roll: cam.roll,
  }
  const shakeS = Math.min(ms, SHAKE_S * 1000) / 1000
  const runS = ms / 1000
  const phases = Array.from({ length: 6 }, (_, i) => hash01(i + 40) * Math.PI * 2)
  let applied = { pos: new Cesium.Cartesian3(), h: 0, p: 0 }
  let setPos = null
  let shaking = true
  const moved = () => !!setPos && !Cesium.Cartesian3.equalsEpsilon(cam.position, setPos, 0, 1e-6)
  const apply = (next) => {
    // swap the old offset for the new one, so a camera someone else moved meanwhile is not dragged back
    const pos = Cesium.Cartesian3.clone(cam.position)
    Cesium.Cartesian3.subtract(pos, applied.pos, pos)
    Cesium.Cartesian3.add(pos, next.pos, pos)
    cam.setView({
      destination: pos,
      orientation: { heading: cam.heading - applied.h + next.h, pitch: cam.pitch - applied.p + next.p, roll: cam.roll },
    })
    setPos = Cesium.Cartesian3.clone(cam.position)
    applied = next
  }
  const endShake = () => {
    // remove the last offset, then snap to the saved pose when nobody else moved the camera
    shaking = false
    apply({ pos: new Cesium.Cartesian3(), h: 0, p: 0 })
    if (!moved()) cam.setView({ destination: base.position, orientation: { heading: base.heading, pitch: base.pitch, roll: base.roll } })
  }

  const pulse = viewer.container.ownerDocument.createElement('div')
  pulse.style.cssText = 'position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;z-index:5'
  viewer.container.appendChild(pulse)

  const material = ringMaterial()
  const ring = scene.primitives.add(new Cesium.GroundPrimitive({
    geometryInstances: new Cesium.GeometryInstance({
      geometry: new Cesium.EllipseGeometry({
        center: Cesium.Cartesian3.fromDegrees(...RING_ORIGIN),
        semiMajorAxis: RING_MAX_M,
        semiMinorAxis: RING_MAX_M,
        granularity: RING_GRANULARITY,
        vertexFormat: Cesium.MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat,
      }),
    }),
    appearance: new Cesium.MaterialAppearance({
      material, translucent: true, closed: false, faceForward: true, flat: true,
      materialSupport: Cesium.MaterialAppearance.MaterialSupport.TEXTURED,
    }),
    classificationType: Cesium.ClassificationType.BOTH, // drapes on terrain and on photoreal 3D tiles
    asynchronous: false, // built on the first frame, so the ring is there from the start, not late
    allowPicking: false,
  }))

  let gone = false
  const cleanup = () => {
    if (gone) return
    gone = true
    pulse.remove()
    if (!ring.isDestroyed()) scene.primitives.remove(ring)
  }
  const effect = {
    t0: performance.now(), ms, live: true,
    update(now) {
      const secs = (now - this.t0) / 1000
      if (shaking) {
        if (secs >= shakeS) endShake()
        else {
          const decay = Math.pow(1 - clamp01(secs / shakeS), 2) * (1 + JOLT_GAIN * Math.exp(-secs * JOLT_RATE))
          const amp = SHAKE_POS * (cam.positionCartographic?.height ?? 1000)
          const wob = (f, k) => Math.sin(secs * f + phases[k]) * decay
          apply({
            pos: Cesium.Cartesian3.add(
              Cesium.Cartesian3.multiplyByScalar(cam.right, amp * (wob(41, 0) + 0.5 * wob(67, 1)), new Cesium.Cartesian3()),
              Cesium.Cartesian3.multiplyByScalar(cam.up, amp * (wob(53, 2) + 0.5 * wob(79, 3)), new Cesium.Cartesian3()),
              new Cesium.Cartesian3(),
            ),
            h: Cesium.Math.toRadians(SHAKE_ANGLE_DEG) * (wob(47, 4) + 0.4 * wob(71, 5)),
            p: Cesium.Math.toRadians(SHAKE_ANGLE_DEG) * (wob(59, 5) + 0.4 * wob(83, 0)),
          })
        }
      }
      const k = clamp01(secs / PULSE_S)
      pulse.style.opacity = String(PULSE_PEAK * Math.sin(Math.PI * Math.pow(k, 0.6)) * (k < 1 ? 1 : 0))
      // the first wave crosses the disc during the intro; after that the train keeps coming, fainter, until cleared
      const travelled = (secs * RING_SPEED_MPS) / RING_MAX_M
      material.uniforms.travelled = travelled
      material.uniforms.front = travelled + 0.04
      material.uniforms.strength = Cesium.Math.lerp(1, HOLD_STRENGTH, smooth(0.7, 1.3, secs / runS))
    },
    dispose() {
      if (alive() && shaking && setPos) endShake()
      shaking = false
      cleanup()
    },
  }
  return effect
}
