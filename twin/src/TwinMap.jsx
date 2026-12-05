import { useEffect, useRef } from 'react'
import * as Cesium from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { HAZARD_COLORS, KIND_COLORS } from './theme'

// CesiumJS twin. No Cesium ion: imagery and terrain come from Esri when a
// key is configured (VITE_ARCGIS_KEY), otherwise OpenStreetMap on a flat
// ellipsoid, so the twin always opens (PLAN §3, G18).
Cesium.Ion.defaultAccessToken = undefined

const ARCGIS_KEY = import.meta.env.VITE_ARCGIS_KEY

const HOME = {
  destination: Cesium.Cartesian3.fromDegrees(-71.615, -33.105, 9000),
  orientation: {
    heading: Cesium.Math.toRadians(20),
    pitch: Cesium.Math.toRadians(-38),
    roll: 0,
  },
}

async function baseLayers(viewer) {
  const layers = viewer.imageryLayers
  layers.removeAll()
  if (ARCGIS_KEY) {
    Cesium.ArcGisMapService.defaultAccessToken = ARCGIS_KEY
    const imagery = await Cesium.ArcGisMapServerImageryProvider.fromBasemapType(
      Cesium.ArcGisBaseMapType.SATELLITE,
    )
    layers.addImageryProvider(imagery)
    try {
      viewer.terrainProvider =
        await Cesium.ArcGISTiledElevationTerrainProvider.fromUrl(
          'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer',
          { token: ARCGIS_KEY },
        )
    } catch (e) {
      console.warn('Terrain unavailable, using the ellipsoid', e)
    }
  } else {
    layers.addImageryProvider(
      new Cesium.OpenStreetMapImageryProvider({
        url: 'https://tile.openstreetmap.org/',
        credit: '© OpenStreetMap contributors',
      }),
    )
  }
}

function hex(color, alpha = 1) {
  return Cesium.Color.fromCssColorString(color ?? '#94a3b8').withAlpha(alpha)
}

export default function TwinMap({
  data,
  activeHazards,
  visibleKinds,
  selectedId,
  onSelect,
}) {
  const container = useRef(null)
  const viewerRef = useRef(null)
  const zoneLayers = useRef({})
  const blockEntities = useRef(new Map())
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  // Create the viewer once.
  useEffect(() => {
    const viewer = new Cesium.Viewer(container.current, {
      baseLayer: false,
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      requestRenderMode: false,
    })
    viewerRef.current = viewer
    const scene = viewer.scene
    scene.globe.enableLighting = true
    scene.globe.depthTestAgainstTerrain = false
    scene.skyAtmosphere.show = true
    scene.fog.enabled = true
    scene.postProcessStages.bloom.enabled = false
    viewer.clock.currentTime = Cesium.JulianDate.fromIso8601('2026-12-05T19:00:00Z')

    baseLayers(viewer).catch((e) => console.error('Base layers failed', e))
    viewer.camera.setView(HOME)

    const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas)
    handler.setInputAction((click) => {
      const picked = scene.pick(click.position)
      const feature = picked?.id?.properties?.feature?.getValue?.()
      if (feature) onSelectRef.current(feature)
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK)

    return () => {
      handler.destroy()
      viewer.destroy()
      viewerRef.current = null
    }
  }, [])

  // Boundary outline.
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !data?.boundary) return
    let source
    Cesium.GeoJsonDataSource.load(data.boundary, {
      stroke: Cesium.Color.fromCssColorString('#cbd5e1'),
      fill: Cesium.Color.TRANSPARENT,
      strokeWidth: 2,
      clampToGround: true,
    }).then((s) => {
      source = s
      viewer.dataSources.add(s)
    })
    return () => source && viewer?.dataSources.remove(source, true)
  }, [data])

  // Hazard zones: one draped image layer per hazard, toggled on and off.
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !data?.zones) return
    for (const [hazard, zone] of Object.entries(data.zones)) {
      let layer = zoneLayers.current[hazard]
      if (!layer && zone.bounds) {
        const [w, s, e, n] = zone.bounds
        layer = viewer.imageryLayers.addImageryProvider(
          new Cesium.SingleTileImageryProvider({
            url: zone.image,
            rectangle: Cesium.Rectangle.fromDegrees(w, s, e, n),
            tileWidth: 512,
            tileHeight: 512,
          }),
        )
        layer.alpha = 0.55
        zoneLayers.current[hazard] = layer
      }
      if (layer) layer.show = activeHazards.has(hazard)
    }
  }, [data, activeHazards])

  // Plan blocks, extruded and coloured by kind; outlined in a hazard colour
  // when they sit inside an active hazard zone.
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !data?.blocks) return
    const entities = blockEntities.current
    for (const e of entities.values()) viewer.entities.remove(e)
    entities.clear()

    const hazardList = [...activeHazards]
    for (const f of data.blocks.features) {
      if (!visibleKinds.has(f.properties.kind)) continue
      const ring = f.geometry?.coordinates?.[0]
      if (!ring) continue
      const hit = hazardList.find((h) => f.properties.hazards?.[h])
      const selected = f.id === selectedId
      const entity = viewer.entities.add({
        polygon: {
          hierarchy: Cesium.Cartesian3.fromDegreesArray(ring.flat()),
          height: 0,
          extrudedHeight: Math.max(3, f.properties.height_m ?? 10),
          material: hex(KIND_COLORS[f.properties.kind], selected ? 1 : 0.85),
          outline: true,
          outlineColor: selected
            ? Cesium.Color.WHITE
            : hit
              ? hex(HAZARD_COLORS[hit])
              : Cesium.Color.WHITE.withAlpha(0.15),
        },
        properties: { feature: f },
      })
      entities.set(f.id, entity)
    }
  }, [data, activeHazards, visibleKinds, selectedId])

  return <div ref={container} className="cesium-container" />
}
