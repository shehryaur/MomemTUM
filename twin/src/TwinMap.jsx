import { useEffect, useMemo, useRef, useState } from 'react'
import * as Cesium from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { HAZARD_COLORS, fmt } from './theme'
import { baseLayers, renderUntilReady } from './map/base'
import { decodeBuildings, sampleGround, addBuildings, tintBuildings, hideBuildings } from './map/buildings'
import { zoneLayer, buildingLevels, zonePoints, tileMask, combineLevels } from './map/hazards'
import { addNewHomes, tileGround } from './map/plan'
import { addMarkers, addLandUse, FOREST, FOREST_PICKED } from './map/markers'
import { HOME, flyHome, flyToPoints, flyControls, wait } from './map/camera'
import { addCitySplats } from './map/splats3d'
import { addEarthFx } from './map/earth'

const EARTH_STAGE_MS = 900 // how long each hazard holds before the next one
const EARTH_FX_MS = EARTH_STAGE_MS // the effect's intro lasts as long as its stage

const MOVED = Cesium.Color.fromCssColorString('#4ade80')
const MOVABLE = ['flood_coast', 'flood_river', 'landslide', 'wildfire']
const LOAD_STEPS = ['City layers', 'Base map', 'Buildings', 'Satellite imagery']

const flowTo = (f) => (Array.isArray(f) ? f[1] : f.to)
const flowFrom = (f) => (Array.isArray(f) ? f[0] : f.from)

// Hazard shown: tour / Earth's turn / __twin.hazard override, else the `hazard` prop,
// else none. One hazard at a time; 'all' = every movable worst case at once.
export default function TwinMap({
  data, hazard, allWorst = false, view, projects, earthTurn, onPick, onEarthTurnDone,
  tourTick, fly = false, showFinds, showMoves = false, onViewer,
}) {
  const container = useRef(null)
  const st = useRef({})
  const cb = useRef({})
  cb.current = { onPick, onEarthTurnDone, onViewer }
  const [based, setBased] = useState(false) // base map layers are in
  const [ready, setReady] = useState(false)
  const [settled, setSettled] = useState(false) // ready and imagery under the camera loaded (capped wait)
  const [override, setOverride] = useState(undefined)
  const [picked, setPicked] = useState(null)

  const fallback = allWorst ? 'all' : hazard ?? null
  const shown = override !== undefined ? override : fallback
  const shownList = shown === 'all' ? MOVABLE : shown ? [shown] : []
  const shownKey = shownList.join(',')
  const list = projects ?? []
  const projKey = list.length ? `${list.length}:${list[0].id}:${list[list.length - 1].id}` : ''

  // Plan view (Utopia or a simulation step) vs today. A step carries vacated/placed/flows;
  // the Utopia view from runs.json has no home geometry, so its placed list comes from plan.json.
  const utopia = !!view
  const plan = useMemo(() => (view
    ? { vacated: view.vacated ?? [], placed: view.placed ?? data.plan?.placed ?? [], flows: view.flows ?? [] }
    : data.plan ?? null), [view, data.plan])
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
      // lift the veil once the map under the camera is in (at most 4 s); buildings stream in behind it
      ;(async () => {
        const t0 = performance.now()
        while (alive && !scene.globe.tilesLoaded && performance.now() - t0 < 4000) {
          scene.requestRender()
          await wait(150)
        }
        if (alive) setSettled(true)
      })()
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
      planCounts: () => ({ vacated: s.vacCount ?? 0, placed: s.placedCount ?? 0 }),
      hazard: (name) => setOverride(name ?? null),
      picked: () => s.picked,
      citySplats: () => (s.citySplats ??= addCitySplats(viewer)), // test hook: __twin.citySplats().show('shot12')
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
      for (const h of shownList) if (!(h in s.levels)) s.levels[h] = buildingLevels(h, data, s.fp)
      const { levels, which } = combineLevels(shownList.map((h) => s.levels[h]))
      renderUntilReady(scene, () => cancelled || s.bld.ready()).then(() => {
        if (cancelled || scene.isDestroyed() || !s.bld.ready()) return
        const colours = shownList.map((h) => HAZARD_COLORS[h])
        if (s.tintColours !== colours.join()) tintBuildings(s.bld, null, null, []) // same levels, new colours: start from the base colour
        s.tintColours = colours.join()
        tintBuildings(s.bld, levels, which, colours)
        scene.requestRender()
      })
    }
    scene.requestRender()
    return () => { cancelled = true }
  }, [data, shownKey, ready, utopia]) // eslint-disable-line react-hooks/exhaustive-deps

  // A hazard chosen in the UI wins over any override; the camera goes to its hero spot (a real place from the layers).
  useEffect(() => {
    setOverride(undefined)
    const s = st.current
    const viewer = s.viewer
    if (!viewer || !hazard) return
    s.fx ??= addEarthFx(viewer, data)
    const focus = s.fx.focus(hazard, s.fp)
    if (focus) flyToPoints(viewer, focus.points, { duration: 2.2, ...focus.opts })
    else if (hazard === 'flood_coast' || hazard === 'flood_river') flyToPoints(viewer, zonePoints(hazard, data), { duration: 2.5 })
  }, [hazard, allWorst, data])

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
    s.vacCount = vacated.length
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

  // Plan view: new homes on the placed destination tiles.
  useEffect(() => {
    const s = st.current
    const scene = s.viewer?.scene
    s.placedCount = placed.length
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
        await flyToPoints(viewer, pts, { heading: heading + 70, pitch, duration: 8 })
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

  // Earth's turn: each worst case in its own zone with its 3D effect, then all of them at once over the city;
  // then onEarthTurnDone. Kept brief so the whole turn stays under the e2e's 12 s banner wait.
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
        // fly to the hazard's hero spot (a real place from the layers), close enough for the effect to read
        const focus = s.fx.focus(h, s.fp)
        await flyToPoints(viewer, focus?.points ?? zonePoints(h, data), { duration: 1, ...focus?.opts })
        if (!live()) return
        s.fx.clear() // one hazard on screen at a time
        s.fx.play(h, fxOpts(h))
        await wait(EARTH_STAGE_MS)
      }
      if (!live()) return
      setOverride('all')
      s.fx.clear()
      for (const h of MOVABLE) s.fx.play(h, { ...fxOpts(h), finale: true })
      s.fx.play('heat', { ms: 900 }) // the finale's city-wide haze; the quake would fight the camera flight home
      await flyHome(viewer, 1)
      if (!live()) return
      s.fx.clear() // the worst-case layers stay on; the effects do not
      cb.current.onEarthTurnDone?.()
    })().finally(() => { if (!live()) s.fx?.clear() })
  }, [earthTurn, data])

  // Free the Earth's turn effects with the map (or when the layers are reloaded).
  useEffect(() => () => { st.current.fx?.destroy(); st.current.fx = null }, [data])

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
