import * as Cesium from 'cesium'

// A hazard zone as one shader sheet draped on the ground: the zone's shapes are painted into a small mask texture
// (north up, over their padded bounding box) and a material animates inside it. One sheet instead of a flat colour
// per tile or polygon, so an effect reads as fire, mud or water on the land, not as squares.
const MASK_MAX_PX = 2048

// shapes: [{ ring: [[lon, lat], ...], value: 0..1 }]. pxPerDeg sets the detail, padDeg the empty margin,
// growPx thickens every shape by that many pixels so thin shapes survive from far away.
export function paintMask(doc, shapes, { pxPerDeg, padDeg, growPx = 0 }) {
  const lons = shapes.flatMap((s) => s.ring.map((p) => p[0]))
  const lats = shapes.flatMap((s) => s.ring.map((p) => p[1]))
  const box = { west: Math.min(...lons) - padDeg, east: Math.max(...lons) + padDeg, south: Math.min(...lats) - padDeg, north: Math.max(...lats) + padDeg }
  const scale = Math.min(pxPerDeg, MASK_MAX_PX / (box.east - box.west), MASK_MAX_PX / (box.north - box.south))
  const canvas = doc.createElement('canvas')
  canvas.width = Math.ceil((box.east - box.west) * scale)
  canvas.height = Math.ceil((box.north - box.south) * scale)
  const g = canvas.getContext('2d')
  g.fillStyle = '#000'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.lineWidth = growPx * 2
  g.lineJoin = 'round'
  for (const s of shapes) {
    const v = Math.round(255 * Math.min(1, Math.max(0, s.value)))
    g.fillStyle = g.strokeStyle = `rgb(${v}, ${v}, ${v})`
    g.beginPath()
    s.ring.forEach(([lon, lat], i) => {
      const x = (lon - box.west) * scale
      const y = (box.north - lat) * scale
      if (i) g.lineTo(x, y); else g.moveTo(x, y)
    })
    g.closePath()
    g.fill()
    if (growPx) g.stroke()
  }
  return { canvas, box }
}

// The material's `st` runs west to east (s) and south to north (t) over the box.
export function drapeSheet(scene, box, material) {
  return scene.primitives.add(new Cesium.GroundPrimitive({
    geometryInstances: new Cesium.GeometryInstance({
      geometry: new Cesium.RectangleGeometry({
        rectangle: Cesium.Rectangle.fromDegrees(box.west, box.south, box.east, box.north),
        vertexFormat: Cesium.MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat,
      }),
    }),
    appearance: new Cesium.MaterialAppearance({
      material, translucent: true, closed: false, faceForward: true, flat: true, // unlit: the effect is its own light
      materialSupport: Cesium.MaterialAppearance.MaterialSupport.TEXTURED,
    }),
    classificationType: Cesium.ClassificationType.BOTH, // drapes on terrain and on photoreal 3D tiles
    asynchronous: false,
    allowPicking: false,
  }))
}
