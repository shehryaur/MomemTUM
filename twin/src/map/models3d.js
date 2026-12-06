import * as Cesium from 'cesium'

// Small procedural 3D objects, drawn as ONE batched Primitive per layer. Every vertex sits on its object's
// anchor point and carries a local offset in metres; the vertex shader adds offset x scale, where scale grows
// with distance so an object never gets smaller than `minPx` pixels. Light is baked into the vertex colours.

const SUN = norm([-0.45, 0.4, 0.8])
function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const rgb = (css) => {
  const c = Cesium.Color.fromCssColorString(css)
  return [c.red, c.green, c.blue]
}
const mul = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)]

export function mesh() {
  return { p: [], c: [] }
}

// One triangle; its normal is turned away from `centre`, so winding never matters.
function tri(m, a, b, c, col, centre) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  let n = norm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]])
  const mid = [(a[0] + b[0] + c[0]) / 3 - centre[0], (a[1] + b[1] + c[1]) / 3 - centre[1], (a[2] + b[2] + c[2]) / 3 - centre[2]]
  if (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] < 0) n = [-n[0], -n[1], -n[2]]
  const k = 0.58 + 0.42 * Math.max(0, n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2])
  const s = mul(col, k)
  m.p.push(...a, ...b, ...c)
  m.c.push(...s, ...s, ...s)
}
function quad(m, a, b, c, d, col, centre) {
  tri(m, a, b, c, col, centre)
  tri(m, a, c, d, col, centre)
}

// Box standing on z0, centred on (cx, cy), turned by `rot` radians about the vertical.
export function box(m, cx, cy, z0, sx, sy, sz, col, rot = 0) {
  const cs = Math.cos(rot)
  const sn = Math.sin(rot)
  const at = (x, y, z) => [cx + x * cs - y * sn, cy + x * sn + y * cs, z0 + z]
  const [x, y] = [sx / 2, sy / 2]
  const v = [at(-x, -y, 0), at(x, -y, 0), at(x, y, 0), at(-x, y, 0), at(-x, -y, sz), at(x, -y, sz), at(x, y, sz), at(-x, y, sz)]
  const ctr = [cx, cy, z0 + sz / 2]
  for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) quad(m, v[f[0]], v[f[1]], v[f[2]], v[f[3]], col, ctr)
}

// Frustum (or cone when rTop is 0) with a flat top.
export function cyl(m, cx, cy, z0, r, h, col, sides = 6, rTop = r) {
  const ctr = [cx, cy, z0 + h / 2]
  for (let k = 0; k < sides; k++) {
    const a0 = (k * 2 * Math.PI) / sides
    const a1 = ((k + 1) * 2 * Math.PI) / sides
    const b0 = [cx + r * Math.cos(a0), cy + r * Math.sin(a0), z0]
    const b1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1), z0]
    const t0 = [cx + rTop * Math.cos(a0), cy + rTop * Math.sin(a0), z0 + h]
    const t1 = [cx + rTop * Math.cos(a1), cy + rTop * Math.sin(a1), z0 + h]
    if (rTop > 0) {
      quad(m, b0, b1, t1, t0, col, ctr)
      tri(m, t0, t1, [cx, cy, z0 + h], col, [cx, cy, z0])
    } else tri(m, b0, b1, [cx, cy, z0 + h], col, ctr)
  }
}

// Pitched roof, ridge along x, sitting on z0.
function gable(m, cx, cy, z0, sx, sy, h, col) {
  const [x, y] = [sx / 2, sy / 2]
  const ctr = [cx, cy, z0]
  const a = [cx - x, cy - y, z0]; const b = [cx + x, cy - y, z0]; const c = [cx + x, cy + y, z0]; const d = [cx - x, cy + y, z0]
  const r0 = [cx - x, cy, z0 + h]; const r1 = [cx + x, cy, z0 + h]
  quad(m, a, b, r1, r0, col, ctr)
  quad(m, d, c, r1, r0, col, ctr)
  tri(m, a, d, r0, col, [cx, cy, z0])
  tri(m, b, c, r1, col, [cx, cy, z0])
}

// Valparaíso house: corrugated walls and roof drawn as alternating light and dark strips.
export function house(m, cx, cy, z0, w, d, h, wall, roof, strips = 6) {
  const sw = w / strips
  for (let k = 0; k < strips; k++) {
    const x = cx - w / 2 + sw * (k + 0.5)
    const shade = k % 2 ? 0.86 : 1
    box(m, x, cy, z0, sw, d, h, mul(wall, shade))
    gable(m, x, cy, z0 + h, sw, d * 1.15, h * 0.55, mul(roof, k % 2 ? 1 : 0.84))
  }
  box(m, cx - w * 0.2, cy - d / 2 - 0.05, z0, w * 0.16, 0.12, h * 0.6, rgb('#5b4636')) // door
  box(m, cx + w * 0.2, cy - d / 2 - 0.05, z0 + h * 0.4, w * 0.2, 0.12, h * 0.3, rgb('#e0f2fe')) // window
}

export function tree(m, cx, cy, z0, h, leaf) {
  cyl(m, cx, cy, z0, h * 0.06, h * 0.4, rgb('#6b4f35'), 5)
  cyl(m, cx, cy, z0 + h * 0.3, h * 0.3, h * 0.3, leaf, 6, h * 0.36)
  cyl(m, cx, cy, z0 + h * 0.6, h * 0.36, h * 0.4, mul(leaf, 1.12), 6, 0)
}

export { rgb, mul }

const VS = (o) => `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec3 localOff;
in vec3 vcol;
in float batchId;
out vec4 v_color;
void main() {
  vec4 p = czm_computePosition();
  vec4 tw = czm_batchTable_tweak(batchId);
  vec4 tint = czm_batchTable_color(batchId);
  vec4 a = czm_modelViewRelativeToEye * p;
  a.xyz += czm_normal * tw.xyz;
  float d = max(length(a.xyz), 1.0);
  float s = max(${o.base.toFixed(2)}, czm_metersPerPixel(a) * ${(o.minPx / o.ref).toFixed(4)}) * tw.w;
  vec3 pe = a.xyz + (czm_normal * localOff) * s;
  pe *= 1.0 - min(0.35, ${o.bias.toFixed(1)} / d); // drawn a little nearer, so roofs and terrain bumps don't hide it
  v_color = vec4(vcol * tint.rgb, 1.0);
  gl_Position = czm_projection * vec4(pe, 1.0);
}`
const FS = `
in vec4 v_color;
void main() {
  out_FragColor = v_color;
}`

// items: [{ id, pos: Cartesian3, mesh, tint?: Cesium.Color }]. Returns the primitive plus setters that are safe to
// call before it is ready (they are applied on the next frame).
export function addScaledBatch(scene, parent, items, { ref = 10, minPx = 16, base = 1, bias = 60, allowPicking = true } = {}) {
  const n = items.length
  const tweak = new Float32Array(n * 4)
  const tints = new Uint8Array(n * 4)
  const dirty = new Uint8Array(n)
  const queue = []
  const enu = new Cesium.Matrix4()
  const instances = items.map((it, i) => {
    const { p, c } = it.mesh
    const count = p.length / 3
    Cesium.Transforms.eastNorthUpToFixedFrame(it.pos, undefined, enu)
    const pos = new Float64Array(p.length)
    const off = new Float32Array(p.length)
    for (let k = 0; k < p.length; k += 3) {
      pos[k] = it.pos.x; pos[k + 1] = it.pos.y; pos[k + 2] = it.pos.z
      off[k] = enu[0] * p[k] + enu[4] * p[k + 1] + enu[8] * p[k + 2]
      off[k + 1] = enu[1] * p[k] + enu[5] * p[k + 1] + enu[9] * p[k + 2]
      off[k + 2] = enu[2] * p[k] + enu[6] * p[k + 1] + enu[10] * p[k + 2]
    }
    const idx = Cesium.IndexDatatype.createTypedArray(count, count)
    for (let k = 0; k < count; k++) idx[k] = k
    tweak[i * 4 + 3] = 1
    const tint = it.tint ?? Cesium.Color.WHITE
    tints.set(tint.toBytes(), i * 4)
    return new Cesium.GeometryInstance({
      id: it.id,
      geometry: new Cesium.Geometry({
        attributes: {
          position: new Cesium.GeometryAttribute({ componentDatatype: Cesium.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: pos }),
          localOff: new Cesium.GeometryAttribute({ componentDatatype: Cesium.ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: off }),
          vcol: new Cesium.GeometryAttribute({ componentDatatype: Cesium.ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: it.mesh.cf ??= new Float32Array(c) }),
        },
        indices: idx,
        primitiveType: Cesium.PrimitiveType.TRIANGLES,
        boundingSphere: new Cesium.BoundingSphere(it.pos, 60),
      }),
      attributes: {
        color: Cesium.ColorGeometryInstanceAttribute.fromColor(tint),
        show: new Cesium.ShowGeometryInstanceAttribute(true),
        tweak: new Cesium.GeometryInstanceAttribute({ componentDatatype: Cesium.ComponentDatatype.FLOAT, componentsPerAttribute: 4, normalize: false, value: [0, 0, 0, 1] }),
      },
    })
  })
  const opts = { ref, minPx, base, bias }
  const prim = parent.add(new Cesium.Primitive({
    geometryInstances: instances,
    appearance: new Cesium.Appearance({
      translucent: false,
      closed: false,
      vertexShaderSource: VS(opts),
      fragmentShaderSource: FS,
      renderState: Cesium.Appearance.getDefaultRenderState(false, false, undefined),
    }),
    asynchronous: false,
    compressVertices: false,
    allowPicking,
    cull: false,
  }))
  const attrs = new Array(n)
  const mark = (i) => {
    if (!dirty[i]) { dirty[i] = 1; queue.push(i) }
  }
  const flush = () => {
    if (!queue.length || !prim.ready || prim.isDestroyed()) return
    for (const i of queue) {
      const a = (attrs[i] ??= prim.getGeometryInstanceAttributes(items[i].id))
      a.tweak = tweak.subarray(i * 4, i * 4 + 4)
      a.color = tints.subarray(i * 4, i * 4 + 4)
      dirty[i] = 0
    }
    queue.length = 0
  }
  const onFrame = () => {
    if (prim.isDestroyed()) { scene.preRender.removeEventListener(onFrame); return }
    if (queue.length) { flush(); if (queue.length) scene.requestRender() }
  }
  scene.preRender.addEventListener(onFrame)
  return {
    prim,
    setShift(i, x, y, z) { tweak[i * 4] = x; tweak[i * 4 + 1] = y; tweak[i * 4 + 2] = z; mark(i) },
    setBoost(i, k) { tweak[i * 4 + 3] = k; mark(i); scene.requestRender() },
    setTint(i, color) { const o = i * 4; tints[o] = color.red * 255; tints[o + 1] = color.green * 255; tints[o + 2] = color.blue * 255; tints[o + 3] = 255; mark(i) },
    destroy() { scene.preRender.removeEventListener(onFrame) },
  }
}
