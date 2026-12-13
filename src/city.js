// Downtown Dubai built from OpenStreetMap data (src/data/downtown.json, made by tools/build-map.cjs):
// real building footprints and heights, roads, Burj Khalifa Lake, the Dubai Canal and parks,
// all at one uniform scale so the Burj model stands BURJ_HEIGHT tall.
// Coordinates: metres, x east, z south, Burj Khalifa at the origin.
import * as THREE from 'three'
import { Water } from 'three/addons/objects/Water.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as T from './textures.js'
import MAP from './data/downtown.json'

const { rand, pick } = T
export const BURJ = new THREE.Vector3(0, 0, 0)
// Height to the spire tip (the real tower is 828 m); the whole map uses the same scale.
export const BURJ_HEIGHT = 260
// Size of palms, lamps and cars relative to real life, a little larger than the map scale so they read
export const PROP = 0.55
export const MAP_ATTRIBUTION = MAP.attribution
const M = 50 // paved margin around the mapped area
export const BOUNDS = { minX: MAP.bounds[0] - M, minZ: MAP.bounds[1] - M, maxX: MAP.bounds[2] + M, maxZ: MAP.bounds[3] + M }

// Desert height outside the city (flat inside it)
export function heightAt(x, z) {
  const dx = Math.max(0, BOUNDS.minX - x, x - BOUNDS.maxX)
  const dz = Math.max(0, BOUNDS.minZ - z, z - BOUNDS.maxZ)
  const d = Math.hypot(dx, dz)
  if (d <= 0) return 0
  const f = THREE.MathUtils.smoothstep(d, 0, 120)
  const dunes = Math.sin(x * 0.008 + Math.cos(z * 0.005) * 2) * 9 + Math.sin(z * 0.012 + x * 0.003) * 6 + 12
  return f * dunes - 0.15
}

const pts = flat => {
  const p = []
  for (let i = 0; i < flat.length; i += 2) p.push([flat[i], flat[i + 1]])
  return p
}
const signedArea = p => {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i]
    const [x2, z2] = p[(i + 1) % p.length]
    a += x1 * z2 - x2 * z1
  }
  return a / 2
}
function inside(x, z, poly) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]
    const [xj, zj] = poly[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}
const bbox = p => {
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  for (const [x, z] of p) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minZ = Math.min(minZ, z)
    maxZ = Math.max(maxZ, z)
  }
  return { minX, minZ, maxX, maxZ }
}
// uniform grid for fast "what is near this point" lookups
function makeGrid(cell) {
  const cells = new Map()
  const key = (cx, cz) => (cx + 2000) * 4096 + (cz + 2000)
  return {
    add(b, item) {
      for (let cx = Math.floor(b.minX / cell); cx <= Math.floor(b.maxX / cell); cx++)
        for (let cz = Math.floor(b.minZ / cell); cz <= Math.floor(b.maxZ / cell); cz++) {
          const k = key(cx, cz)
          if (!cells.has(k)) cells.set(k, [])
          cells.get(k).push(item)
        }
    },
    query(x, z) {
      return cells.get(key(Math.floor(x / cell), Math.floor(z / cell))) || []
    },
  }
}

// Collects triangles for one material and turns them into one BufferGeometry
class Builder {
  constructor() {
    this.pos = []
    this.nrm = []
    this.uv = []
  }
  // triangle with an explicit normal; flips the winding when needed so the front faces along n
  tri(a, b, c, n, ua, ub, uc) {
    const e1x = b[0] - a[0]
    const e1y = b[1] - a[1]
    const e1z = b[2] - a[2]
    const e2x = c[0] - a[0]
    const e2y = c[1] - a[1]
    const e2z = c[2] - a[2]
    const cx = e1y * e2z - e1z * e2y
    const cy = e1z * e2x - e1x * e2z
    const cz = e1x * e2y - e1y * e2x
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) {
      ;[b, c] = [c, b]
      ;[ub, uc] = [uc, ub]
    }
    this.pos.push(...a, ...b, ...c)
    this.nrm.push(...n, ...n, ...n)
    this.uv.push(...ua, ...ub, ...uc)
  }
  quad(a, b, c, d, n, ua, ub, uc, ud) {
    this.tri(a, b, c, n, ua, ub, uc)
    this.tri(a, c, d, n, ua, uc, ud)
  }
  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    return g
  }
}
const UP = [0, 1, 0]
const DOWN = [0, -1, 0]

// flat polygon (triangulated) at height y
function polygon(builder, p, y, uvTile, normal = UP) {
  const tris = THREE.ShapeUtils.triangulateShape(
    p.map(([x, z]) => new THREE.Vector2(x, z)),
    []
  )
  for (const [i, j, k] of tris) {
    const a = p[i]
    const b = p[j]
    const c = p[k]
    builder.tri([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], normal, [a[0] / uvTile, a[1] / uvTile], [b[0] / uvTile, b[1] / uvTile], [c[0] / uvTile, c[1] / uvTile])
  }
}
// flat strip of width w along a polyline at height y (world-space UVs so overlaps match up)
function ribbon(builder, p, w, y, uvTile, closed = false) {
  const n = p.length
  const side = []
  for (let i = 0; i < n; i++) {
    const prev = closed ? p[(i - 1 + n) % n] : p[Math.max(0, i - 1)]
    const next = closed ? p[(i + 1) % n] : p[Math.min(n - 1, i + 1)]
    let dx = next[0] - prev[0]
    let dz = next[1] - prev[1]
    const l = Math.hypot(dx, dz) || 1
    dx /= l
    dz /= l
    // miter: stretch the offset at bends, but not without limit
    let m = 1
    if (i > 0 && i < n - 1) {
      const sx = p[i + 1][0] - p[i][0]
      const sz = p[i + 1][1] - p[i][1]
      const sl = Math.hypot(sx, sz) || 1
      m = 1 / Math.max(0.5, Math.abs(dx * (sx / sl) + dz * (sz / sl)))
      m = Math.min(m, 2)
    }
    side.push([-dz * (w / 2) * m, dx * (w / 2) * m])
  }
  const segs = closed ? n : n - 1
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n
    const L1 = [p[i][0] + side[i][0], y, p[i][1] + side[i][1]]
    const R1 = [p[i][0] - side[i][0], y, p[i][1] - side[i][1]]
    const L2 = [p[j][0] + side[j][0], y, p[j][1] + side[j][1]]
    const R2 = [p[j][0] - side[j][0], y, p[j][1] - side[j][1]]
    const uv = v => [v[0] / uvTile, v[2] / uvTile]
    builder.quad(L1, R1, R2, L2, UP, uv(L1), uv(R1), uv(R2), uv(L2))
  }
}

// Load the Burj model, bake it into one mesh at BURJ_HEIGHT with its base centred on the
// origin, and give it world-space UVs so the facade texture keeps the city's window size.
// Material groups: 0 facade, 1 roofs/terraces (up-facing), 2 spire (metal).
async function loadBurj(facade, roof, metal) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/burj_khalifa.glb')
  gltf.scene.updateMatrixWorld(true)
  const parts = []
  gltf.scene.traverse(o => {
    if (!o.isMesh) return
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', o.geometry.attributes.position)
    if (o.geometry.index) g.setIndex(o.geometry.index)
    const flatG = g.index ? g.toNonIndexed() : g
    flatG.applyMatrix4(o.matrixWorld)
    parts.push(flatG)
  })
  const geo = mergeGeometries(parts)
  geo.computeBoundingBox()
  const bb = geo.boundingBox
  const s = BURJ_HEIGHT / (bb.max.y - bb.min.y)
  const pos = geo.attributes.position
  // the spire tip marks the tower's axis (the Y-shaped plan is not centred in its bounding box)
  let ax = 0
  let az = 0
  let n = 0
  const tipY = bb.max.y - (bb.max.y - bb.min.y) * 0.02
  for (let i = 0; i < pos.count; i++)
    if (pos.getY(i) >= tipY) {
      ax += pos.getX(i)
      az += pos.getZ(i)
      n++
    }
  ax /= n
  az /= n
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, (pos.getX(i) - ax) * s, (pos.getY(i) - bb.min.y) * s, (pos.getZ(i) - az) * s)

  // sort triangles into material groups and build UVs
  const tri = pos.count / 3
  const buckets = [[], [], []]
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const nrm = new THREE.Vector3()
  for (let t = 0; t < tri; t++) {
    a.fromBufferAttribute(pos, t * 3)
    b.fromBufferAttribute(pos, t * 3 + 1)
    c.fromBufferAttribute(pos, t * 3 + 2)
    nrm.subVectors(c, b).cross(b.clone().sub(a)).normalize()
    const cy = (a.y + b.y + c.y) / 3
    const cr = Math.hypot((a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3)
    const group = cy > BURJ_HEIGHT * 0.72 && cr < 3.2 ? 2 : Math.abs(nrm.y) > 0.6 ? 1 : 0
    buckets[group].push(t)
  }
  const out = new Float32Array(pos.count * 3)
  const uv = new Float32Array(pos.count * 2)
  const groups = []
  let w = 0
  buckets.forEach((list, gi) => {
    const start = w
    for (const t of list) {
      a.fromBufferAttribute(pos, t * 3)
      b.fromBufferAttribute(pos, t * 3 + 1)
      c.fromBufferAttribute(pos, t * 3 + 2)
      nrm.subVectors(c, b).cross(b.clone().sub(a)).normalize()
      // horizontal direction along the face, for the facade's u coordinate
      let tx = -nrm.z
      let tz = nrm.x
      const tl = Math.hypot(tx, tz) || 1
      tx /= tl
      tz /= tl
      for (const v of [a, b, c]) {
        out.set([v.x, v.y, v.z], w * 3)
        if (gi === 1) uv.set([v.x / 20, v.z / 20], w * 2)
        else uv.set([(v.x * tx + v.z * tz) / (T.TILE_W * 0.5), v.y / (T.TILE_H * 0.5)], w * 2)
        w++
      }
    }
    groups.push([start, w - start, gi])
  })
  const baked = new THREE.BufferGeometry()
  baked.setAttribute('position', new THREE.BufferAttribute(out, 3))
  baked.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  for (const [start, count, gi] of groups) if (count) baked.addGroup(start, count, gi)
  // keep the model's sharp edges: flat normals per face
  baked.computeVertexNormals()
  const mesh = new THREE.Mesh(baked, [facade, roof, metal])
  mesh.castShadow = true
  mesh.receiveShadow = true
  parts.forEach(p => p.dispose())
  geo.dispose()
  return mesh
}

export function buildCity(scene) {
  const root = new THREE.Group()
  scene.add(root)
  const nightMats = [] // { mat, base, day } emissive intensity follows the night factor
  const updaters = []
  const lit = (mat, base, day = 0) => {
    nightMats.push({ mat, base, day })
    return mat
  }
  const addMesh = (geo, mat, cast = true, recv = true) => {
    const m = new THREE.Mesh(geo, mat)
    m.castShadow = cast
    m.receiveShadow = recv
    root.add(m)
    return m
  }

  // ---------- materials ----------
  const roofMat = new THREE.MeshStandardMaterial({ map: T.roof(), roughness: 0.9 })
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xcfd6dd, metalness: 0.95, roughness: 0.22 })
  const facadeCache = {}
  function facadeMat(kind, tint) {
    const key = kind + tint
    if (facadeCache[key]) return facadeCache[key]
    const t = T.facade(kind, tint)
    const glassy = kind !== 'punched'
    const m = new THREE.MeshStandardMaterial({
      map: t.map,
      roughnessMap: t.roughnessMap,
      roughness: 1,
      metalness: glassy ? 0.65 : 0.02,
      emissiveMap: t.emissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      envMapIntensity: glassy ? 1.4 : 0.5,
    })
    lit(m, 0.75)
    return (facadeCache[key] = m)
  }
  const neonCache = {}
  function neon(color, base = 3) {
    if (neonCache[color + base]) return neonCache[color + base]
    const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0, roughness: 0.4 })
    lit(m, base, 0.15)
    return (neonCache[color + base] = m)
  }
  const asphaltMat = new THREE.MeshStandardMaterial({ map: T.asphalt(), roughness: 0.88 })
  const grassMat = new THREE.MeshStandardMaterial({ map: T.grass(), roughness: 1 })
  const kerbMat = new THREE.MeshStandardMaterial({ color: 0xc8c2b6, roughness: 0.8 })
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 })
  const paverMat = new THREE.MeshStandardMaterial({ map: T.pavers(), color: 0xbdb3a2, roughness: 0.85 })

  const GLASS = [['curtain', '#3f6f93'], ['curtain', '#5b8fae'], ['curtain', '#2e4e6b'], ['curtain', '#6f9fb2'], ['gold', '#9a7a4c'], ['bands', '#4b6c86'], ['bands', '#3a5a73'], ['curtain', '#4a7f86'], ['curtain', '#7d8c99']]
  const MID = [['bands', '#8a9aa6'], ['bands', '#6d7f8c'], ['punched', '#e5d5b5'], ['punched', '#e9dcc4'], ['curtain', '#5b8fae'], ['gold', '#9a7a4c']]
  const LOW = [['punched', '#e5d5b5'], ['punched', '#dcc6a0'], ['punched', '#e9dcc4'], ['punched', '#d4bb92'], ['punched', '#efe9df']]
  const ACCENT = ['#7fe3ff', '#ffd27f', '#ffffff', '#ff9ec7', '#9dffcf']

  // ---------- ground ----------
  {
    const W = 5200
    const desertGeo = new THREE.PlaneGeometry(W, W, 260, 260)
    desertGeo.rotateX(-Math.PI / 2)
    const dp = desertGeo.attributes.position
    const duv = desertGeo.attributes.uv
    for (let i = 0; i < dp.count; i++) {
      dp.setY(i, heightAt(dp.getX(i), dp.getZ(i)) - 0.02)
      duv.setXY(i, duv.getX(i) * (W / 25), duv.getY(i) * (W / 25))
    }
    desertGeo.computeVertexNormals()
    addMesh(desertGeo, new THREE.MeshStandardMaterial({ map: T.sand(), roughness: 0.95 }), false, true)
    const pb = new Builder()
    const { minX, minZ, maxX, maxZ } = BOUNDS
    polygon(pb, [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]], 0.01, 4)
    addMesh(pb.geometry(), paverMat, false, true)
  }

  // ---------- water: Burj Khalifa Lake and the Dubai Canal ----------
  const waterPolys = MAP.water.map(w => ({ p: pts(w.p), name: w.n || '' }))
  waterPolys.forEach(w => (w.box = bbox(w.p)))
  const inWater = (x, z) => waterPolys.some(w => x >= w.box.minX && x <= w.box.maxX && z >= w.box.minZ && z <= w.box.maxZ && inside(x, z, w.p))
  const WATER_Y = 0.1
  const shapes = waterPolys.map(w => new THREE.Shape(w.p.map(([x, z]) => new THREE.Vector2(x, -z))))
  const water = new Water(new THREE.ShapeGeometry(shapes), {
    textureWidth: 512,
    textureHeight: 512,
    waterNormals: T.waterNormals(),
    sunDirection: new THREE.Vector3(0, 1, 0),
    sunColor: 0xffffff,
    waterColor: 0x0d4f73,
    distortionScale: 1.1,
    fog: true,
  })
  water.material.uniforms.size.value = 12 // finer ripples across the bigger lake
  water.rotation.x = -Math.PI / 2
  water.position.y = WATER_Y
  water.receiveShadow = true
  root.add(water)
  {
    const rim = new Builder()
    for (const w of waterPolys) ribbon(rim, w.p, 0.7, WATER_Y + 0.05, 2, true)
    addMesh(rim.geometry(), kerbMat, false, true)
  }

  // ---------- parks ----------
  {
    const gb = new Builder()
    for (const flat of MAP.parks) {
      const p = pts(flat)
      if (p.length >= 3) polygon(gb, p, 0.05, 4)
    }
    addMesh(gb.geometry(), grassMat, false, true)
  }

  // ---------- roads ----------
  const ROAD_Y = { motorway: 0.24, trunk: 0.23, primary: 0.22, secondary: 0.21, tertiary: 0.2 }
  const roads = MAP.roads.map(r => ({ p: pts(r.p), w: r.w, c: r.c, oneway: !!r.o }))
  const roadGrid = makeGrid(25)
  const dashes = [] // [x, z, angle]
  {
    const rb = new Builder()
    for (const r of roads) {
      const y = ROAD_Y[r.c] ?? 0.2
      ribbon(rb, r.p, r.w, y, 8)
      for (let i = 0; i < r.p.length - 1; i++) {
        const [x1, z1] = r.p[i]
        const [x2, z2] = r.p[i + 1]
        const seg = { x1, z1, x2, z2, w: r.w }
        roadGrid.add({ minX: Math.min(x1, x2) - r.w, minZ: Math.min(z1, z2) - r.w, maxX: Math.max(x1, x2) + r.w, maxZ: Math.max(z1, z2) + r.w }, seg)
        // lane dashes down the middle of the wider roads
        if (r.w < 3.4) continue
        const len = Math.hypot(x2 - x1, z2 - z1)
        const ang = Math.atan2(-(z2 - z1), x2 - x1)
        for (let d = 1.2; d < len - 1; d += 3.2) dashes.push([x1 + ((x2 - x1) * d) / len, z1 + ((z2 - z1) * d) / len, ang])
      }
    }
    addMesh(rb.geometry(), asphaltMat, false, true)
    const g = new THREE.PlaneGeometry(1, 1)
    g.rotateX(-Math.PI / 2)
    const inst = new THREE.InstancedMesh(g, lineMat, dashes.length)
    const mtx = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    dashes.forEach(([x, z, a], i) => inst.setMatrixAt(i, mtx.compose(new THREE.Vector3(x, 0.27, z), q.setFromAxisAngle(up, a), new THREE.Vector3(1.3, 1, 0.09))))
    inst.receiveShadow = true
    root.add(inst)
  }
  const onRoad = (x, z, pad = 0.4) =>
    roadGrid.query(x, z).some(s => {
      const dx = s.x2 - s.x1
      const dz = s.z2 - s.z1
      const l2 = dx * dx + dz * dz || 1
      const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (z - s.z1) * dz) / l2))
      return Math.hypot(x - (s.x1 + dx * t), z - (s.z1 + dz * t)) < s.w / 2 + pad
    })

  // ---------- buildings ----------
  const buildings = []
  const bGrid = makeGrid(25)
  {
    const byMat = new Map()
    const bucket = mat => {
      if (!byMat.has(mat)) byMat.set(mat, new Builder())
      return byMat.get(mat)
    }
    const UW = T.TILE_W * 0.5
    const UH = T.TILE_H * 0.5
    for (const b of MAP.buildings) {
      let p = pts(b.p)
      if (signedArea(p) < 0) p = p.reverse()
      const r = Math.min(b.s, 999) / 1000
      const h = Math.max(b.h, b.m + 0.6)
      const [kind, tint] = h >= 28 ? GLASS[Math.floor(r * GLASS.length)] : h >= 10 ? MID[Math.floor(r * MID.length)] : LOW[Math.floor(r * LOW.length)]
      const wallB = bucket(facadeMat(kind, tint))
      let u = 0
      for (let i = 0; i < p.length; i++) {
        const [ax, az] = p[i]
        const [bx, bz] = p[(i + 1) % p.length]
        const len = Math.hypot(bx - ax, bz - az)
        if (len < 0.01) continue
        // polygon is counter-clockwise in (x, z): outward is to the right of each edge
        const n = [(bz - az) / len, 0, -(bx - ax) / len]
        const u2 = u + len / UW
        wallB.quad([ax, b.m, az], [bx, b.m, bz], [bx, h, bz], [ax, h, az], n, [u, b.m / UH], [u2, b.m / UH], [u2, h / UH], [u, h / UH])
        u = u2
      }
      polygon(bucket(roofMat), p, h, 20)
      if (b.m > 0.3) polygon(bucket(roofMat), p, b.m, 20, DOWN)
      // glowing crown on taller towers, lit at night
      if (h > 34 && r > 0.25) {
        const nb = bucket(neon(ACCENT[Math.floor(r * 997) % ACCENT.length], 2.2))
        for (let i = 0; i < p.length; i++) {
          const [ax, az] = p[i]
          const [bx, bz] = p[(i + 1) % p.length]
          const len = Math.hypot(bx - ax, bz - az)
          if (len < 0.01) continue
          const n = [(bz - az) / len, 0, -(bx - ax) / len]
          const o = 0.06
          const A = [ax + n[0] * o, az + n[2] * o]
          const B = [bx + n[0] * o, bz + n[2] * o]
          nb.quad([A[0], h - 1, A[1]], [B[0], h - 1, B[1]], [B[0], h - 0.55, B[1]], [A[0], h - 0.55, A[1]], n, [0, 0], [1, 0], [1, 1], [0, 1])
        }
      }
      if (b.m < 1.5) {
        const box = bbox(p)
        const item = { p, top: h, box }
        buildings.push(item)
        bGrid.add(box, item)
      }
    }
    for (const [mat, builder] of byMat) {
      const glow = mat.emissive && mat.color.equals(mat.emissive)
      addMesh(builder.geometry(), mat, !glow, !glow)
    }
  }
  const inBuilding = (x, z, pad = 0) =>
    bGrid.query(x, z).some(b => x > b.box.minX - pad && x < b.box.maxX + pad && z > b.box.minZ - pad && z < b.box.maxZ + pad && inside(x, z, b.p))
  const blocked = (x, z) => inBuilding(x, z, 0.6) || inWater(x, z) || onRoad(x, z) || Math.hypot(x, z) < 24

  // ---------- Burj Khalifa ----------
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 }))
  beacon.position.set(BURJ.x, BURJ_HEIGHT + 0.6, BURJ.z)
  root.add(beacon)
  {
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(30, 64), paverMat)
    plaza.geometry.rotateX(-Math.PI / 2)
    plaza.position.set(BURJ.x, 0.03, BURJ.z)
    plaza.receiveShadow = true
    root.add(plaza)
  }
  const ready = loadBurj(facadeMat('burj', '#aebfd0'), roofMat, metalMat).then(mesh => {
    mesh.position.add(BURJ)
    root.add(mesh)
  })

  // ---------- greenery and street lamps ----------
  const palms = []
  const bushes = []
  const lamps = []
  const palm = (x, z, h = (6 + rand() * 3) * PROP) => palms.push([x, z, h, rand() * Math.PI])
  // along the main roads
  const TREE_ROADS = { motorway: 14, trunk: 12, primary: 10, secondary: 10, tertiary: 12 }
  for (const r of roads) {
    const every = TREE_ROADS[r.c]
    if (!every) continue
    let carry = rand() * every
    for (let i = 0; i < r.p.length - 1; i++) {
      const [x1, z1] = r.p[i]
      const [x2, z2] = r.p[i + 1]
      const len = Math.hypot(x2 - x1, z2 - z1)
      if (len < 0.01) continue
      const nx = -(z2 - z1) / len
      const nz = (x2 - x1) / len
      for (let d = carry; d < len; d += every) {
        const x = x1 + ((x2 - x1) * d) / len
        const z = z1 + ((z2 - z1) * d) / len
        for (const s of [-1, 1]) {
          const tx = x + nx * s * (r.w / 2 + 1.3)
          const tz = z + nz * s * (r.w / 2 + 1.3)
          if (!blocked(tx, tz)) palm(tx, tz)
          if (r.c !== 'motorway') {
            const lx = x + nx * s * (r.w / 2 + 0.5) + ((x2 - x1) / len) * every * 0.5
            const lz = z + nz * s * (r.w / 2 + 0.5) + ((z2 - z1) / len) * every * 0.5
            if (!blocked(lx, lz)) lamps.push([lx, lz])
          }
        }
      }
      carry = (carry - len) % every
      if (carry < 0) carry += every
    }
  }
  // around the lake and canal
  for (const w of waterPolys) {
    const ccw = signedArea(w.p) > 0
    for (let i = 0; i < w.p.length; i++) {
      const [x1, z1] = w.p[i]
      const [x2, z2] = w.p[(i + 1) % w.p.length]
      const len = Math.hypot(x2 - x1, z2 - z1)
      if (len < 0.01) continue
      const s = ccw ? 1 : -1
      const nx = ((z2 - z1) / len) * s
      const nz = (-(x2 - x1) / len) * s
      for (let d = rand() * 7; d < len; d += 7) {
        const x = x1 + ((x2 - x1) * d) / len + nx * 2
        const z = z1 + ((z2 - z1) * d) / len + nz * 2
        if (!blocked(x, z)) palm(x, z, 7 * PROP)
      }
    }
  }
  // scattered through the parks
  for (const flat of MAP.parks) {
    const p = pts(flat)
    const b = bbox(p)
    const n = Math.min(40, Math.floor(Math.abs(signedArea(p)) / 90))
    for (let i = 0; i < n * 3 && i < 120; i++) {
      const x = b.minX + rand() * (b.maxX - b.minX)
      const z = b.minZ + rand() * (b.maxZ - b.minZ)
      if (!inside(x, z, p) || blocked(x, z)) continue
      if (rand() < 0.45) palm(x, z)
      else bushes.push([x, z, (0.8 + rand() * 0.8) * PROP])
    }
  }
  // ring of palms around the Burj plaza
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    const x = Math.cos(a) * 27
    const z = Math.sin(a) * 27
    if (!inWater(x, z) && !inBuilding(x, z, 0.6)) palm(x, z, 8 * PROP)
  }

  const mtx = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const v = new THREE.Vector3()
  const sc = new THREE.Vector3()
  {
    const trunkGeo = new THREE.CylinderGeometry(0.17, 0.27, 1, 8, 6)
    trunkGeo.translate(0, 0.5, 0)
    // slight curve in the trunk
    const tp = trunkGeo.attributes.position
    const LEAN = 0.7 // metres the trunk top drifts sideways (before PROP scaling)
    for (let i = 0; i < tp.count; i++) tp.setX(i, tp.getX(i) + Math.pow(tp.getY(i), 2) * LEAN)
    trunkGeo.computeVertexNormals()
    const barkTex = T.bark()
    barkTex.repeat.set(1, 3)
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.95 }), palms.length)
    const frondGeo = new THREE.PlaneGeometry(3.6, 1.1, 10, 1)
    frondGeo.translate(1.8, 0, 0)
    frondGeo.rotateX(-Math.PI / 2)
    const fp = frondGeo.attributes.position
    for (let i = 0; i < fp.count; i++) {
      const x = fp.getX(i)
      fp.setY(i, fp.getY(i) - 0.14 * x * x + Math.abs(fp.getZ(i)) * 0.35)
    }
    frondGeo.computeVertexNormals()
    const FRONDS = 7
    const fronds = new THREE.InstancedMesh(frondGeo, new THREE.MeshStandardMaterial({ map: T.frond(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 }), palms.length * FRONDS)
    palms.forEach(([x, z, h, rot], i) => {
      q.setFromEuler(e.set(0, rot, 0, 'YXZ'))
      trunks.setMatrixAt(i, mtx.compose(v.set(x, 0, z), q, sc.set(PROP, h, PROP)))
      const topX = x + Math.cos(rot) * LEAN * PROP
      const topZ = z - Math.sin(rot) * LEAN * PROP
      for (let f = 0; f < FRONDS; f++) {
        q.setFromEuler(e.set(0, rot + (f / FRONDS) * Math.PI * 2 + rand() * 0.3, 0.35 + rand() * 0.25, 'YXZ'))
        const s = (0.85 + rand() * 0.35) * PROP
        fronds.setMatrixAt(i * FRONDS + f, mtx.compose(v.set(topX, h, topZ), q, sc.set(s, s, s)))
      }
    })
    trunks.castShadow = fronds.castShadow = true
    trunks.receiveShadow = fronds.receiveShadow = true
    root.add(trunks, fronds)

    const bushMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.6, 1), new THREE.MeshStandardMaterial({ color: 0x3c7a2e, roughness: 0.9, flatShading: true }), Math.max(1, bushes.length))
    bushMesh.count = bushes.length
    bushes.forEach(([x, z, s], i) => bushMesh.setMatrixAt(i, mtx.compose(v.set(x, s * 0.3, z), q.identity(), sc.set(s, s * 0.75, s))))
    bushMesh.castShadow = true
    root.add(bushMesh)

    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x3d434a, metalness: 0.8, roughness: 0.35 })
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, 6.2, 6)
    poleGeo.translate(0, 3.1, 0)
    const poles = new THREE.InstancedMesh(poleGeo, darkMetal, lamps.length)
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xffe2a8, emissiveIntensity: 0 })
    lit(headMat, 5, 0.1)
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 10, 6), headMat, lamps.length)
    const poolGeo = new THREE.PlaneGeometry(9, 9)
    poolGeo.rotateX(-Math.PI / 2)
    const poolMat = new THREE.MeshBasicMaterial({ map: T.radial(), color: 0xffb866, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, lamps.length)
    sc.set(PROP, PROP, PROP)
    lamps.forEach(([x, z], i) => {
      poles.setMatrixAt(i, mtx.compose(v.set(x, 0, z), q.identity(), sc))
      heads.setMatrixAt(i, mtx.compose(v.set(x, 6.3 * PROP, z), q, sc))
      pools.setMatrixAt(i, mtx.compose(v.set(x, 0.3, z), q, sc))
    })
    root.add(poles, heads, pools)
    updaters.push((dt, t, k) => {
      poolMat.opacity = 0.55 * k
      pools.visible = k > 0.02
    })
  }

  // ---------- Dubai Fountain: a line of jets along the lake's long axis ----------
  const jets = []
  const jetGeo = new THREE.CylinderGeometry(0.06, 0.32, 1, 10, 1, true)
  jetGeo.translate(0, 0.5, 0)
  const jetMat = new THREE.MeshBasicMaterial({ color: 0xe8f8ff, alphaMap: T.jetFade(), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  const lake = waterPolys.find(w => /burj/i.test(w.name)) || waterPolys[0]
  if (lake) {
    // principal axis of the lake outline
    const c = lake.p.reduce((s, [x, z]) => [s[0] + x / lake.p.length, s[1] + z / lake.p.length], [0, 0])
    let sxx = 0
    let szz = 0
    let sxz = 0
    for (const [x, z] of lake.p) {
      sxx += (x - c[0]) ** 2
      szz += (z - c[1]) ** 2
      sxz += (x - c[0]) * (z - c[1])
    }
    const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz)
    const ax = Math.cos(ang)
    const az = Math.sin(ang)
    let lo = 0
    let hi = 0
    for (const [x, z] of lake.p) {
      const d = (x - c[0]) * ax + (z - c[1]) * az
      lo = Math.min(lo, d)
      hi = Math.max(hi, d)
    }
    for (let d = lo * 0.7; d <= hi * 0.7; d += 2.4) {
      const x = c[0] + ax * d
      const z = c[1] + az * d
      if (!inside(x, z, lake.p)) continue
      const j = new THREE.Mesh(jetGeo, jetMat)
      j.position.set(x, WATER_Y, z)
      root.add(j)
      jets.push(j)
    }
  }
  const showColors = [new THREE.Color(0xe8f8ff), new THREE.Color(0x9fd8ff), new THREE.Color(0xffd6a0), new THREE.Color(0xd7b0ff)]

  // ---------- animation ----------
  updaters.push((dt, t, k) => {
    water.material.uniforms.time.value += dt * 0.6
    const pattern = Math.floor(t / 8) % 3
    const jetColor = k > 0.5 ? showColors[(Math.floor(t / 8) % 3) + 1] : showColors[0]
    jetMat.color.lerp(jetColor, Math.min(1, dt * 2))
    for (let i = 0; i < jets.length; i++) {
      let f
      if (pattern === 0) f = Math.max(0, Math.sin(t * 2 + i * 0.45))
      else if (pattern === 1) f = 0.5 + 0.5 * Math.sin(t * 3 + Math.abs(i - jets.length / 2) * 0.6)
      else f = i % 2 ? 0.5 + 0.5 * Math.sin(t * 4) : 0.5 + 0.5 * Math.cos(t * 4)
      jets[i].scale.set(0.7 + f * 0.5, 0.3 + f * 28, 0.7 + f * 0.5)
    }
    beacon.visible = Math.sin(t * 3) > 0
  })

  // ---------- walking: keep a point out of buildings ----------
  function resolve(pos, r, feetY) {
    // the Burj
    const d = Math.hypot(pos.x - BURJ.x, pos.z - BURJ.z)
    if (d < 20 && d > 0.001) {
      pos.x = BURJ.x + ((pos.x - BURJ.x) / d) * 20
      pos.z = BURJ.z + ((pos.z - BURJ.z) / d) * 20
    }
    for (const b of bGrid.query(pos.x, pos.z)) {
      if (feetY >= b.top) continue
      if (pos.x < b.box.minX - r || pos.x > b.box.maxX + r || pos.z < b.box.minZ - r || pos.z > b.box.maxZ + r) continue
      const inPoly = inside(pos.x, pos.z, b.p)
      // nearest point on the outline
      let best = Infinity
      let qx = 0
      let qz = 0
      let nx = 0
      let nz = 0
      for (let i = 0; i < b.p.length; i++) {
        const [ax, az] = b.p[i]
        const [bx, bz] = b.p[(i + 1) % b.p.length]
        const dx = bx - ax
        const dz = bz - az
        const l2 = dx * dx + dz * dz || 1
        const t = Math.max(0, Math.min(1, ((pos.x - ax) * dx + (pos.z - az) * dz) / l2))
        const px = ax + dx * t
        const pz = az + dz * t
        const dd = Math.hypot(pos.x - px, pos.z - pz)
        if (dd < best) {
          best = dd
          qx = px
          qz = pz
          const l = Math.sqrt(l2)
          nx = dz / l
          nz = -dx / l
        }
      }
      if (inPoly) {
        pos.x = qx + nx * r
        pos.z = qz + nz * r
      } else if (best < r) {
        pos.x = qx + ((pos.x - qx) / best) * r
        pos.z = qz + ((pos.z - qz) / best) * r
      }
    }
  }
  // nearest point on a road, for placing the walker
  function streetPoint(x, z) {
    let best = null
    let bd = Infinity
    for (const r of roads)
      for (const [px, pz] of r.p) {
        const d = Math.hypot(px - x, pz - z)
        if (d < bd) {
          bd = d
          best = [px, pz]
        }
      }
    return best
  }

  // a spot on the lake shore, as near (x, z) as possible, where the view toward the Burj
  // starts out over open water
  function shorePoint(x, z) {
    let best = null
    let bd = Infinity
    for (const [qx, qz] of lake ? lake.p : []) {
      const l = Math.hypot(qx - BURJ.x, qz - BURJ.z) || 1
      const ux = (qx - BURJ.x) / l
      const uz = (qz - BURJ.z) / l
      const px = qx + ux * 2.5
      const pz = qz + uz * 2.5
      if (inWater(px, pz) || inBuilding(px, pz, 0.6)) continue
      let open = true
      for (let s = 4; s <= 30 && open; s += 2) open = inWater(px - ux * s, pz - uz * s) || s > 12
      if (!open || !inWater(px - ux * 8, pz - uz * 8)) continue
      const d = Math.hypot(px - x, pz - z)
      if (d < bd) {
        bd = d
        best = [px, pz]
      }
    }
    return best || streetPoint(x, z)
  }

  water.userData.dynamic = true

  function update(dt, t, k) {
    for (const n of nightMats) n.mat.emissiveIntensity = n.day + (n.base - n.day) * k
    for (const u of updaters) u(dt, t, k)
  }
  return { update, water, ready, resolve, streetPoint, shorePoint, roads }
}
