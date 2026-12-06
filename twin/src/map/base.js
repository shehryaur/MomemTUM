import * as Cesium from 'cesium'

// No Cesium ion. With VITE_ARCGIS_KEY: Esri satellite basemap + Esri world terrain.
// Without it: Esri's public World Imagery tiles on the ellipsoid, so the twin always opens.
const ION_TOKEN = import.meta.env.VITE_CESIUM_ION_TOKEN
Cesium.Ion.defaultAccessToken = ION_TOKEN || undefined
export const HAS_PHOTOREAL = !!ION_TOKEN

// Google Photorealistic 3D Tiles through a free Cesium ion token (ion asset 2275207). Null without a token or on error.
export async function photorealTiles(scene) {
  if (!ION_TOKEN) return null
  try {
    const tiles = await Cesium.createGooglePhotorealistic3DTileset(undefined, { maximumScreenSpaceError: 24, preloadWhenHidden: true })
    tiles.show = false
    return scene.primitives.add(tiles)
  } catch (e) {
    console.warn('Photoreal tiles unavailable:', String(e?.message ?? e).split('?')[0])
    return null
  }
}
const ARCGIS_KEY = import.meta.env.VITE_ARCGIS_KEY

export const PUBLIC_IMAGERY = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const TERRAIN_URL = 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer'

// Never let the key reach a log: Cesium's error messages carry the full request URL.
const redact = (e) => String(e?.message ?? e).replaceAll(ARCGIS_KEY || '\u0000', '***')

const publicImagery = () => new Cesium.UrlTemplateImageryProvider({
  url: PUBLIC_IMAGERY,
  maximumLevel: 19,
  credit: 'Esri, Maxar, Earthstar Geographics, and the GIS User Community',
})

// Adds imagery and, when keyed, terrain. Resolves to the terrain provider, or null on the ellipsoid.
// A bad key or no network falls back to the public imagery, so the twin always opens.
export async function baseLayers(viewer) {
  const layers = viewer.imageryLayers
  if (!ARCGIS_KEY) {
    layers.removeAll()
    layers.addImageryProvider(publicImagery())
    return null
  }
  Cesium.ArcGisMapService.defaultAccessToken = ARCGIS_KEY
  let imagery
  try {
    imagery = await Cesium.ArcGisMapServerImageryProvider.fromBasemapType(Cesium.ArcGisBaseMapType.SATELLITE)
  } catch (e) {
    console.warn(`Keyed imagery unavailable, using public imagery: ${redact(e)}`)
    imagery = publicImagery()
  }
  if (viewer.isDestroyed()) return null
  layers.removeAll()
  layers.addImageryProvider(imagery)
  try {
    const terrain = await Cesium.ArcGISTiledElevationTerrainProvider.fromUrl(TERRAIN_URL, { token: ARCGIS_KEY })
    if (viewer.isDestroyed()) return null
    viewer.terrainProvider = terrain
    return terrain
  } catch (e) {
    console.warn(`Terrain unavailable, using the ellipsoid: ${redact(e)}`)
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
