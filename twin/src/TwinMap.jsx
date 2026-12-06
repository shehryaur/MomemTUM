import { useEffect, useRef } from 'react'
import * as Cesium from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { HAZARD_COLORS } from './theme'

// CesiumJS twin on receipted layers. No Cesium ion: Esri imagery + terrain when VITE_ARCGIS_KEY is set,
// otherwise OpenStreetMap on the ellipsoid, so the twin always opens (PLAN §3).
Cesium.Ion.defaultAccessToken = undefined
const ARCGIS_KEY = import.meta.env.VITE_ARCGIS_KEY

const HOME = {
  destination: Cesium.Cartesian3.fromDegrees(-71.64, -33.13, 7500),
  orientation: { heading: Cesium.Math.toRadians(25), pitch: Cesium.Math.toRadians(-35), roll: 0 },
}

const SAFE = Cesium.Color.fromCssColorString('#7dd3fc')
const MOVED = Cesium.Color.fromCssColorString('#4ade80')
const DANGER = Cesium.Color.fromCssColorString('#f43f5e')

async function baseLayers(viewer) {
  const layers = viewer.imageryLayers
  layers.removeAll()
  if (ARCGIS_KEY) {
    Cesium.ArcGisMapService.defaultAccessToken = ARCGIS_KEY
    const imagery = await Cesium.ArcGisMapServerImageryProvider.fromBasemapType(Cesium.ArcGisBaseMapType.SATELLITE)
    if (viewer.isDestroyed()) return
    layers.addImageryProvider(imagery)
    try {
      const terrain = await Cesium.ArcGISTiledElevationTerrainProvider.fromUrl(
        'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer',
        { token: ARCGIS_KEY },
      )
      if (!viewer.isDestroyed()) viewer.terrainProvider = terrain
    } catch (e) {
      console.warn('Terrain unavailable, using the ellipsoid', e)
    }
  } else {
    layers.addImageryProvider(
      new Cesium.OpenStreetMapImageryProvider({ url: 'https://tile.openstreetmap.org/', credit: '© OpenStreetMap contributors' }),
    )
  }
}

// Buildings as batched, extruded polygon primitives (117k footprints).
function addBuildings(scene, b) {
  const [ox, oy] = b.origin
  const k = 1 / b.scale
  const collection = new Cesium.PrimitiveCollection()
  const BATCH = 6000
  for (let start = 0; start < b.rings.length; start += BATCH) {
    const instances = []
    for (let i = start; i < Math.min(start + BATCH, b.rings.length); i++) {
      const r = b.rings[i]
      const pts = []
      for (let j = 0; j < r.length; j += 2) pts.push(ox + r[j] * k, oy + r[j + 1] * k)
      if (pts.length < 6) continue
      instances.push(new Cesium.GeometryInstance({
        geometry: new Cesium.PolygonGeometry({
          polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(pts)),
          extrudedHeight: b.h[i],
          height: 0,
          vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT,
        }),
        attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(Cesium.Color.fromCssColorString('#e2e8f0').withAlpha(0.9)) },
      }))
    }
    collection.add(new Cesium.Primitive({
      geometryInstances: instances,
      appearance: new Cesium.PerInstanceColorAppearance({ translucent: false, closed: true }),
      asynchronous: true,
      releaseGeometryInstances: true,
    }))
  }
  scene.primitives.add(collection)
  return collection
}

export default function TwinMap({ data, activeHazards, view, showBuildings, earthTurn, onPick, homeTick, fireKey, showFinds, onPickFind }) {
  const container = useRef(null)
  const viewerRef = useRef(null)
  const refs = useRef({})
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const onPickFindRef = useRef(onPickFind)
  onPickFindRef.current = onPickFind

  // Viewer, base layers, buildings, boundary: once.
  useEffect(() => {
    const viewer = new Cesium.Viewer(container.current, {
      baseLayer: false, animation: false, timeline: false, baseLayerPicker: false, geocoder: false,
      homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
      infoBox: false, selectionIndicator: false,
    })
    viewerRef.current = viewer
    const scene = viewer.scene
    scene.globe.enableLighting = true
    scene.skyAtmosphere.show = true
    scene.fog.enabled = true
    viewer.clock.currentTime = Cesium.JulianDate.fromIso8601('2026-12-05T19:30:00Z')
    viewer.clock.shouldAnimate = true // particles and the water material update with the clock
    viewer.clock.multiplier = 1
    baseLayers(viewer).catch((e) => console.error('Base layers failed', e))
    viewer.camera.setView(HOME)

    refs.current.buildings = addBuildings(scene, data.buildings)
    Cesium.GeoJsonDataSource.load(data.boundary, {
      stroke: Cesium.Color.fromCssColorString('#f8fafc'), fill: Cesium.Color.TRANSPARENT, strokeWidth: 2, clampToGround: true,
    }).then((s) => { if (!viewer.isDestroyed()) viewer.dataSources.add(s) })

    refs.current.zones = new Cesium.CustomDataSource('zones')
    refs.current.flood = new Cesium.CustomDataSource('flood')
    refs.current.arcs = new Cesium.CustomDataSource('arcs')
    viewer.dataSources.add(refs.current.zones)
    viewer.dataSources.add(refs.current.flood)
    viewer.dataSources.add(refs.current.arcs)
    refs.current.points = scene.primitives.add(new Cesium.PointPrimitiveCollection())

    // Worst-case flood extents as an animated water surface draped on the ground
    // (extent from PangeAI; surface_m is kept in the layer for the click card).
    const water = new Cesium.GroundPrimitive({
      geometryInstances: data.flood.polygons.map((p) => new Cesium.GeometryInstance({
        geometry: new Cesium.PolygonGeometry({
          polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(p.ring.flat())),
        }),
      })),
      appearance: new Cesium.EllipsoidSurfaceAppearance({
        aboveGround: false,
        material: new Cesium.Material({
          fabric: {
            type: 'Water',
            uniforms: {
              baseWaterColor: Cesium.Color.fromCssColorString('#2b8be0').withAlpha(0.95),
              normalMap: Cesium.buildModuleUrl('Assets/Textures/waterNormals.jpg'),
              frequency: 1200.0, animationSpeed: 0.02, amplitude: 4.0, specularIntensity: 0.6,
            },
          },
        }),
      }),
      classificationType: Cesium.ClassificationType.TERRAIN,
    })
    refs.current.water = scene.primitives.add(water)

    const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas)
    handler.setInputAction((click) => {
      const picked = scene.pick(click.position)
      const find = picked?.id?.properties?.find?.getValue?.()
      if (find) { onPickFindRef.current?.(find); return }
      const tile = picked?.id?.properties?.tile?.getValue?.()
      if (tile) onPickRef.current(tile)
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK)
    return () => {
      handler.destroy()
      viewer.destroy()
      viewerRef.current = null
    }
  }, [data])

  useEffect(() => {
    if (refs.current.buildings) refs.current.buildings.show = showBuildings
  }, [showBuildings])

  // Hazard zones per tile (receipted zone_share), flood water toggle.
  useEffect(() => {
    const zones = refs.current.zones
    if (!zones) return
    zones.entities.removeAll()
    const shown = [...activeHazards].filter((h) => h !== 'flood_river' && h !== 'flood_coast')
    for (const t of data.tiles) {
      if (t.kind !== 'source') continue
      let best = null
      for (const h of shown) {
        const share = t.in_zone?.[h]?.share ?? 0
        if (share > 0 && (!best || share > best.share)) best = { h, share }
      }
      if (!best) continue
      zones.entities.add({
        polygon: {
          hierarchy: Cesium.Cartesian3.fromDegreesArray(t.ring.flat()),
          material: Cesium.Color.fromCssColorString(HAZARD_COLORS[best.h]).withAlpha(0.15 + 0.45 * best.share * (earthTurn ? 1.4 : 1)),
          classificationType: Cesium.ClassificationType.TERRAIN,
        },
        properties: { tile: t },
      })
    }
    const floodOn = activeHazards.has('flood_river') || activeHazards.has('flood_coast')
    if (refs.current.water) refs.current.water.show = floodOn
    // flood extents are small in Valparaíso (102 + 316 people): fly to them the first time they're switched on
    const viewer = viewerRef.current
    if (floodOn && !refs.current.flewToFlood && viewer && !earthTurn) {
      refs.current.flewToFlood = true
      const xs = data.flood.polygons.flatMap((p) => p.ring.map((c) => c[0]))
      const ys = data.flood.polygons.flatMap((p) => p.ring.map((c) => c[1]))
      viewer.camera.flyTo({ destination: Cesium.Rectangle.fromDegrees(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)), duration: 2.5 })
    }
  }, [data, activeHazards, earthTurn])

  // People dots (source tiles only) and move arcs for the selected plan.
  useEffect(() => {
    const points = refs.current.points
    const arcs = refs.current.arcs
    if (!points || !arcs) return
    points.removeAll()
    arcs.entities.removeAll()
    const vacated = new Set(view?.vacated ?? [])
    const hazards = [...activeHazards]
    const inDanger = (tileId) => {
      const t = data.tileById[tileId]
      return hazards.some((h) => (t?.in_zone?.[h]?.residents ?? 0) > 0)
    }
    for (const [lon, lat, tileId] of data.people.dots) {
      if (vacated.has(tileId)) continue
      const danger = inDanger(tileId)
      points.add({
        position: Cesium.Cartesian3.fromDegrees(lon, lat, 30),
        pixelSize: danger ? (earthTurn ? 7 : 5) : 4,
        color: danger ? DANGER : SAFE,
        outlineColor: Cesium.Color.BLACK.withAlpha(0.4),
        outlineWidth: 1,
        disableDepthTestDistance: Number.POSITIVE_INFINITY, // dots sit at 30 m; never hide them under hills
      })
    }
    // Arrivals: dots at destination tiles, one per ~dot_residents moved, plus arcs from origin.
    const per = data.people.dot_residents
    for (const [from, to, people] of view?.flows ?? []) {
      const a = data.tileById[from]?.centroid
      const b = data.tileById[to]?.centroid
      if (!a || !b) continue
      const n = Math.max(1, Math.round(people / per))
      for (let i = 0; i < n; i++) {
        const j = (i * 0.61803) % 1
        points.add({
          position: Cesium.Cartesian3.fromDegrees(b[0] + (j - 0.5) * 0.004, b[1] + (((i * 0.3819) % 1) - 0.5) * 0.004, 30),
          pixelSize: 4, color: MOVED,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        })
      }
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      arcs.entities.add({
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArrayHeights([a[0], a[1], 60, mid[0], mid[1], 400, b[0], b[1], 60]),
          width: 2,
          material: new Cesium.PolylineGlowMaterialProperty({ glowPower: 0.25, color: MOVED.withAlpha(0.8) }),
          arcType: Cesium.ArcType.NONE,
        },
      })
    }
  }, [data, view, activeHazards, earthTurn])

  // Fire, keyed on the sequence (fireKey from App), not on object identity, so re-renders can't tear it down.
  // 1) glowing, pulsing patches clamped to the ground (follow terrain automatically: always visible)
  // 2) particle plumes added after the camera arrives, at the loaded terrain height + 20 m
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    const scene = viewer.scene
    const clear = () => {
      for (const ps of refs.current.fires ?? []) if (!scene.isDestroyed()) scene.primitives.remove(ps)
      refs.current.fires = []
      if (refs.current.fireSrc) refs.current.fireSrc.entities.removeAll()
    }
    clear()
    if (!fireKey) return clear
    if (!refs.current.fireSrc) {
      refs.current.fireSrc = new Cesium.CustomDataSource('fire')
      viewer.dataSources.add(refs.current.fireSrc)
    }
    const vacated = new Set(view?.vacated ?? [])
    const burning = data.tiles
      .filter((t) => t.kind === 'source' && !vacated.has(t.id) && (t.in_zone?.wildfire?.residents ?? 0) > 0)
      .sort((a, b) => (b.in_zone.wildfire.residents ?? 0) - (a.in_zone.wildfire.residents ?? 0))
      .slice(0, 40)
    const t0 = performance.now()
    for (const t of burning) {
      const r = 120 + Math.min(260, (t.in_zone.wildfire.residents ?? 0) / 15)
      refs.current.fireSrc.entities.add({
        position: Cesium.Cartesian3.fromDegrees(t.centroid[0], t.centroid[1]),
        ellipse: {
          semiMajorAxis: r, semiMinorAxis: r,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          material: new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(() => {
            const k = 0.55 + 0.35 * Math.sin((performance.now() - t0) / 180 + t.centroid[0] * 1000)
            return Cesium.Color.fromCssColorString('#ff5a1f').withAlpha(k)
          }, false)),
        },
      })
    }
    console.count('fire patches added')
    if (!burning[0]) return clear
    let cancelled = false
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 32
    const g = canvas.getContext('2d')
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16)
    grad.addColorStop(0, 'rgba(255,240,180,1)')
    grad.addColorStop(0.4, 'rgba(255,120,30,0.85)')
    grad.addColorStop(1, 'rgba(120,20,0,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 32, 32)
    const addPlumes = () => {
      if (cancelled || viewer.isDestroyed()) return
      for (const t of burning) {
        const ground = scene.globe.getHeight(Cesium.Cartographic.fromDegrees(t.centroid[0], t.centroid[1])) ?? 0
        const pos = Cesium.Cartesian3.fromDegrees(t.centroid[0], t.centroid[1], ground + 20)
        refs.current.fires.push(scene.primitives.add(new Cesium.ParticleSystem({
          image: canvas,
          startColor: Cesium.Color.ORANGE.withAlpha(0.95),
          endColor: Cesium.Color.DARKGRAY.withAlpha(0.0),
          startScale: 2.0, endScale: 8.0, sizeInMeters: true,
          minimumParticleLife: 1.5, maximumParticleLife: 3.5,
          minimumSpeed: 25.0, maximumSpeed: 60.0,
          imageSize: new Cesium.Cartesian2(120, 120),
          emissionRate: 40.0,
          emitter: new Cesium.ConeEmitter(Cesium.Math.toRadians(25.0)),
          modelMatrix: Cesium.Transforms.eastNorthUpToFixedFrame(pos),
          lifetime: 60.0, loop: true,
        })))
      }
      console.count('fire plumes added')
    }
    const [lon, lat] = burning[0].centroid
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon - 0.004, lat - 0.016, 1500),
      orientation: { heading: Cesium.Math.toRadians(10), pitch: Cesium.Math.toRadians(-28), roll: 0 },
      duration: 2.0,
      complete: () => setTimeout(addPlumes, 600), // terrain under the view is loaded by now
    })
    return () => { cancelled = true; clear() }
  }, [fireKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Bonus model layer: what the model sees in hazard zones (finds), with the 10 picks numbered.
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !data.finds) return
    if (!refs.current.finds) {
      refs.current.finds = new Cesium.CustomDataSource('finds')
      viewer.dataSources.add(refs.current.finds)
      const COL = { building: '#f472b6', site: '#facc15', park: '#22c55e' }
      for (const f of data.finds.finds) {
        if (f.ring.length < 3) continue
        refs.current.finds.entities.add({
          polygon: {
            hierarchy: Cesium.Cartesian3.fromDegreesArray(f.ring.flat()),
            material: Cesium.Color.fromCssColorString(COL[f.class] ?? '#a78bfa').withAlpha(0.35 + 0.4 * (f.confidence ?? 0.5)),
            classificationType: Cesium.ClassificationType.TERRAIN,
          },
          properties: { find: f },
        })
      }
      for (const p of data.finds.picks) {
        const xs = p.ring.map((c) => c[0])
        const ys = p.ring.map((c) => c[1])
        refs.current.finds.entities.add({
          position: Cesium.Cartesian3.fromDegrees(xs.reduce((a, b) => a + b, 0) / xs.length, ys.reduce((a, b) => a + b, 0) / ys.length),
          label: {
            text: String(p.n), font: 'bold 16px sans-serif', fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
            pixelOffset: new Cesium.Cartesian2(0, -12),
          },
          properties: { find: { ...p, pick: true } },
        })
      }
    }
    refs.current.finds.show = !!showFinds
  }, [data, showFinds])

  // Home: back to the city view.
  useEffect(() => {
    const viewer = viewerRef.current
    if (viewer && homeTick) viewer.camera.flyTo({ ...HOME, duration: 1.5 })
  }, [homeTick])

  // Earth's turn: a short camera shake for the quake.
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !earthTurn) return
    let n = 0
    const id = setInterval(() => {
      const d = (n % 2 ? 1 : -1) * (40 - n)
      viewer.camera.moveRight(d)
      viewer.camera.moveUp(d * 0.4)
      if (++n > 36) clearInterval(id)
    }, 45)
    return () => clearInterval(id)
  }, [earthTurn])

  return <div ref={container} className="cesium-container" />
}
