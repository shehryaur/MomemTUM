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
    layers.addImageryProvider(
      await Cesium.ArcGisMapServerImageryProvider.fromBasemapType(Cesium.ArcGisBaseMapType.SATELLITE),
    )
    try {
      viewer.terrainProvider = await Cesium.ArcGISTiledElevationTerrainProvider.fromUrl(
        'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer',
        { token: ARCGIS_KEY },
      )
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

export default function TwinMap({ data, activeHazards, view, showBuildings, earthTurn, onPick }) {
  const container = useRef(null)
  const viewerRef = useRef(null)
  const refs = useRef({})
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick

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
    baseLayers(viewer).catch((e) => console.error('Base layers failed', e))
    viewer.camera.setView(HOME)

    refs.current.buildings = addBuildings(scene, data.buildings)
    Cesium.GeoJsonDataSource.load(data.boundary, {
      stroke: Cesium.Color.fromCssColorString('#f8fafc'), fill: Cesium.Color.TRANSPARENT, strokeWidth: 2, clampToGround: true,
    }).then((s) => viewer.dataSources.add(s))

    refs.current.zones = new Cesium.CustomDataSource('zones')
    refs.current.flood = new Cesium.CustomDataSource('flood')
    refs.current.arcs = new Cesium.CustomDataSource('arcs')
    viewer.dataSources.add(refs.current.zones)
    viewer.dataSources.add(refs.current.flood)
    viewer.dataSources.add(refs.current.arcs)
    refs.current.points = scene.primitives.add(new Cesium.PointPrimitiveCollection())

    for (const p of data.flood.polygons) {
      refs.current.flood.entities.add({
        polygon: {
          hierarchy: Cesium.Cartesian3.fromDegreesArray(p.ring.flat()),
          material: Cesium.Color.fromCssColorString(HAZARD_COLORS[p.hazard] ?? '#3b82f6').withAlpha(0.55),
          classificationType: Cesium.ClassificationType.TERRAIN,
        },
      })
    }

    const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas)
    handler.setInputAction((click) => {
      const picked = scene.pick(click.position)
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
    refs.current.flood.show = activeHazards.has('flood_river') || activeHazards.has('flood_coast')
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

  // Earth's turn: a short camera shake for the quake.
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !earthTurn) return
    let n = 0
    const id = setInterval(() => {
      const d = (n % 2 ? 1 : -1) * 0.0015
      viewer.camera.twistRight(d)
      if (++n > 24) clearInterval(id)
    }, 40)
    return () => clearInterval(id)
  }, [earthTurn])

  return <div ref={container} className="cesium-container" />
}
