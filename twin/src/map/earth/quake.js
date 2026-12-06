import * as Cesium from 'cesium'
import { clamp01, hash01 } from './util'

// Quake: the whole city is in the zone, so the camera takes a jolt that decays and settles (restored exactly),
// with a brief dark pulse and an expanding shock ring on the ground. All of this is visual only.
const SHAKE_S = 2.5
const SHAKE_POS = 0.005 // of camera height
const SHAKE_ANGLE_DEG = 0.3
const JOLT_GAIN = 1.4 // extra amplitude right at the start, gone within about a third of a second
const JOLT_RATE = 7 // per second
const PULSE_S = 0.7
const PULSE_PEAK = 0.3 // darkest the screen gets, 0 to 1
// The ring is ILLUSTRATIVE: it starts at an arbitrary point out at sea west of the city and is not an epicentre
// or a source model. It carries no text.
const RING_ORIGIN = [-71.82, -33.1] // lon, lat, offshore of the coast
const RING_MAX_M = 28000
const RING_WIDTH_M = 450
const RING_COLOR = '1.0, 0.93, 0.8'
const RING_GRANULARITY = Cesium.Math.RADIANS_PER_DEGREE * 0.04 // coarse outline: the disc is only a canvas for the shader
const RING_ECHO_DELAY = 0.18 // second ring trails the first by this share of the run

let ringMaterialId = 0
function ringMaterial() {
  return new Cesium.Material({
    fabric: {
      type: `EarthQuakeRing${ringMaterialId++}`,
      uniforms: { front: 0, fade: 1, echo: 0 },
      source: `
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          float d = length(materialInput.st - vec2(0.5)) * 2.0; // 0 at the origin, 1 at ${RING_MAX_M} m
          float w = ${(RING_WIDTH_M / RING_MAX_M).toFixed(5)};
          float a = smoothstep(front - w, front - 0.2 * w, d) * (1.0 - smoothstep(front - 0.2 * w, front, d));
          float b = smoothstep(echo - w, echo - 0.2 * w, d) * (1.0 - smoothstep(echo - 0.2 * w, echo, d)) * 0.55;
          float trail = smoothstep(front - 6.0 * w, front - w, d) * (1.0 - smoothstep(front - w, front, d)) * 0.12;
          m.diffuse = vec3(${RING_COLOR});
          m.alpha = clamp(a + b + trail, 0.0, 1.0) * 0.75 * fade;
          return m;
        }`,
    },
  })
}

// ctx: { viewer, scene, alive }
export // ---------------------------------------------------------------- quake: jolt, pulse and ring
function quake(ctx, ms, still) {
  if (still) return null // reduced motion: no shake, pulse or ring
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
      material, translucent: true, closed: false, faceForward: true,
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
      const p = clamp01(secs / runS)
      material.uniforms.front = 1.2 * (1 - Math.pow(1 - p, 2)) // eases out; slightly past the rim so it leaves cleanly
      material.uniforms.echo = Math.max(0, 1.2 * (1 - Math.pow(1 - clamp01(p - RING_ECHO_DELAY) / (1 - RING_ECHO_DELAY), 2)))
      material.uniforms.fade = 1 - smoothTail(p)
      const k = clamp01(secs / PULSE_S)
      pulse.style.opacity = String(PULSE_PEAK * Math.sin(Math.PI * Math.pow(k, 0.6)) * (k < 1 ? 1 : 0))
      if (secs >= runS) {
        this.live = false
        cleanup()
      }
    },
    dispose() {
      if (alive() && shaking && setPos) endShake()
      shaking = false
      cleanup()
    },
  }
  return effect
}

const smoothTail = (p) => clamp01((p - 0.7) / 0.3)
