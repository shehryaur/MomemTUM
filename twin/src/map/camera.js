import * as Cesium from 'cesium'

export const HOME = {
  destination: Cesium.Cartesian3.fromDegrees(-71.64, -33.13, 7500),
  orientation: { heading: Cesium.Math.toRadians(25), pitch: Cesium.Math.toRadians(-35), roll: 0 },
}

// One camera move as a Promise; resolves on arrival or when another move cancels it.
export function flyHome(viewer, duration = 2.5) {
  return new Promise((resolve) => viewer.camera.flyTo({ ...HOME, duration, complete: resolve, cancel: resolve }))
}

export function flyToPoints(viewer, lonLats, { duration = 3, heading = 20, pitch = -32, minRange = 1800 } = {}) {
  if (!lonLats.length) return Promise.resolve()
  const sphere = Cesium.BoundingSphere.fromPoints(lonLats.map(([x, y]) => Cesium.Cartesian3.fromDegrees(x, y)))
  return new Promise((resolve) => viewer.camera.flyToBoundingSphere(sphere, {
    offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(heading), Cesium.Math.toRadians(pitch), Math.max(minRange, sphere.radius * 1.7)),
    duration, complete: resolve, cancel: resolve,
  }))
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// Fly mode: WASD move, Q/E down/up, drag to look. Speed follows height above ground; motion eases in and out.
export function flyControls(viewer) {
  const scene = viewer.scene
  const canvas = scene.canvas
  const camera = viewer.camera
  const ssc = scene.screenSpaceCameraController
  const keys = new Set()
  const vel = new Cesium.Cartesian3()
  let raf = 0
  let last = 0
  let drag = null

  const AXES = { KeyW: [1, 0, 0], KeyS: [-1, 0, 0], KeyD: [0, 1, 0], KeyA: [0, -1, 0], KeyE: [0, 0, 1], KeyQ: [0, 0, -1] }
  const step = (now) => {
    const dt = Math.min(0.05, (now - (last || now)) / 1000)
    last = now
    const carto = camera.positionCartographic
    const groundH = scene.globe.getHeight(carto) ?? 0
    const speed = Math.min(1500, Math.max(25, (carto.height - groundH) * 0.9))
    const want = new Cesium.Cartesian3()
    const up = scene.globe.ellipsoid.geodeticSurfaceNormal(camera.positionWC, new Cesium.Cartesian3())
    for (const k of keys) {
      const a = AXES[k]
      if (!a) continue
      Cesium.Cartesian3.add(want, Cesium.Cartesian3.multiplyByScalar(camera.direction, a[0], new Cesium.Cartesian3()), want)
      Cesium.Cartesian3.add(want, Cesium.Cartesian3.multiplyByScalar(camera.right, a[1], new Cesium.Cartesian3()), want)
      Cesium.Cartesian3.add(want, Cesium.Cartesian3.multiplyByScalar(up, a[2], new Cesium.Cartesian3()), want)
    }
    if (Cesium.Cartesian3.magnitude(want) > 0) Cesium.Cartesian3.normalize(want, want)
    Cesium.Cartesian3.multiplyByScalar(want, speed, want)
    Cesium.Cartesian3.lerp(vel, want, Math.min(1, dt * 6), vel)
    const len = Cesium.Cartesian3.magnitude(vel) * dt
    if (len > 0.01) {
      camera.move(Cesium.Cartesian3.normalize(vel, new Cesium.Cartesian3()), len)
      const c = camera.positionCartographic
      const floor = (scene.globe.getHeight(c) ?? 0) + 15
      if (c.height < floor) camera.setView({ destination: Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, floor), orientation: { heading: camera.heading, pitch: camera.pitch, roll: 0 } })
      scene.requestRender()
    }
    raf = keys.size || Cesium.Cartesian3.magnitude(vel) > 0.5 ? requestAnimationFrame(step) : 0
    if (!raf) { Cesium.Cartesian3.clone(Cesium.Cartesian3.ZERO, vel); last = 0 }
  }
  const run = () => { if (!raf) raf = requestAnimationFrame(step) }

  const onDown = (e) => {
    if (!AXES[e.code]) return
    e.preventDefault()
    keys.add(e.code)
    run()
  }
  const onUp = (e) => keys.delete(e.code)
  const onBlur = () => keys.clear()
  const onPointerDown = (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.focus() }
  const onPointerUp = () => { drag = null }
  const onPointerMove = (e) => {
    if (!drag) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    drag = { x: e.clientX, y: e.clientY }
    camera.setView({
      orientation: {
        heading: camera.heading + dx * 0.004,
        pitch: Cesium.Math.clamp(camera.pitch - dy * 0.004, -Cesium.Math.PI_OVER_TWO + 0.01, Cesium.Math.PI_OVER_TWO - 0.01),
        roll: 0,
      },
    })
    scene.requestRender()
  }

  return {
    enable() {
      ssc.enableInputs = false
      canvas.tabIndex = 0
      canvas.focus()
      canvas.addEventListener('keydown', onDown)
      canvas.addEventListener('keyup', onUp)
      canvas.addEventListener('blur', onBlur)
      canvas.addEventListener('pointerdown', onPointerDown)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointermove', onPointerMove)
    },
    disable() {
      ssc.enableInputs = true
      keys.clear()
      drag = null
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      Cesium.Cartesian3.clone(Cesium.Cartesian3.ZERO, vel)
      last = 0
      canvas.removeEventListener('keydown', onDown)
      canvas.removeEventListener('keyup', onUp)
      canvas.removeEventListener('blur', onBlur)
      canvas.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointermove', onPointerMove)
    },
  }
}
