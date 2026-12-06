import * as Cesium from 'cesium'

// No Cesium ion. With VITE_ARCGIS_KEY: Esri satellite basemap + Esri world terrain.
// Without it: Esri's public World Imagery tiles on the ellipsoid, so the twin always opens.
Cesium.Ion.defaultAccessToken = undefined
const ARCGIS_KEY = import.meta.env.VITE_ARCGIS_KEY

export const PUBLIC_IMAGERY = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const TERRAIN_URL = 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer'

// Adds imagery and, when keyed, terrain. Resolves to the terrain provider, or null on the ellipsoid.
export async function baseLayers(viewer) {
  const layers = viewer.imageryLayers
  layers.removeAll()
  if (!ARCGIS_KEY) {
    layers.addImageryProvider(new Cesium.UrlTemplateImageryProvider({
      url: PUBLIC_IMAGERY,
      maximumLevel: 19,
      credit: 'Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    }))
    return null
  }
  Cesium.ArcGisMapService.defaultAccessToken = ARCGIS_KEY
  const imagery = await Cesium.ArcGisMapServerImageryProvider.fromBasemapType(Cesium.ArcGisBaseMapType.SATELLITE)
  if (viewer.isDestroyed()) return null
  layers.addImageryProvider(imagery)
  try {
    const terrain = await Cesium.ArcGISTiledElevationTerrainProvider.fromUrl(TERRAIN_URL, { token: ARCGIS_KEY })
    if (viewer.isDestroyed()) return null
    viewer.terrainProvider = terrain
    return terrain
  } catch (e) {
    console.warn('Terrain unavailable, using the ellipsoid', e)
    return null
  }
}

// Render-on-demand: keep asking for frames until every primitive has compiled.
export function renderUntilReady(scene, isReady) {
  return new Promise((resolve) => {
    const tick = () => {
      if (scene.isDestroyed()) return resolve(false)
      if (isReady()) {
        scene.requestRender()
        return resolve(true)
      }
      scene.requestRender()
      setTimeout(tick, 120)
    }
    tick()
  })
}
