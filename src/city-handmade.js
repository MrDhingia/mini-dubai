// Mini Downtown Dubai: ground, roads, greenery, the Burj, landmarks and skyline.
// Coordinates: metres, Burj Khalifa near (0, -30), +z points south toward the entry avenue.
import * as THREE from 'three'
import { Water } from 'three/addons/objects/Water.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as T from './textures.js'

const { rand, pick } = T
export const BURJ = new THREE.Vector3(0, 0, -30)
// Height to the spire tip. The real tower is 828 m; here it is sized to stand about 2.7x
// the tallest towers around it, as the real one does over Downtown.
export const BURJ_HEIGHT = 260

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

// Desert height outside the city (flat inside it)
export function heightAt(x, z) {
  const dx = Math.max(0, Math.abs(x) - 150)
  const dz = Math.max(0, Math.abs(z) - 130)
  const d = Math.hypot(dx, dz)
  if (d <= 0) return 0
  const f = THREE.MathUtils.smoothstep(d, 0, 90)
  const dunes = Math.sin(x * 0.012 + Math.cos(z * 0.007) * 2) * 7 + Math.sin(z * 0.017 + x * 0.004) * 5 + 9
  return f * dunes - 0.15
}

// Box with UVs scaled to real size so facade windows keep a constant size
function boxGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d)
  const uv = g.attributes.uv
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
  for (let f = 0; f < 6; f++) {
    const [a, b] = dims[f]
    const roofFace = f === 2 || f === 3
    const sx = roofFace ? a / 20 : a / T.TILE_W
    const sy = roofFace ? b / 20 : b / T.TILE_H
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i
      uv.setXY(k, uv.getX(k) * sx, uv.getY(k) * sy)
    }
  }
  return g
}
function cylGeo(rt, rb, h, seg = 32) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1)
  const uv = g.attributes.uv
  const circ = Math.PI * (rt + rb)
  for (let k = 0; k < (seg + 1) * 2; k++) uv.setXY(k, uv.getX(k) * (circ / T.TILE_W), uv.getY(k) * (h / T.TILE_H))
  return g
}
function planeGeo(w, d, tile) {
  const g = new THREE.PlaneGeometry(w, d)
  g.rotateX(-Math.PI / 2)
  const uv = g.attributes.uv
  for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * (w / tile), uv.getY(k) * (d / tile))
  return g
}

export function buildCity(scene) {
  const root = new THREE.Group()
  scene.add(root)
  const nightMats = [] // { mat, base, day } emissive intensity follows the night factor
  const colliders = [] // { minX, maxX, minZ, maxZ, top }
  const updaters = []
  const lit = (mat, base, day = 0) => {
    nightMats.push({ mat, base, day })
    return mat
  }
  const add = (mesh, cast = true, recv = true) => {
    mesh.castShadow = cast
    mesh.receiveShadow = recv
    root.add(mesh)
    return mesh
  }
  const collideBox = (x, z, w, d, top) => colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top })

  // ---------- materials ----------
  const roofTex = T.roof()
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.9 })
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xcfd6dd, metalness: 0.95, roughness: 0.22 })
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x3d434a, metalness: 0.8, roughness: 0.35 })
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
  const sandFacade = () => facadeMat('punched', pick(['#e5d5b5', '#dcc6a0', '#e9dcc4', '#d4bb92']))
  const podiumMat = facadeMat('punched', '#d9cdb4')

  function block(x, y, z, w, h, d, side, top = roofMat, collide = true) {
    const m = add(new THREE.Mesh(boxGeo(w, h, d), [side, side, top, top, side, side]))
    m.position.set(x, y + h / 2, z)
    if (collide) collideBox(x, z, w, d, y + h)
    return m
  }
  function drum(x, y, z, r, h, side, top = roofMat, rTop = r) {
    const m = add(new THREE.Mesh(cylGeo(rTop, r, h), [side, top, top]))
    m.position.set(x, y + h / 2, z)
    collideBox(x, z, r * 1.6, r * 1.6, y + h)
    return m
  }

  // ---------- ground ----------
  const sandTex = T.sand()
  sandTex.repeat.set(1, 1)
  const desertGeo = new THREE.PlaneGeometry(3000, 3000, 220, 220)
  desertGeo.rotateX(-Math.PI / 2)
  const dp = desertGeo.attributes.position
  const duv = desertGeo.attributes.uv
  for (let i = 0; i < dp.count; i++) {
    dp.setY(i, heightAt(dp.getX(i), dp.getZ(i)))
    duv.setXY(i, duv.getX(i) * 120, duv.getY(i) * 120)
  }
  desertGeo.computeVertexNormals()
  add(new THREE.Mesh(desertGeo, new THREE.MeshStandardMaterial({ map: sandTex, roughness: 0.95 })), false, true)

  const paverMat = new THREE.MeshStandardMaterial({ map: T.pavers(), roughness: 0.85 })
  const slab = add(new THREE.Mesh(planeGeo(300, 262, 4), paverMat), false, true)
  slab.position.y = 0.01

  const asphaltMat = new THREE.MeshStandardMaterial({ map: T.asphalt(), roughness: 0.88 })
  const grassMat = new THREE.MeshStandardMaterial({ map: T.grass(), roughness: 1 })
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 })
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 0.6 })
  const kerbMat = new THREE.MeshStandardMaterial({ color: 0xc8c2b6, roughness: 0.8 })
  const dashes = []
  function flat(x, z, w, d, mat, y, tile = 8) {
    const m = add(new THREE.Mesh(planeGeo(w, d, tile), mat), false, true)
    m.position.set(x, y, z)
    return m
  }
  function roadX(z, x0, x1, w, dashed = true) {
    flat((x0 + x1) / 2, z, x1 - x0, w, asphaltMat, 0.03)
    for (const s of [-1, 1]) flat((x0 + x1) / 2, z + s * (w / 2 + 0.25), x1 - x0, 0.5, kerbMat, 0.05)
    if (dashed) for (let x = x0 + 4; x < x1 - 4; x += 8) dashes.push([x, z, 4, 0.22])
  }
  function roadZ(x, z0, z1, w, dashed = true) {
    flat(x, (z0 + z1) / 2, w, z1 - z0, asphaltMat, 0.035)
    for (const s of [-1, 1]) flat(x + s * (w / 2 + 0.25), (z0 + z1) / 2, 0.5, z1 - z0, kerbMat, 0.055)
    if (dashed) for (let z = z0 + 4; z < z1 - 4; z += 8) dashes.push([x, z, 0.22, 4])
  }
  // Mohammed Bin Rashid Boulevard ring
  roadX(-70, -83, 83, 10)
  roadX(70, -83, 83, 10)
  roadZ(-78, -75, 75, 10)
  roadZ(78, -75, 75, 10)
  // Sheikh Zayed Road: 2 carriageways + planted median, running out into the desert
  roadZ(-112, -400, 400, 10)
  roadZ(-98, -400, 400, 10)
  flat(-105, 0, 4, 800, grassMat, 0.04, 4)
  flat(-107.3, 0, 0.2, 800, yellowMat, 0.06)
  flat(-102.7, 0, 0.2, 800, yellowMat, 0.06)
  // streets
  roadX(-98, -93, 145, 10)
  roadX(0, -93, -83, 10, false)
  roadZ(112, -130, 130, 10)
  roadZ(40, -93, -75, 10, false)
  // entry avenue
  roadZ(-4, 75, 131, 6, false)
  roadZ(4, 75, 131, 6, false)
  flat(0, 103, 2, 56, grassMat, 0.06, 4)
  {
    const g = new THREE.PlaneGeometry(1, 1)
    g.rotateX(-Math.PI / 2)
    const inst = new THREE.InstancedMesh(g, lineMat, dashes.length)
    const mtx = new THREE.Matrix4()
    dashes.forEach(([x, z, w, d], i) => inst.setMatrixAt(i, mtx.compose(new THREE.Vector3(x, 0.065, z), new THREE.Quaternion(), new THREE.Vector3(w, 1, d))))
    inst.receiveShadow = true
    root.add(inst)
  }

  // ---------- greenery ----------
  const palms = []
  const bushes = []
  const palm = (x, z, h = 6 + rand() * 3) => palms.push([x, z, h, rand() * Math.PI])
  const bush = (x, z, s = 0.8 + rand() * 0.8) => bushes.push([x, z, s])
  for (let z = 80; z <= 126; z += 7) {
    palm(-9.5, z)
    palm(9.5, z)
  }
  for (let z = -380; z <= 380; z += 14) palm(-105, z, 7)
  for (let x = -70; x <= 70; x += 14) {
    palm(x, -62)
    if (Math.abs(x - 22) > 14 && Math.abs(x + 32) > 9) palm(x, 61)
  }
  flat(-88, -40, 8, 60, grassMat, 0.05, 4)
  flat(-88, 40, 8, 60, grassMat, 0.05, 4)
  for (let z = -66; z <= 66; z += 11) if (Math.abs(z) > 7) palm(-88, z, 6.5)

  // ---------- street lamps ----------
  const lamps = []
  for (let z = 78; z <= 128; z += 11) lamps.push([-7.8, z], [7.8, z])
  for (let z = -380; z <= 380; z += 23) lamps.push([-117.8, z], [-92.2, z])
  for (let x = -70; x <= 70; x += 20) lamps.push([x, -76.2], [x, 76.2])
  for (let z = -60; z <= 60; z += 20) lamps.push([-84.2, z], [84.2, z])

  // ---------- Burj park + Burj Khalifa ----------
  const parkGeo = new THREE.CircleGeometry(28, 64)
  parkGeo.rotateX(-Math.PI / 2)
  const puv = parkGeo.attributes.uv
  for (let k = 0; k < puv.count; k++) puv.setXY(k, puv.getX(k) * 12, puv.getY(k) * 12)
  const park = add(new THREE.Mesh(parkGeo, grassMat), false, true)
  park.position.set(BURJ.x, 0.06, BURJ.z)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    palm(BURJ.x + Math.cos(a) * 26, BURJ.z + Math.sin(a) * 26)
  }
  for (let i = 0; i < 30; i++) {
    const a = rand() * Math.PI * 2
    const r = 24 + rand() * 3
    bush(BURJ.x + Math.cos(a) * r, BURJ.z + Math.sin(a) * r)
  }
  // The tower itself is the supplied model (true Burj proportions), re-textured with the city's
  // facade material and loaded asynchronously; `ready` resolves once it is in the scene.
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 }))
  beacon.position.set(BURJ.x, BURJ_HEIGHT + 0.6, BURJ.z)
  root.add(beacon)
  collideBox(BURJ.x, BURJ.z, 40, 40, BURJ_HEIGHT)
  const ready = loadBurj(facadeMat('burj', '#aebfd0'), roofMat, metalMat).then(mesh => {
    mesh.position.add(BURJ)
    root.add(mesh)
  })

  // ---------- Burj Lake + fountain ----------
  const LAKE = { x: 0, z: 19, w: 84, d: 34 }
  block(LAKE.x, 0, LAKE.z - LAKE.d / 2 - 0.6, LAKE.w + 2.4, 0.6, 1.2, kerbMat, kerbMat, false)
  block(LAKE.x, 0, LAKE.z + LAKE.d / 2 + 0.6, LAKE.w + 2.4, 0.6, 1.2, kerbMat, kerbMat, false)
  block(LAKE.x - LAKE.w / 2 - 0.6, 0, LAKE.z, 1.2, 0.6, LAKE.d, kerbMat, kerbMat, false)
  block(LAKE.x + LAKE.w / 2 + 0.6, 0, LAKE.z, 1.2, 0.6, LAKE.d, kerbMat, kerbMat, false)
  const water = new Water(new THREE.PlaneGeometry(LAKE.w, LAKE.d), {
    textureWidth: 384,
    textureHeight: 384,
    waterNormals: T.waterNormals(),
    sunDirection: new THREE.Vector3(0, 1, 0),
    sunColor: 0xffffff,
    waterColor: 0x0d4f73,
    distortionScale: 1.6,
    fog: true,
  })
  water.material.uniforms.size.value = 3
  water.rotation.x = -Math.PI / 2
  water.position.set(LAKE.x, 0.4, LAKE.z)
  root.add(water)
  for (let x = -38; x <= 38; x += 9.5) {
    palm(x, LAKE.z - LAKE.d / 2 - 2.5, 7)
    palm(x, LAKE.z + LAKE.d / 2 + 2.5, 7)
  }
  const jetGeo = new THREE.CylinderGeometry(0.06, 0.32, 1, 10, 1, true)
  jetGeo.translate(0, 0.5, 0)
  const jetMat = new THREE.MeshBasicMaterial({ color: 0xe8f8ff, alphaMap: T.jetFade(), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  const jets = []
  for (let x = -33; x <= 33; x += 3) {
    const j = new THREE.Mesh(jetGeo, jetMat)
    j.position.set(x, 0.4, LAKE.z)
    root.add(j)
    jets.push(j)
  }
  const showColors = [new THREE.Color(0xe8f8ff), new THREE.Color(0x9fd8ff), new THREE.Color(0xffd6a0), new THREE.Color(0xd7b0ff)]

  // ---------- landmarks ----------
  // The Dubai Mall
  {
    const mallMat = facadeMat('punched', '#e8dcc5')
    block(50, 0, -25, 36, 13, 44, mallMat)
    const atrium = new THREE.MeshStandardMaterial({ color: 0xbfe4f2, metalness: 0.7, roughness: 0.08, emissive: 0xffd28a, emissiveIntensity: 0, transparent: true, opacity: 0.85 })
    lit(atrium, 0.8)
    block(50, 13, -25, 18, 4, 30, atrium, atrium)
    block(50, 0, -1.5, 14, 6, 3, atrium, atrium)
    block(50, 6, -1, 18, 0.6, 5, metalMat, metalMat, false)
    block(50, 12.6, -25, 36.6, 0.4, 44.6, neon('#7fdcff', 2.5), neon('#7fdcff', 2.5), false)
  }
  // Address Downtown
  {
    block(-32, 0, 50, 16, 5, 12, podiumMat)
    block(-32, 5, 50, 11, 52, 9, facadeMat('curtain', '#557a96'))
    drum(-32, 57, 50, 4.6, 4, metalMat, metalMat)
    const sp = add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.3, 14, 8), metalMat))
    sp.position.set(-32, 68, 50)
    block(-32, 56, 50, 11.4, 0.5, 9.4, neon('#ffcc66', 3), neon('#ffcc66', 3), false)
  }
  // Souk Al Bahar
  {
    const soukMat = facadeMat('punched', '#d6b98c')
    block(22, 0, 50, 24, 7, 14, soukMat)
    block(22, 7, 50, 25, 0.6, 15, kerbMat, kerbMat)
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xc9a777, roughness: 0.7 })
    for (const dx of [-8, 0, 8]) {
      const d = add(new THREE.Mesh(new THREE.SphereGeometry(2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeMat))
      d.position.set(22 + dx, 7.6, 50)
    }
    const arch = neon('#ffb347', 1.6)
    for (let x = 12; x <= 32; x += 4) block(x, 0, 42.9, 2, 4, 0.3, arch, arch, false)
  }
  // Dubai Opera
  {
    const white = new THREE.MeshStandardMaterial({ color: 0xece8e0, roughness: 0.5 })
    block(-58, 0, 22, 24, 6, 18, white, white)
    const sail = add(new THREE.Mesh(new THREE.BoxGeometry(22, 0.5, 26), metalMat))
    sail.position.set(-58, 8, 22)
    sail.rotation.x = 0.45
    const glass = new THREE.MeshStandardMaterial({ color: 0xffe2b0, metalness: 0.5, roughness: 0.1, emissive: 0xffc870, emissiveIntensity: 0 })
    lit(glass, 1.4)
    block(-58, 0, 13, 18, 5, 0.3, glass, glass, false)
  }

  // ---------- towers ----------
  const GLASS = [['curtain', '#3f6f93'], ['curtain', '#5b8fae'], ['curtain', '#2e4e6b'], ['curtain', '#6f9fb2'], ['gold', '#9a7a4c'], ['bands', '#4b6c86'], ['bands', '#3a5a73'], ['curtain', '#4a7f86'], ['curtain', '#7d8c99']]
  const ACCENT = ['#7fe3ff', '#ffd27f', '#ffffff', '#ff9ec7', '#9dffcf']
  function tower(x, z, w, d, h) {
    const [kind, tint] = pick(GLASS)
    const fm = facadeMat(kind, tint)
    const style = Math.floor(rand() * 4)
    block(x, 0, z, w + 4, 5, d + 4, podiumMat)
    let top = 5
    if (style === 2) {
      drum(x, top, z, w / 2, h, fm)
      top += h
      drum(x, top, z, w * 0.36, 3, metalMat, metalMat)
    } else if (style === 1) {
      block(x, top, z, w, h * 0.7, d, fm)
      block(x, top + h * 0.7, z, w * 0.66, h * 0.3, d * 0.66, fm)
      top += h
    } else {
      block(x, top, z, w, h, d, fm)
      top += h
      block(x, top, z, w * 0.8, 2.5, d * 0.8, darkMetal, darkMetal)
    }
    if (style === 3) {
      const sp = add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.35, h * 0.25, 8), metalMat))
      sp.position.set(x, top + 2.5 + h * 0.125, z)
    }
    if (style !== 2) {
      const aw = style === 1 ? w * 0.66 : w
      const ad = style === 1 ? d * 0.66 : d
      const n = neon(pick(ACCENT), 2.2)
      block(x, top - 1.6, z, aw + 0.3, 0.5, ad + 0.3, n, n, false)
    }
  }
  function twister(x, z) {
    block(x, 0, z, 16, 5, 16, podiumMat)
    const fm = facadeMat('curtain', '#6f97b4')
    for (let i = 0; i < 26; i++) {
      const m = block(x, 5 + i * 3, z, 10, 3, 10, fm, roofMat, i === 0)
      m.rotation.y = i * 0.06
    }
    collideBox(x, z, 10, 10, 83)
  }
  function twins(x, z) {
    for (const [dz, h, w] of [[-6, 62, 10], [7, 52, 8.5]]) {
      block(x, 0, z + dz, w + 3, 5, w + 3, podiumMat)
      block(x, 5, z + dz, w, h, w, facadeMat('curtain', '#8696a3'))
      const crown = add(new THREE.Mesh(new THREE.ConeGeometry(w * 0.72, w * 1.1, 4), metalMat))
      crown.position.set(x, 5 + h + w * 0.55, z + dz)
      crown.rotation.y = Math.PI / 4
    }
  }
  function museum(x, z) {
    const mound = add(new THREE.Mesh(new THREE.SphereGeometry(16, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), grassMat))
    mound.scale.set(0.7, 0.15, 1.1)
    mound.position.set(x, 0, z)
    const torusMat = new THREE.MeshStandardMaterial({ color: 0xd4dbe2, metalness: 1, roughness: 0.12, emissive: 0x3a6fa8, emissiveIntensity: 0 })
    lit(torusMat, 0.7)
    const t = add(new THREE.Mesh(new THREE.TorusGeometry(12, 4.2, 32, 96), torusMat))
    t.scale.set(1, 1.15, 1)
    t.position.set(x, 18, z)
    t.rotation.y = Math.PI / 2
    collideBox(x, z, 9, 34, 33)
  }

  for (let z = -110; z <= 110; z += 22) {
    if (z === 0) museum(-131, z)
    else if (z === -44) twins(-131, z)
    else if (z === 66) twister(-131, z)
    else tower(-131, z, 13, 13, 45 + rand() * 40)
  }
  for (let x = -84; x <= 104; x += 19) tower(x, -114, 12, 12, 40 + rand() * 45)
  tower(130, -114, 13, 13, 60 + rand() * 30)
  for (let x = -84; x <= 100; x += 19) if (Math.abs(x - 40) > 10) tower(x, -85, 11, 9, 20 + rand() * 25)
  for (let z = -60; z <= 115; z += 19) tower(95, z, 12, 12, 25 + rand() * 35)
  for (let z = -88; z <= 115; z += 20) tower(130, z, 13, 13, 40 + rand() * 50)
  tower(-58, -52, 12, 12, 48)
  tower(-58, -28, 11, 11, 36)
  tower(60, 48, 12, 12, 42)

  // Old Town: low-rise sand-stone blocks either side of the avenue
  for (const z of [88, 109]) {
    for (let x = -88; x <= 100; x += 14) {
      if (Math.abs(x) < 16) continue
      if (rand() < 0.18) {
        flat(x, z, 11, 13, grassMat, 0.05, 4)
        bush(x - 3, z - 3)
        bush(x + 3, z + 2)
        palm(x, z, 6)
        continue
      }
      const h = 8 + rand() * 14
      block(x, 0, z, 10, h, 12, sandFacade())
      block(x, h, z, 10.4, 0.8, 12.4, kerbMat, kerbMat, false)
      block(x + 2, h + 0.8, z - 2, 2, 1.5, 2, darkMetal, darkMetal, false)
      bush(x - 6.2, z + 5, 1)
    }
  }

  // ---------- instanced greenery and lamps ----------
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
    const LEAN = 0.7 // metres the trunk top drifts sideways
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
    const FRONDS = 8
    const fronds = new THREE.InstancedMesh(frondGeo, new THREE.MeshStandardMaterial({ map: T.frond(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 }), palms.length * FRONDS)
    palms.forEach(([x, z, h, rot], i) => {
      q.setFromEuler(e.set(0, rot, 0, 'YXZ'))
      trunks.setMatrixAt(i, mtx.compose(v.set(x, 0, z), q, sc.set(1, h, 1)))
      // trunk top (the curve pushes it sideways along local x)
      const topX = x + Math.cos(rot) * LEAN
      const topZ = z - Math.sin(rot) * LEAN
      for (let f = 0; f < FRONDS; f++) {
        q.setFromEuler(e.set(0, rot + (f / FRONDS) * Math.PI * 2 + rand() * 0.3, 0.35 + rand() * 0.25, 'YXZ'))
        const s = 0.85 + rand() * 0.35
        fronds.setMatrixAt(i * FRONDS + f, mtx.compose(v.set(topX, h, topZ), q, sc.set(s, s, s)))
      }
    })
    trunks.castShadow = fronds.castShadow = true
    trunks.receiveShadow = fronds.receiveShadow = true
    root.add(trunks, fronds)

    const bushGeo = new THREE.IcosahedronGeometry(0.6, 1)
    const bushMesh = new THREE.InstancedMesh(bushGeo, new THREE.MeshStandardMaterial({ color: 0x3c7a2e, roughness: 0.9, flatShading: true }), bushes.length)
    bushes.forEach(([x, z, s], i) => bushMesh.setMatrixAt(i, mtx.compose(v.set(x, s * 0.3, z), q.identity(), sc.set(s, s * 0.75, s))))
    bushMesh.castShadow = true
    root.add(bushMesh)

    const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, 6.2, 8)
    poleGeo.translate(0, 3.1, 0)
    const poles = new THREE.InstancedMesh(poleGeo, darkMetal, lamps.length)
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xffe2a8, emissiveIntensity: 0 })
    lit(headMat, 5, 0.1)
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 12, 8), headMat, lamps.length)
    const poolGeo = new THREE.PlaneGeometry(10, 10)
    poolGeo.rotateX(-Math.PI / 2)
    const poolMat = new THREE.MeshBasicMaterial({ map: T.radial(), color: 0xffb866, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, lamps.length)
    lamps.forEach(([x, z], i) => {
      poles.setMatrixAt(i, mtx.compose(v.set(x, 0, z), q.identity(), sc.set(1, 1, 1)))
      heads.setMatrixAt(i, mtx.compose(v.set(x, 6.3, z), q, sc))
      pools.setMatrixAt(i, mtx.compose(v.set(x, 0.08, z), q, sc))
    })
    poles.castShadow = true
    root.add(poles, heads, pools)
    updaters.push((dt, t, k) => {
      poolMat.opacity = 0.55 * k
    })
  }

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
      const h = 0.4 + f * 17
      jets[i].scale.set(1 + f * 0.6, h, 1 + f * 0.6)
    }
    beacon.visible = Math.sin(t * 3) > 0
  })

  // ---------- performance: bake every static mesh into one mesh per material ----------
  water.userData.dynamic = true
  beacon.userData.dynamic = true
  jets.forEach(j => (j.userData.dynamic = true))
  root.updateMatrixWorld(true)
  const byMat = new Map()
  const remove = []
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.dynamic) return
    const geo = o.geometry.index ? o.geometry : null
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    const groups = Array.isArray(o.material) ? o.geometry.groups : [{ start: 0, count: geo ? geo.index.count : o.geometry.attributes.position.count, materialIndex: 0 }]
    for (const g of groups) {
      const mat = mats[g.materialIndex]
      let part
      if (geo) {
        part = new THREE.BufferGeometry()
        for (const name of ['position', 'normal', 'uv']) part.setAttribute(name, geo.attributes[name])
        part.setIndex(Array.from(geo.index.array.slice(g.start, g.start + g.count)))
        part = part.toNonIndexed()
      } else {
        part = o.geometry.clone()
        for (const name of Object.keys(part.attributes)) if (!['position', 'normal', 'uv'].includes(name)) part.deleteAttribute(name)
      }
      part.applyMatrix4(o.matrixWorld)
      if (!byMat.has(mat)) byMat.set(mat, { parts: [], cast: false })
      const entry = byMat.get(mat)
      entry.parts.push(part)
      entry.cast ||= o.castShadow
    }
    remove.push(o)
  })
  for (const o of remove) o.parent.remove(o)
  for (const [mat, { parts, cast }] of byMat) {
    const merged = new THREE.Mesh(mergeGeometries(parts), mat)
    merged.castShadow = cast
    merged.receiveShadow = true
    root.add(merged)
    parts.forEach(p => p.dispose())
  }

  function update(dt, t, k) {
    for (const n of nightMats) n.mat.emissiveIntensity = n.day + (n.base - n.day) * k
    for (const u of updaters) u(dt, t, k)
  }
  return { update, water, colliders, ready }
}
