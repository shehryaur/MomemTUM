// Standalone preview of the 3D fix models (fixes-preview.html): the twin's base map and buildings, no React.
// window.__fixes.show(hazard, extraFixes?) draws that hazard's fixes; window.__fixes.focus(name) flies to one.
import * as Cesium from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { loadTwinData } from './data'
import { HAZARDS, HAZARD_LABELS } from './theme'
import { baseLayers, renderUntilReady } from './map/base'
import { decodeBuildings, sampleGround, addBuildings } from './map/buildings'
import { HOME } from './map/camera'
import { SOLUTIONS } from './hazardFixes.js'
import { fixSites } from './fixSites.js'
import { addFixModels } from './map/fixes3d'

// same viewer options as TwinMap.jsx, so render-on-demand behaves the same
const viewer = new Cesium.Viewer('map', {
  baseLayer: false, animation: false, timeline: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  infoBox: false, selectionIndicator: false,
  requestRenderMode: true, maximumRenderTimeChange: Infinity,
})
const scene = viewer.scene
scene.globe.enableLighting = true
scene.globe.baseColor = Cesium.Color.fromCssColorString('#0b2233')
scene.postProcessStages.fxaa.enabled = true
viewer.clock.currentTime = Cesium.JulianDate.fromIso8601('2026-12-05T20:30:00Z')
viewer.clock.shouldAnimate = false
viewer.camera.setView(HOME)

const state = { ready: false, models: null, hazard: null }
window.__fixes = {
  viewer,
  get ready() { return state.ready },
  get hazard() { return state.hazard },
  async show(hazard, extra = []) {
    state.models?.destroy()
    state.hazard = hazard
    const fixes = [...(SOLUTIONS[hazard] ?? []), ...extra]
    state.models = addFixModels(viewer, { hazard, fixes, sites: fixSites(hazard, state.data, fixes) })
    for (const b of window.document.querySelectorAll('#bar button')) b.classList.toggle('on', b.dataset.h === hazard)
    await state.models.ready
    return state.models.sites
  },
  focus: (name, opts) => state.models?.focus(name, opts),
  tilesLoaded: () => scene.globe.tilesLoaded,
}

const bar = window.document.getElementById('bar')
for (const h of HAZARDS) {
  const b = window.document.createElement('button')
  b.textContent = HAZARD_LABELS[h]
  b.dataset.h = h
  b.onclick = () => window.__fixes.show(h).then(() => window.__fixes.focus())
  bar.append(b)
}

const data = await loadTwinData()
state.data = data
const terrain = await baseLayers(viewer)
const fp = decodeBuildings(data.buildings)
const bld = addBuildings(scene, fp, terrain ? await sampleGround(terrain, fp) : null)
await renderUntilReady(scene, () => bld.ready())
state.ready = true
