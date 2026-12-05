// The twin reads only the committed contract files (docs/TWIN-SCHEMA.md).
import blocksUrl from '../data/blocks.geojson?url'
import boundaryUrl from '../../data/boundary/valparaiso_mainland.geojson?url'
import today from '../data/today.json'
import zones from '../data/zones/zones.json'

const zoneImages = import.meta.glob('../data/zones/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
})

export async function loadTwinData() {
  const [blocks, boundary] = await Promise.all([
    fetch(blocksUrl).then((r) => r.json()),
    fetch(boundaryUrl).then((r) => r.json()),
  ])

  const zoneLayers = {}
  for (const [hazard, meta] of Object.entries(zones)) {
    const image = zoneImages[`../data/zones/${hazard}.png`]
    if (image && meta.bounds) zoneLayers[hazard] = { ...meta, image }
  }

  return { blocks, boundary, today, zones: zoneLayers }
}
