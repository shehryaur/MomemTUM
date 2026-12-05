import { useMemo } from 'react'
import DeckGL from '@deck.gl/react'
import { Map } from 'react-map-gl/maplibre'
import { BitmapLayer, GeoJsonLayer, PolygonLayer } from '@deck.gl/layers'
import 'maplibre-gl/dist/maplibre-gl.css'
import { HAZARD_COLORS, KIND_COLORS, withAlpha } from './theme'

const BASEMAP = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'

// Buildings are tens of metres tall; at city zoom that is sub-pixel.
const ELEVATION_SCALE = 8

const INITIAL_VIEW_STATE = {
  longitude: -71.60,
  latitude: -33.07,
  zoom: 11.2,
  pitch: 50,
  bearing: -15,
}

export default function TwinMap({
  data,
  activeHazards,
  visibleKinds,
  selectedId,
  onSelect,
}) {
  const hazardList = useMemo(() => [...activeHazards], [activeHazards])

  const layers = useMemo(() => {
    const out = []

    out.push(
      new GeoJsonLayer({
        id: 'boundary',
        data: data.boundary,
        filled: false,
        stroked: true,
        getLineColor: [148, 163, 184, 200],
        lineWidthMinPixels: 1.5,
        pickable: false,
      }),
    )

    for (const hazard of hazardList) {
      const zone = data.zones[hazard]
      if (!zone) continue
      out.push(
        new BitmapLayer({
          id: `zone-${hazard}`,
          image: zone.image,
          bounds: zone.bounds,
          opacity: 0.55,
          pickable: false,
        }),
      )
    }

    const features = data.blocks.features.filter((f) =>
      visibleKinds.has(f.properties.kind),
    )

    out.push(
      new PolygonLayer({
        id: 'blocks',
        data: features,
        extruded: true,
        elevationScale: ELEVATION_SCALE,
        getPolygon: (f) => f.geometry.coordinates[0],
        getElevation: (f) => f.properties.height_m,
        getFillColor: (f) =>
          withAlpha(KIND_COLORS[f.properties.kind] ?? '#94a3b8', 205),
        getLineColor: (f) => {
          const hit = hazardList.find((h) => f.properties.hazards[h])
          return hit ? withAlpha(HAZARD_COLORS[hit], 255) : [255, 255, 255, 35]
        },
        getLineWidth: (f) =>
          hazardList.some((h) => f.properties.hazards[h]) ? 2 : 1,
        lineWidthUnits: 'pixels',
        lineWidthMinPixels: 1,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 120],
        onClick: (info) => info.object && onSelect(info.object),
        updateTriggers: {
          getLineColor: hazardList,
          getLineWidth: hazardList,
        },
      }),
    )

    if (selectedId) {
      const selected = features.filter((f) => f.id === selectedId)
      if (selected.length) {
        out.push(
          new PolygonLayer({
            id: 'selected',
            data: selected,
            extruded: false,
            stroked: true,
            filled: false,
            getPolygon: (f) => f.geometry.coordinates[0],
            getLineColor: [255, 255, 255, 255],
            getLineWidth: 3,
            lineWidthUnits: 'pixels',
            pickable: false,
          }),
        )
      }
    }

    return out
  }, [data, hazardList, visibleKinds, selectedId, onSelect])

  return (
    <DeckGL
      initialViewState={INITIAL_VIEW_STATE}
      controller
      layers={layers}
      getTooltip={({ object }) =>
        object?.properties
          ? {
              text: `${object.properties.name}\n${object.properties.residents.toLocaleString()} residents · ${object.properties.kind}`,
            }
          : null
      }
    >
      <Map mapStyle={BASEMAP} />
    </DeckGL>
  )
}
