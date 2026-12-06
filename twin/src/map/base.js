import * as Cesium from 'cesium'

// No Cesium ion token by default. VITE_CESIUM_ION_TOKEN only enables the drone Gaussian splats (and,
// if ever wanted, Google photoreal tiles); without it the twin still opens and plays.
const ION_TOKEN = import.meta.env.VITE_CESIUM_ION_TOKEN
Cesium.Ion.defaultAccessToken = ION_TOKEN || undefined
export const HAS_ION_TOKEN = !!ION_TOKEN

// With VITE_ARCGIS_KEY: Esri satellite basemap + Esri world terrain.
// Without it: Esri's public World Imagery tiles on the ellipsoid, so the twin always opens.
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

// Offline fallback: one warped Sentinel-2 tile of the city (public/offline/). It is added
// under the online layer only after that layer fails, so a working basemap is never covered.
let offlineMeta = null
async function offlineImagery() {
  try {
    if (!offlineMeta) {
      const r = await fetch(`${import.meta.env.BASE_URL}offline/imagery.json`)
      if (!r.ok) return null
      offlineMeta = await r.json()
    }
    const m = offlineMeta
    const [west, south, east, north] = m.rectangle
    return new Cesium.SingleTileImageryProvider({
      url: `${import.meta.env.BASE_URL}offline/${m.file}`,
      rectangle: Cesium.Rectangle.fromDegrees(west, south, east, north),
      tileWidth: m.pixels?.[0] ?? 2048,
      tileHeight: m.pixels?.[1] ?? 1429,
      credit: `Sentinel-2 ${m.scene} (${m.date})`,
    })
  } catch (e) {
    console.warn(`Offline imagery unavailable: ${e?.message ?? e}`)
    return null
  }
}

function resetImagery(viewer, imagery) {
  viewer.imageryLayers.removeAll()
  viewer.imageryLayers.addImageryProvider(imagery)
  // If the online layer cannot load a tile (offline demo, blocked network), put the local
  // Sentinel-2 tile underneath so the globe still shows the city.
  let added = false
  imagery.errorEvent.addEventListener(() => {
    if (added || viewer.isDestroyed()) return
    added = true
    offlineImagery().then((offline) => {
      if (offline && !viewer.isDestroyed()) viewer.imageryLayers.addImageryProvider(offline, 0)
    })
  })
}

// Adds imagery and, when keyed, terrain. Resolves to the terrain provider, or null on the ellipsoid.
// A bad key or no network falls back to the public imagery, so the twin always opens.
export async function baseLayers(viewer) {
  if (!ARCGIS_KEY) {
    resetImagery(viewer, publicImagery())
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
  resetImagery(viewer, imagery)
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
      requestAnimationFrame(tick)
    }
    tick()
  })
}
