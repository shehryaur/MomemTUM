import { useEffect, useRef, useState } from 'react'
import * as Cesium from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { HAZARD_COLORS, fmt } from './theme'
import { baseLayers, renderUntilReady, photorealTiles } from './map/base'
import { decodeBuildings, sampleGround, addBuildings, tintBuildings, hideBuildings, LEVELS } from './map/buildings'
import { zoneLayer, buildingLevels, zonePoints, tileMask, combineLevels } from './map/hazards'
import { addNewHomes, tileGround } from './map/plan'
import { addMarkers, addLandUse, FOREST, FOREST_PICKED } from './map/markers'
import { HOME, flyHome, flyToPoints, flyControls, wait } from './map/camera'
import { RESTORE_MS } from './map/story'
import { addPeople } from './map/people'
import { addEarthFx, EARTH_STAGE_HOLD_MS, HIT_COLOR } from './map/earth'
import { addCitySplats } from './map/splats3d'
import { EARTH_FX_MS } from './map/story'
import { addFixModels } from './map/fixes3d'
import { SOLUTIONS } from './hazardFixes.js'
import { fixSites } from './fixSites.js'

const MOVED = Cesium.Color.fromCssColorString('#4ade80')
const MOVABLE = ['flood_coast', 'flood_river', 'landslide', 'wildfire']
const QUAKE_KEY = 'liquefaction'
const LOAD_STEPS = ['City layers', 'Base map', 'Buildings', 'Satellite imagery']

const flowTo = (f) => (Array.isArray(f) ? f[1] : f.to)
const flowFrom = (f) => (Array.isArray(f) ? f[0] : f.from)

// Hazard shown: tour / Earth's turn / __twin.hazard override, else the `hazard` prop,
// else none. One hazard at a time; 'all' = every movable worst case at once.
export default function TwinMap({
  data, hazard, view, projects, earthTurn, onPick, onEarthTurnDone, onEarthStage,
  tourTick, fly = false, showFinds, showMoves = false, onViewer, photoreal = false, story = null, phasePlan = null,
}) {
  const container = useRef(null)
  const st = useRef({})
  const cb = useRef({})
  cb.current = { onPick, onEarthTurnDone, onEarthStage, onViewer }
  const [based, setBased] = useState(false) // base map layers are in
  const [ready, setReady] = useState(false)
  const [settled, setSettled] = useState(false) // ready and imagery under the camera loaded (capped wait)
  const [override, setOverride] = useState(undefined)
  const [picked, setPicked] = useState(null)

  const fallback = hazard ?? null
  const shown = override !== undefined ? override : fallback
  const shownList = shown === 'all' ? MOVABLE : shown ? [shown] : []
  const shownKey = shownList.join(',')
  const list = projects ?? []
  const projKey = list.length ? `${list.length}:${list[0].id}:${list[list.length - 1].id}` : ''

  // Plan view (Utopia) vs today, from the adopted plan (layers/plan.json).
  const utopia = !!view
  const plan = phasePlan ?? data.plan ?? null
  const vacated = utopia ? plan?.vacated ?? [] : []
  const placed = utopia ? plan?.placed ?? [] : []
  const flows = utopia ? plan?.flows ?? [] : []
  const vacKey = vacated.join(',')
  const placedKey = placed.map((p) => p.tile).join(',')

  // Viewer, base layers, buildings (on terrain when there is terrain), boundary, picking, test hook.
  useEffect(() => {
    const viewer = new Cesium.Viewer(container.current, {
      baseLayer: false, animation: false, timeline: false, baseLayerPicker: false, geocoder: false,
      homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
      infoBox: false, selectionIndicator: false,
      requestRenderMode: true, maximumRenderTimeChange: Infinity,
    })
    const scene = viewer.scene
    const s = { viewer, zones: {}, levels: {}, projects: new Map(), tourToken: 0, picked: null, ready: false }
    st.current = s
    scene.globe.enableLighting = true
    scene.skyAtmosphere.show = true
    scene.fog.enabled = true
    scene.fog.density = 1.6e-4
    scene.globe.baseColor = Cesium.Color.fromCssColorString('#0b2233') // sea-coloured until imagery arrives, never a white globe
    scene.globe.preloadSiblings = true
    scene.globe.tileCacheSize = 400
    scene.postProcessStages.fxaa.enabled = true
    // late-afternoon sun (17:30 in Valparaíso, UTC-3): warm, long shadows on the hills, still bright
    viewer.clock.currentTime = Cesium.JulianDate.fromIso8601('2026-12-05T20:30:00Z')
    viewer.clock.shouldAnimate = false
    viewer.camera.setView(HOME)

    Cesium.GeoJsonDataSource.load(data.boundary, {
      stroke: Cesium.Color.fromCssColorString('#f8fafc'), fill: Cesium.Color.TRANSPARENT, strokeWidth: 2, clampToGround: true,
    }).then((src) => {
      if (viewer.isDestroyed()) return
      viewer.dataSources.add(src)
      scene.requestRender()
    })
    s.arcs = scene.primitives.add(new Cesium.PolylineCollection())

    let alive = true
    const fp = decodeBuildings(data.buildings)
    ;(async () => {
      let terrain = null
      try {
        terrain = await baseLayers(viewer)
      } catch (e) {
        console.error('Base layers failed', String(e?.message ?? e).split('?')[0])
      }
      if (!alive) return
      setBased(true)
      let ground = null
      if (terrain) {
        try {
          ground = await sampleGround(terrain, fp)
        } catch (e) {
          console.warn('Terrain sampling failed; buildings sit at height 0', e)
        }
      }
      if (!alive) return
      s.terrain = terrain
      s.fp = fp
      s.bld = addBuildings(scene, fp, ground)
      await renderUntilReady(scene, () => s.bld.ready())
      if (!alive) return
      setReady(true)
      // hold the veil until the tiles under the camera are in, at most 6 s, so judges never see a blank globe
      const t0 = performance.now()
      while (alive && !scene.globe.tilesLoaded && performance.now() - t0 < 6000) {
        scene.requestRender()
        await wait(150)
      }
      s.ready = true // the test hook reports ready once the veil lifts
      if (alive) setSettled(true)
    })().catch((e) => {
      console.error('Twin init failed', e)
      s.ready = true
      if (alive) { setBased(true); setReady(true); setSettled(true) }
    })

    const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas)
    const selection = (p) => {
      const id = p?.id
      if (id instanceof Cesium.Entity) {
        const findId = id.properties?.findId?.getValue?.()
        return findId !== undefined ? { kind: 'find', id: findId } : null
      }
      if (id?.kind === 'project') return { kind: 'project', id: id.id }
      if (typeof id === 'string') {
        const i = id.indexOf(':')
        return { kind: id.slice(0, i), id: id.slice(i + 1) }
      }
      return null
    }
    // a marker, then a find, wins over the ground tints under it (land-use tiles, hazard tiles)
    const rank = (p) => (p.id?.kind === 'project' ? 0 : p.id instanceof Cesium.Entity || String(p.id).startsWith('home:') ? 1 : 2)
    handler.setInputAction((click) => {
      const hit = scene.drillPick(click.position, 6).filter((p) => selection(p)).sort((x, y) => rank(x) - rank(y))[0]
      const sel = hit && selection(hit)
      if (!sel) return
      s.picked = sel
      setPicked(sel)
      cb.current.onPick?.(sel)
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK)
    let hoverAt = null
    let hoverRaf = 0
    handler.setInputAction((m) => {
      hoverAt = m.endPosition
      if (hoverRaf) return
      hoverRaf = requestAnimationFrame(() => {
        hoverRaf = 0
        if (viewer.isDestroyed()) return
        scene.canvas.style.cursor = selection(scene.pick(hoverAt)) ? 'pointer' : ''
      })
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE)

    window.__twin = {
      get ready() { return s.ready },
      viewer,
      get projects() { return [...s.projects.keys()] },
      screenPos(id) {
        const p = s.projects.get(id)
        if (!p || viewer.isDestroyed()) return null
        scene.requestRender()
        const carto = Cesium.Cartographic.fromDegrees(p.lon, p.lat)
        const pos = Cesium.Cartesian3.fromDegrees(p.lon, p.lat, scene.globe.getHeight(carto) ?? 0)
        const w = Cesium.SceneTransforms.worldToWindowCoordinates(scene, pos)
        if (!w || w.x < 0 || w.y < 0 || w.x > scene.canvas.clientWidth || w.y > scene.canvas.clientHeight) return null
        const r = scene.canvas.getBoundingClientRect()
        return { x: r.left + w.x, y: r.top + w.y }
      },
      camera() {
        scene.requestRender()
        const c = viewer.camera.positionCartographic
        return {
          lon: Cesium.Math.toDegrees(c.longitude), lat: Cesium.Math.toDegrees(c.latitude), height: c.height,
          heading: Cesium.Math.toDegrees(viewer.camera.heading), pitch: Cesium.Math.toDegrees(viewer.camera.pitch),
        }
      },
      tour: () => s.tour?.() ?? Promise.resolve(),
      hazard: (name) => setOverride(name ?? null),
      picked: () => s.picked,
      earthFx: () => (s.fx ??= addEarthFx(viewer, data)), // test hook: __twin.earthFx().play('wildfire')
      citySplats: () => (s.citySplats ??= addCitySplats(viewer)), // test hook: __twin.citySplats().show('shot12')
      focusFix: (name) => s.fixes?.focus(name),
      get fixes() { return s.fixes ?? null },
    }

    cb.current.onViewer?.(viewer)

    return () => {
      alive = false
      cb.current.onViewer?.(null)
      s.tourToken++
      s.earthToken = (s.earthToken ?? 0) + 1
      if (hoverRaf) cancelAnimationFrame(hoverRaf)
      s.fly?.disable()
      handler.destroy()
      viewer.destroy()
      if (window.__twin?.viewer === viewer) delete window.__twin
    }
  }, [data])

  // The shown hazard(s), inside their zones only, with the buildings in them tinted.
  // Plan view: a very light zone fill; vacated buildings are hidden, so only those still exposed carry colour.
  useEffect(() => {
    const s = st.current
    const scene = s.viewer?.scene
    if (!scene || scene.isDestroyed()) return
    const mode = utopia ? 'plan' : 'today'
    const keys = new Set(shownList.map((h) => `${h}:${mode}`))
    for (const h of shownList) {
      const key = `${h}:${mode}`
      if (key in s.zones) continue
      const prim = zoneLayer(h, data, HAZARD_COLORS[h] ?? '#f97316', utopia)
      s.zones[key] = prim ? scene.primitives.add(prim) : null
    }
    for (const [k, prim] of Object.entries(s.zones)) if (prim) prim.show = keys.has(k)
    const zones = [...keys].map((k) => s.zones[k]).filter(Boolean)
    let cancelled = false
    if (zones.length) renderUntilReady(scene, () => cancelled || zones.every((z) => z.ready))
    if (ready && s.bld) {
      // the quake has no zone to draw (liquefaction: none in the data): today the whole city's buildings take the hit colour
      s.levels[QUAKE_KEY] ??= new Uint8Array(s.fp.lon.length).fill(LEVELS)
      for (const h of shownList) if (!(h in s.levels)) s.levels[h] = buildingLevels(h, data, s.fp)
      const { levels, which } = combineLevels(shownList.map((h) => (h === QUAKE_KEY && utopia ? null : s.levels[h])))
      renderUntilReady(scene, () => cancelled || s.bld.ready()).then(() => {
        if (cancelled || scene.isDestroyed() || !s.bld.ready()) return
        // today: buildings in the zone are hit (red); plan: the few still exposed keep their hazard's colour
        const colours = shownList.map((h) => (utopia ? HAZARD_COLORS[h] : HIT_COLOR))
        if (s.tintColours !== colours.join()) tintBuildings(s.bld, null, null, []) // same levels, new colours: start from the base colour
        s.tintColours = colours.join()
        tintBuildings(s.bld, levels, which, colours)
        scene.requestRender()
      })
    }
    scene.requestRender()
    return () => { cancelled = true }
  }, [data, shownKey, ready, utopia]) // eslint-disable-line react-hooks/exhaustive-deps

  // 3D "How we fight it" pieces: only in Utopia, for the picked hazard, never during Earth's turn. Never moves the camera on its own.
  useEffect(() => {
    const s = st.current
    if (!ready || !utopia || earthTurn || !hazard || !SOLUTIONS[hazard] || !s.viewer || s.viewer.isDestroyed()) return undefined
    s.fixes = addFixModels(s.viewer, { hazard, fixes: SOLUTIONS[hazard], sites: fixSites(hazard, data) })
    return () => { s.fixes?.destroy(); s.fixes = null }
  }, [hazard, utopia, ready, data, earthTurn]) // eslint-disable-line react-hooks/exhaustive-deps

  // A hazard chosen in the UI wins over any override.
  useEffect(() => {
    setOverride(undefined)
  }, [hazard, data])

  // Projects: pins and diamonds by type, native forest as a green tile tint.
  useEffect(() => {
    const s = st.current
    const scene = s.viewer?.scene
    if (!scene) return
    if (s.markers) scene.primitives.remove(s.markers.coll)
    if (s.landUse) scene.primitives.remove(s.landUse)
    s.markers = addMarkers(scene, list, !!s.terrain)
    const lu = addLandUse(list, data.tileById)
    s.landUse = lu ? scene.primitives.add(lu) : null
    s.projects = new Map(list.map((p) => [p.id, p]))
    s.highlighted = null
    if (s.landUse) renderUntilReady(scene, () => scene.isDestroyed() || s.landUse?.ready !== false)
    scene.requestRender()
  }, [projKey, data, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // Highlight the picked project.
  useEffect(() => {
    const s = st.current
    const scene = s.viewer?.scene
    if (!scene) return
    const prev = s.highlighted
    if (prev) {
      const b = s.markers?.byId.get(prev)
      if (b) b.scale = 1
      const a = s.landUse?.ready && s.landUse.getGeometryInstanceAttributes(`project:${prev}`)
      if (a) a.color = Cesium.ColorGeometryInstanceAttribute.toValue(FOREST)
    }
    s.highlighted = picked?.kind === 'project' ? picked.id : null
    if (s.highlighted) {
      const b = s.markers?.byId.get(s.highlighted)
      if (b) b.scale = 1.7
      const a = s.landUse?.ready && s.landUse.getGeometryInstanceAttributes(`project:${s.highlighted}`)
      if (a) a.color = Cesium.ColorGeometryInstanceAttribute.toValue(FOREST_PICKED)
    }
    scene.requestRender()
  }, [picked, projKey])

  // Move arcs of the shown plan (origin tile to new-home tile).
  useEffect(() => {
    const s = st.current
    if (!s.arcs) return
    s.arcs.removeAll()
    for (const f of showMoves ? flows : []) {
      const a = data.tileById[flowFrom(f)]?.centroid
      const b = data.tileById[flowTo(f)]?.centroid
      if (!a || !b) continue
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const lift = 60 + 0.08 * Cesium.Cartesian3.distance(Cesium.Cartesian3.fromDegrees(...a), Cesium.Cartesian3.fromDegrees(...b))
      s.arcs.add({
        positions: Cesium.Cartesian3.fromDegreesArrayHeights([a[0], a[1], 60, mid[0], mid[1], lift, b[0], b[1], 60]),
        width: 1.2,
        material: Cesium.Material.fromType('Color', { color: MOVED.withAlpha(0.6) }), // each polyline owns its material
      })
    }
    s.viewer.scene.requestRender()
  }, [data, showMoves, utopia, plan]) // eslint-disable-line react-hooks/exhaustive-deps

  // Plan view: buildings on vacated tiles are gone (their tiles show as native forest).
  useEffect(() => {
    const s = st.current
    if (!ready || !s.bld) return
    if (vacKey && s.vacKey !== vacKey) {
      // destination tiles (safe ground, where new homes go) can sit inside a vacated source tile: keep those
      s.vacMask = tileMask(vacated.map((id) => data.tileById[id]).filter(Boolean), s.fp, data.tiles.filter((t) => t.kind === 'destination'))
      s.vacKey = vacKey
    }
    let cancelled = false
    const scene = s.viewer.scene
    renderUntilReady(scene, () => cancelled || s.bld.ready()).then(() => {
      if (cancelled || scene.isDestroyed() || !s.bld.ready()) return
      hideBuildings(s.bld, vacKey ? s.vacMask : null)
      scene.requestRender()
    })
    return () => { cancelled = true }
  }, [data, ready, vacKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // "How it's built" (BuildStory): show the twin one layer at a time; story = null hands everything back.
  useEffect(() => {
    const s = st.current
    const scene = s.viewer?.scene
    if (!ready || !s.bld || !scene) return undefined
    const n = s.fp.rings.length
    const none = new Uint8Array(n)
    let cancelled = false
    if (s.markers) s.markers.coll.show = !story || story === 'plan' || story === 'drone'
    if (s.homes) s.homes.show = !story || story === 'plan' || story === 'drone'
    s.people?.setVisible(!story || story === 'phases' || story === 'plan' || story === 'drone')
    if (story) s.inStory = true
    if (story === 'ground') {
      setOverride(null)
      s.bld.collection.show = false
    } else if (story === 'buildings') {
      setOverride(null)
      tintBuildings(s.bld, none, none, [])
      // radial reveal from the camera's target, in steps (per-instance show flags; the blocks are static batches)
      const c = s.viewer.camera.pickEllipsoid(new Cesium.Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2))
      const cc = c ? Cesium.Cartographic.fromCartesian(c) : Cesium.Cartographic.fromDegrees(-71.62, -33.05)
      const clon = Cesium.Math.toDegrees(cc.longitude)
      const clat = Cesium.Math.toDegrees(cc.latitude)
      const d = new Float32Array(n)
      let max = 0
      for (let i = 0; i < n; i++) {
        d[i] = Math.hypot((s.fp.lon[i] - clon) * 0.84, s.fp.lat[i] - clat)
        if (d[i] > max) max = d[i]
      }
      const mask = new Uint8Array(n).fill(1)
      hideBuildings(s.bld, mask)
      s.bld.collection.show = true
      const STEPS = 18
      ;(async () => {
        for (let k = 1; k <= STEPS && !cancelled; k++) {
          const r = max * (k / STEPS) ** 1.6
          for (let i = 0; i < n; i++) mask[i] = d[i] > r ? 1 : 0
          hideBuildings(s.bld, mask)
          scene.requestRender()
          await new Promise((res) => setTimeout(res, 260))
        }
      })()
    } else if (story === 'heights') {
      hideBuildings(s.bld, null)
      s.bld.collection.show = true
      const h = s.fp.h
      let top = 0
      for (let i = 0; i < n; i++) if (h[i] > top) top = h[i]
      const levels = new Uint8Array(n)
      for (let i = 0; i < n; i++) levels[i] = Math.max(1, Math.min(LEVELS, Math.round((Math.sqrt(h[i] / (top || 1))) * LEVELS)))
      tintBuildings(s.bld, levels, none, ['#5eead4'])
    } else if (story === 'hazards' || story === 'phases') {
      tintBuildings(s.bld, none, none, [])
      setOverride('all')
    } else if (story === 'plan' || story === 'drone') {
      setOverride(null)
      hideBuildings(s.bld, vacKey ? s.vacMask : null)
    } else if (s.inStory) {
      s.inStory = false
      s.bld.collection.show = !(photoreal && s.photo)
      hideBuildings(s.bld, vacKey ? s.vacMask : null)
      tintBuildings(s.bld, none, none, [])
      setOverride(undefined)
    }
    scene.requestRender()
    return () => { cancelled = true }
  }, [story, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep flights smooth: when frames get slow while the camera moves, render at a lower resolution;
  // back to full resolution once the camera stops.
  useEffect(() => {
    const s = st.current
    const viewer = s.viewer
    if (!ready || !viewer) return undefined
    const scene = viewer.scene
    const times = []
    let last = 0
    let moving = false
    let restore
    const onRender = () => {
      const t = performance.now()
      if (moving && last) {
        times.push(t - last)
        if (times.length > 20) times.shift()
        const avg = times.reduce((a, b) => a + b, 0) / times.length
        if (times.length >= 20 && avg > 45 && viewer.resolutionScale > 0.6) {
          viewer.resolutionScale = Math.max(0.6, viewer.resolutionScale - 0.15)
          times.length = 0
        }
      }
      last = t
    }
    const start = () => { moving = true; last = 0; times.length = 0; clearTimeout(restore) }
    const end = () => {
      moving = false
      clearTimeout(restore)
      restore = setTimeout(() => {
        if (viewer.isDestroyed() || viewer.resolutionScale === 1) return
        viewer.resolutionScale = 1
        scene.requestRender()
      }, RESTORE_MS)
    }
    scene.postRender.addEventListener(onRender)
    viewer.camera.moveStart.addEventListener(start)
    viewer.camera.moveEnd.addEventListener(end)
    window.__twin && (window.__twin.resolution = () => viewer.resolutionScale)
    return () => {
      clearTimeout(restore)
      if (viewer.isDestroyed()) return
      scene.postRender.removeEventListener(onRender)
      viewer.camera.moveStart.removeEventListener(start)
      viewer.camera.moveEnd.removeEventListener(end)
    }
  }, [ready])

  // Plan view: new homes on the placed destination tiles.
  useEffect(() => {
    const s = st.current
    const scene = s.viewer?.scene
    if (!ready || !scene) return
    let cancelled = false
    const tiles = placed.map((p) => data.tileById[p.tile]).filter(Boolean)
    tileGround(s.terrain, tiles).then((ground) => {
      if (cancelled || scene.isDestroyed()) return
      if (s.homes) scene.primitives.remove(s.homes)
      s.homes = addNewHomes(scene, placed, data.tileById, ground)
      if (s.homes) renderUntilReady(scene, () => cancelled || s.homes?.ready !== false)
      scene.requestRender()
    })
    return () => { cancelled = true }
  }, [data, ready, placedKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Tour (about 3 minutes): overview, each worst case in its zone, the defences and new homes, each seen from
  // two sides; then the overview with every worst case on, circled once.
  useEffect(() => {
    const s = st.current
    const viewer = s.viewer
    if (!viewer) return
    s.tour = async () => {
      const token = ++s.tourToken
      const live = () => s.tourToken === token && !viewer.isDestroyed()
      const homes = (placed.length ? placed.map((p) => p.tile) : flows.map(flowTo)).map((id) => data.tileById[id]?.centroid).filter(Boolean)
      const newHomes = homes.length ? homes : data.tiles.filter((t) => t.kind === 'destination').map((t) => t.centroid)
      const of = (...types) => list.filter((p) => types.includes(p.type) && Number.isFinite(p.lon)).map((p) => [p.lon, p.lat])
      const stops = [
        ['flood_coast', zonePoints('flood_coast', data), 300, -30],
        ['flood_river', zonePoints('flood_river', data), 40, -38],
        ['landslide', zonePoints('landslide', data), 120, -34],
        ['wildfire', zonePoints('wildfire', data), 10, -28],
        ['liquefaction', zonePoints('liquefaction', data), 250, -40],
        ['hot_days', newHomes, 160, -45],
        [null, of('shelter', 'native_fire_belt', 'quebrada_drainage'), 70, -35],
        [null, of('wind', 'solar', 'rooftop_solar'), 330, -32],
        [null, newHomes, 200, -35],
      ]
      setOverride(null)
      await flyHome(viewer, 4)
      if (!live()) return
      await wait(4000)
      for (const [h, pts, heading, pitch] of stops) {
        if (!live()) return
        if (!pts.length) continue
        setOverride(h)
        await flyToPoints(viewer, pts, { heading, pitch, duration: 6 })
        if (!live()) return
        await wait(1500)
        if (!live()) return
        await flyToPoints(viewer, pts, { heading: heading + 70, pitch, duration: 7 })
        if (!live()) return
        await wait(1500)
      }
      if (!live()) return
      setOverride('all')
      await flyHome(viewer, 6)
      for (const turn of [115, 205, 295, 385]) {
        if (!live()) return
        await new Promise((resolve) => viewer.camera.flyTo({
          destination: HOME.destination,
          orientation: { heading: Cesium.Math.toRadians(turn), pitch: HOME.orientation.pitch, roll: 0 },
          duration: 7, complete: resolve, cancel: resolve,
        }))
      }
      if (!live()) return
      await flyHome(viewer, 3)
    }
  }, [data, placedKey, view, projKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!tourTick) return
    st.current.tour?.()
  }, [tourTick])

  // Earth's turn: each worst case in its own zone, then all of them at once over the city; then onEarthTurnDone.
  // earthTurn may be a counter: each new truthy value restarts it; a falsy one only stops it (the worst cases stay on).
  useEffect(() => {
    const s = st.current
    const viewer = s.viewer
    if (!viewer) return
    const token = (s.earthToken = (s.earthToken ?? 0) + 1)
    if (!earthTurn) return
    s.tourToken++
    const live = () => s.earthToken === token && !viewer.isDestroyed()
    s.fx ??= addEarthFx(viewer, data)
    s.fx.clear()
    // the twin's buildings for the effect: which are in the hazard's zone, and which the plan has vacated (hidden)
    const fxOpts = (h) => ({ ms: EARTH_FX_MS, utopia, fp: s.fp, levels: s.fp ? (s.levels[h] ??= buildingLevels(h, data, s.fp)) : null, hidden: utopia ? s.vacMask : null })
    ;(async () => {
      for (const h of MOVABLE) {
        if (!live()) return
        setOverride(h)
        cb.current.onEarthStage?.(h)
        // fly to the hazard's hero spot (a real place from the layers), close enough for the effect to read
        const focus = s.fx.focus(h, s.fp)
        await flyToPoints(viewer, focus?.points ?? zonePoints(h, data), { duration: 1.5, ...focus?.opts })
        if (!live()) return
        s.fx.clear() // one hazard on screen at a time
        s.fx.play(h, fxOpts(h))
        await wait(EARTH_STAGE_HOLD_MS)
      }
      if (!live()) return
      setOverride('all')
      cb.current.onEarthStage?.('finale')
      await flyHome(viewer, 1.5)
      if (!live()) return
      s.fx.clear()
      for (const h of MOVABLE) s.fx.play(h, { ...fxOpts(h), finale: true })
      s.fx.play('heat', { ms: EARTH_FX_MS })
      await s.fx.play('quake', { ms: EARTH_FX_MS })
      if (live()) cb.current.onEarthTurnDone?.()
    })()
  }, [earthTurn, data])

  // Earth's turn effects stay until the next hazard pick or the next Earth's turn.
  // The earthquake chip (scored through liquefaction, which has no zone to draw) plays the quake over the whole city.
  useEffect(() => {
    if (hazard === undefined) return undefined
    const s = st.current
    s.fx?.clear()
    const viewer = s.viewer
    if (!viewer || !hazard) return undefined
    s.fx ??= addEarthFx(viewer, data)
    if (hazard === QUAKE_KEY) { s.fx.play('quake', { ms: EARTH_FX_MS }); return undefined }
    // a movable hazard: fly to its zone, then play its worst case there; it holds until another chip is picked
    let live = true
    const focus = s.fx.focus(hazard, s.fp) // the hazard's hero spot: a real place from the layers
    const pts = focus?.points ?? zonePoints(hazard, data)
    const fxOpts = { ms: EARTH_FX_MS, utopia, fp: s.fp, levels: s.fp ? (s.levels[hazard] ??= buildingLevels(hazard, data, s.fp)) : null, hidden: utopia ? s.vacMask : null }
    ;(pts.length ? flyToPoints(viewer, pts, { duration: 2.2, ...focus?.opts }) : Promise.resolve()).then(() => { if (live && !viewer.isDestroyed()) s.fx.play(hazard, fxOpts) })
    return () => { live = false }
  }, [hazard]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { st.current.fx?.destroy(); st.current.fx = null }, [data])

  // Citizens: one glowing dot per ~50 residents (layers/people.json); they fly to their new homes phase by phase
  // and pulse red while a hazard they still sit in is shown. Numbers in the UI come from the scoreboard, never from dots.
  useEffect(() => {
    const s = st.current
    const scene = s.viewer?.scene
    if (!ready || !scene || !data.people) return undefined
    let cancelled = false
    tileGround(s.terrain, data.tiles).then((ground) => {
      if (cancelled || scene.isDestroyed()) return
      s.people = addPeople(scene, data.people, data, ground)
      s.people.setPhase(utopia ? plan : null, { animate: false })
      s.people.setHazard(s.shownNow ?? null)
    })
    return () => { cancelled = true; s.people?.destroy(); s.people = null }
  }, [data, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { st.current.people?.setPhase(utopia ? plan : null, { animate: true }) }, [vacKey, utopia, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const h = shownList.length > 1 ? 'all' : shownList[0] ?? null
    st.current.shownNow = h
    st.current.people?.setHazard(h)
  }, [shownKey, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // Photoreal: Google 3D tiles replace our extruded buildings and the globe surface; zones and pins drape on top.
  useEffect(() => {
    const s = st.current
    const scene = s.viewer?.scene
    if (!scene || !ready) return
    let cancelled = false
    ;(async () => {
      if (photoreal && !s.photo) s.photo = await photorealTiles(scene)
      if (cancelled || scene.isDestroyed()) return
      const on = photoreal && !!s.photo
      if (s.photo) s.photo.show = on
      scene.globe.show = !on
      if (s.bld) s.bld.collection.show = !on
      if (s.homes) s.homes.show = true
      scene.requestRender()
    })()
    return () => { cancelled = true }
  }, [photoreal, ready])

  // Fly mode (WASD, Q/E, drag to look).
  useEffect(() => {
    const s = st.current
    if (!s.viewer) return
    s.fly ??= flyControls(s.viewer)
    if (fly) s.fly.enable()
    else s.fly.disable()
  }, [fly])

  // Bonus model layer: what the model sees in hazard zones (finds), with the 10 picks numbered.
  useEffect(() => {
    const s = st.current
    const viewer = s.viewer
    if (!viewer || !data.finds) return
    if (!s.finds) {
      s.finds = new Cesium.CustomDataSource('finds')
      viewer.dataSources.add(s.finds)
      const COL = { building: '#f472b6', site: '#facc15', park: '#22c55e' }
      data.finds.finds.forEach((f, i) => {
        if (f.ring.length < 3) return
        s.finds.entities.add({
          polygon: {
            hierarchy: Cesium.Cartesian3.fromDegreesArray(f.ring.flat()),
            material: Cesium.Color.fromCssColorString(COL[f.class] ?? '#a78bfa').withAlpha(0.35 + 0.4 * (f.confidence ?? 0.5)),
            classificationType: Cesium.ClassificationType.TERRAIN,
          },
          properties: { findId: `find-${i}` },
        })
      })
      for (const p of data.finds.picks) {
        const xs = p.ring.map((c) => c[0])
        const ys = p.ring.map((c) => c[1])
        s.finds.entities.add({
          position: Cesium.Cartesian3.fromDegrees(xs.reduce((a, b) => a + b, 0) / xs.length, ys.reduce((a, b) => a + b, 0) / ys.length),
          label: {
            text: String(p.n), font: 'bold 16px sans-serif', fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
            pixelOffset: new Cesium.Cartesian2(0, -12),
          },
          properties: { findId: `pick-${p.n}` },
        })
      }
    }
    s.finds.show = !!showFinds
    viewer.scene.requestRender()
  }, [data, showFinds])

  const loadStep = settled ? LOAD_STEPS.length : ready ? 3 : based ? 2 : 1 // the city layers are in before this component mounts
  return (
    <>
      <div ref={container} className="cesium-container" />
      <div className={`veil ${settled ? 'gone' : ''}`} aria-hidden={settled} data-testid="veil">
        <h1>Valparaíso Utopia</h1>
        <p className="veil-tag">Four simulated worlds in different sandboxes redesign the city to survive the Earth's worst case</p>
        <p>{ready ? 'Loading satellite imagery…' : based ? `Raising ${fmt(data.buildings?.rings?.length)} buildings on the terrain…` : 'Laying the base map…'}</p>
        <div className="bar steps"><i style={{ '--p': `${(100 * (loadStep + 0.5)) / LOAD_STEPS.length}%` }} /></div>
        <ol className="veil-steps">
          {LOAD_STEPS.map((name, i) => <li key={name} className={i < loadStep ? 'done' : i === loadStep ? 'now' : ''}>{name}</li>)}
        </ol>
      </div>
    </>
  )
}
