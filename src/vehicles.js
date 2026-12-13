// Road traffic, flying cars and their glowing blue trails.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { BURJ, BOUNDS, PROP } from './city.js'
import * as T from './textures.js'

const { rand, pick } = T

// a point on a rectangular loop; heading a means direction (cos a, -sin a)
function loop(u, hx, hz) {
  const P = 4 * (hx + hz)
  u = ((u % P) + P) % P
  if (u < 2 * hx) return [-hx + u, hz, 0]
  u -= 2 * hx
  if (u < 2 * hz) return [hx, hz - u, Math.PI / 2]
  u -= 2 * hz
  if (u < 2 * hx) return [hx - u, -hz, Math.PI]
  u -= 2 * hx
  return [-hx, -hz + u, -Math.PI / 2]
}

// Camera-facing ribbon that follows a moving point and fades toward its tail
class Trail {
  constructor(scene, color, points = 60, width = 1.1, spacing = 0.7) {
    this.n = points
    this.width = width
    this.spacing = spacing
    this.pts = []
    this.color = new THREE.Color(color)
    const geo = new THREE.BufferGeometry()
    this.pos = new Float32Array(points * 2 * 3)
    this.col = new Float32Array(points * 2 * 4)
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage))
    const idx = []
    for (let i = 0; i < points - 1; i++) {
      const a = i * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    geo.setIndex(idx)
    this.geo = geo
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }))
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
    this.tmp = new THREE.Vector3()
    this.side = new THREE.Vector3()
    this.toCam = new THREE.Vector3()
  }
  update(head, camPos, glow) {
    const p = this.pts
    if (!p.length || p[0].distanceTo(head) > 25) {
      // first frame, or the car wrapped around: restart the trail
      p.length = 0
      p.push(head.clone(), head.clone())
    }
    p[0].copy(head)
    if (p[0].distanceTo(p[1]) > this.spacing) {
      p.splice(1, 0, head.clone())
      if (p.length > this.n) p.pop()
    }
    for (let i = 0; i < this.n; i++) {
      const a = p[Math.min(i, p.length - 1)]
      const prev = p[Math.max(0, Math.min(i - 1, p.length - 1))]
      const next = p[Math.min(i + 1, p.length - 1)]
      this.tmp.subVectors(prev, next)
      if (this.tmp.lengthSq() < 1e-6) this.tmp.set(1, 0, 0)
      this.toCam.subVectors(camPos, a)
      this.side.crossVectors(this.tmp, this.toCam).normalize()
      const f = 1 - i / (this.n - 1)
      const w = this.width * (0.25 + 0.75 * f) * 0.5
      const o = i * 6
      this.pos[o] = a.x + this.side.x * w
      this.pos[o + 1] = a.y + this.side.y * w
      this.pos[o + 2] = a.z + this.side.z * w
      this.pos[o + 3] = a.x - this.side.x * w
      this.pos[o + 4] = a.y - this.side.y * w
      this.pos[o + 5] = a.z - this.side.z * w
      const alpha = Math.pow(f, 1.4) * glow * (i < p.length ? 1 : 0)
      for (let s = 0; s < 2; s++) {
        const c = i * 8 + s * 4
        this.col[c] = this.color.r * alpha
        this.col[c + 1] = this.color.g * alpha
        this.col[c + 2] = this.color.b * alpha
        this.col[c + 3] = alpha
      }
    }
    this.geo.attributes.position.needsUpdate = true
    this.geo.attributes.color.needsUpdate = true
  }
}

export function createTraffic(scene, city) {
  const updaters = []
  const nightLights = [] // { mat, day, night }

  // ---------- road network: cars follow the real roads and turn at junctions ----------
  const nodeKey = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2)
  const atNode = new Map() // node -> [{ road, dir }] ways you can drive into from that node
  const roads = city.roads.filter(r => r.p.length > 1)
  let totalLen = 0
  for (const r of roads) {
    r.len = []
    let L = 0
    for (let i = 0; i < r.p.length - 1; i++) {
      const l = Math.hypot(r.p[i + 1][0] - r.p[i][0], r.p[i + 1][1] - r.p[i][1])
      r.len.push(l)
      L += l
    }
    r.total = L
    totalLen += L
    const entries = [[r.p[0], 1]]
    if (!r.oneway) entries.push([r.p.at(-1), -1])
    for (const [pt, dir] of entries) {
      const k = nodeKey(pt[0], pt[1])
      if (!atNode.has(k)) atNode.set(k, [])
      atNode.get(k).push({ road: r, dir })
    }
  }
  const SPEED = { motorway: 13, trunk: 12, primary: 9, secondary: 8, tertiary: 6.5 }
  function randomRoad() {
    let x = rand() * totalLen
    for (const r of roads) if ((x -= r.total) <= 0) return r
    return roads[0]
  }
  // a follower drives one road from end to end, then picks a connected road
  function enter(f, road, dir, atStart = true) {
    f.road = road
    f.dir = dir
    f.seg = dir > 0 ? 0 : road.p.length - 2
    f.d = 0
    if (!atStart) {
      f.seg = Math.floor(rand() * (road.p.length - 1))
      f.d = rand() * road.len[f.seg]
    }
    // keep right on two-way roads; any lane on one-way roads
    f.off = road.oneway ? (rand() - 0.5) * Math.max(0, road.w - 1.4) : road.w / 4
    f.speed = (SPEED[road.c] || 7) * (0.8 + rand() * 0.4) * (f.speedScale || 1)
  }
  function spawn(f) {
    const r = randomRoad()
    enter(f, r, r.oneway ? 1 : rand() < 0.5 ? 1 : -1, false)
  }
  const tmpOut = { x: 0, z: 0, a: 0 }
  function advance(f, dt) {
    f.d += f.speed * dt
    for (let guard = 0; guard < 50 && f.d > f.road.len[f.seg]; guard++) {
      f.d -= f.road.len[f.seg]
      f.seg += f.dir
      if (f.seg < 0 || f.seg >= f.road.p.length - 1) {
        const end = f.dir > 0 ? f.road.p.at(-1) : f.road.p[0]
        const options = (atNode.get(nodeKey(end[0], end[1])) || []).filter(o => o.road !== f.road)
        if (!options.length) {
          spawn(f)
          f.jumped = true
          return position(f)
        }
        const o = options[Math.floor(rand() * options.length)]
        const left = f.d
        enter(f, o.road, o.dir)
        f.d = left
      }
    }
    return position(f)
  }
  function position(f) {
    const r = f.road
    const i = f.seg
    const [x1, z1] = r.p[i]
    const [x2, z2] = r.p[i + 1]
    const l = r.len[i] || 1
    const t = f.dir > 0 ? f.d / l : 1 - f.d / l
    const hx = ((x2 - x1) / l) * f.dir
    const hz = ((z2 - z1) / l) * f.dir
    // right of travel is (-hz, hx)
    tmpOut.x = x1 + (x2 - x1) * t - hz * f.off
    tmpOut.z = z1 + (z2 - z1) * t + hx * f.off
    tmpOut.a = Math.atan2(-hz, hx)
    return tmpOut
  }

  // ---------- road cars (instanced: one draw call per part for all cars) ----------
  const CARS = 320
  const bodyGeo = new RoundedBoxGeometry(4.3, 1.0, 1.9, 2, 0.32)
  const cabinGeo = new RoundedBoxGeometry(2.3, 0.8, 1.72, 2, 0.28)
  const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 10)
  wheelGeo.rotateX(Math.PI / 2)
  const lightGeo = new THREE.BoxGeometry(0.08, 0.2, 0.5)
  const tyre = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 })
  const glass = new THREE.MeshStandardMaterial({ color: 0x18222c, metalness: 0.9, roughness: 0.08 })
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: 0.4 })
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xff1a1a, emissiveIntensity: 0.4 })
  nightLights.push({ mat: headMat, day: 0.4, night: 6 }, { mat: tailMat, day: 0.4, night: 4 })
  const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.75, roughness: 0.28 })
  const PAINTS = ['#f4f4f4', '#111214', '#b3121b', '#203a5c', '#c0c6cc', '#e7b30d', '#1e6fd9', '#5d646b'].map(c => new THREE.Color(c))
  const local = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z)
  const PARTS = [
    { mesh: new THREE.InstancedMesh(bodyGeo, paint, CARS), at: [local(0, 0.85, 0)] },
    { mesh: new THREE.InstancedMesh(cabinGeo, glass, CARS), at: [local(-0.3, 1.65, 0)] },
    { mesh: new THREE.InstancedMesh(wheelGeo, tyre, CARS * 4), at: [[1.35, 0.85], [1.35, -0.85], [-1.35, 0.85], [-1.35, -0.85]].map(([x, z]) => local(x, 0.38, z)) },
    { mesh: new THREE.InstancedMesh(lightGeo, headMat, CARS * 2), at: [0.6, -0.6].map(z => local(2.16, 0.95, z)) },
    { mesh: new THREE.InstancedMesh(lightGeo, tailMat, CARS * 2), at: [0.6, -0.6].map(z => local(-2.16, 0.95, z)) },
  ]
  PARTS[0].mesh.castShadow = true
  for (const part of PARTS) {
    part.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    part.mesh.frustumCulled = false
    scene.add(part.mesh)
  }
  const cars = []
  for (let i = 0; i < CARS; i++) {
    const f = {}
    spawn(f)
    cars.push(f)
    PARTS[0].mesh.setColorAt(i, PAINTS[Math.floor(rand() * PAINTS.length)])
  }
  const carM = new THREE.Matrix4()
  const partM = new THREE.Matrix4()
  const cq = new THREE.Quaternion()
  const cp = new THREE.Vector3()
  const cs = new THREE.Vector3(PROP, PROP, PROP)
  const yAxis = new THREE.Vector3(0, 1, 0)
  updaters.push(dt => {
    cars.forEach((f, i) => {
      const o = advance(f, dt)
      carM.compose(cp.set(o.x, 0.25, o.z), cq.setFromAxisAngle(yAxis, o.a), cs)
      for (const part of PARTS) part.at.forEach((m, j) => part.mesh.setMatrixAt(i * part.at.length + j, partM.multiplyMatrices(carM, m)))
    })
    for (const part of PARTS) part.mesh.instanceMatrix.needsUpdate = true
  })

  // ---------- flying cars ----------
  const flyBody = new THREE.CapsuleGeometry(0.75, 2.6, 6, 16)
  flyBody.rotateZ(Math.PI / 2)
  flyBody.scale(1, 0.62, 1)
  const canopyGeo = new THREE.SphereGeometry(0.75, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2)
  canopyGeo.scale(1.7, 0.8, 1)
  const podGeo = new THREE.CylinderGeometry(0.32, 0.4, 1.4, 14)
  podGeo.rotateZ(Math.PI / 2)
  const glowGeo = new THREE.BoxGeometry(3.4, 0.06, 1.2)
  const exhaustGeo = new THREE.CircleGeometry(0.3, 16)
  exhaustGeo.rotateY(-Math.PI / 2)
  const hull = ['#e9eef5', '#1b1f2a', '#c0c8d4', '#2a2f45', '#f4f4f4'].map(c => new THREE.MeshStandardMaterial({ color: c, metalness: 0.85, roughness: 0.2 }))
  const NEON = ['#00e5ff', '#ff2bd6', '#7cff4f', '#ffb000', '#8a5cff']
  const neonMats = NEON.map(c => new THREE.MeshBasicMaterial({ color: c }))
  const exhaustMat = new THREE.MeshBasicMaterial({ color: 0x7fd0ff })
  function flyer() {
    const g = new THREE.Group()
    g.add(new THREE.Mesh(flyBody, pick(hull)))
    const can = new THREE.Mesh(canopyGeo, glass)
    can.position.set(0.3, 0.25, 0)
    g.add(can)
    const n = pick(neonMats)
    const under = new THREE.Mesh(glowGeo, n)
    under.position.y = -0.48
    g.add(under)
    for (const s of [-1, 1]) {
      const pod = new THREE.Mesh(podGeo, pick(hull))
      pod.position.set(-1.0, -0.05, s * 1.15)
      const ex = new THREE.Mesh(exhaustGeo, exhaustMat)
      ex.position.set(-1.71, -0.05, s * 1.15)
      g.add(pod, ex)
    }
    const hl = new THREE.Mesh(lightGeo, headMat)
    hl.position.set(2.05, 0, 0)
    g.add(hl)
    scene.add(g)
    return { g, trail: new Trail(scene, 0x2f8fff) }
  }
  const lanes = []
  for (let i = 0; i < 12; i++) {
    const axis = i % 2 ? 'z' : 'x'
    const span = axis === 'x' ? [BOUNDS.minZ, BOUNDS.maxZ] : [BOUNDS.minX, BOUNDS.maxX]
    lanes.push({ axis, at: span[0] + (span[1] - span[0]) * ((Math.floor(i / 2) + 0.5) / 6) + (rand() - 0.5) * 60, y: 122 + rand() * 50, dir: i % 4 < 2 ? 1 : -1 })
  }
  const LANE_MIN = Math.min(BOUNDS.minX, BOUNDS.minZ) - 150
  const LANE_MAX = Math.max(BOUNDS.maxX, BOUNDS.maxZ) + 150
  const LANE_LEN = LANE_MAX - LANE_MIN
  const sky = []
  for (const lane of lanes) for (let i = 0; i < 3; i++) sky.push({ f: flyer(), lane, s: LANE_MIN + ((i + rand() * 0.5) / 3) * LANE_LEN, speed: 26 + rand() * 14, ph: rand() * 6 })
  const orbit = []
  for (let i = 0; i < 6; i++) orbit.push({ f: flyer(), r: [34, 42, 50][i % 3], y: [150, 175, 125][i % 3], a: i * 1.05, speed: (i % 2 ? -1 : 1) * (0.32 + rand() * 0.18) })
  const taxis = []
  // air taxis follow the streets at rooftop height
  for (let i = 0; i < 14; i++) {
    const t = { f: flyer(), speedScale: 2.2, ph: rand() * 6, y: 34 + rand() * 14 }
    spawn(t)
    t.off = 0
    taxis.push(t)
  }

  const head = new THREE.Vector3()
  const back = new THREE.Vector3()
  function place(f, x, y, z, a, bank, camPos, glow) {
    f.g.position.set(x, y, z)
    f.g.rotation.set(bank, a, 0, 'YXZ')
    // trail starts at the exhaust, behind the car
    back.set(-Math.cos(a), 0, Math.sin(a))
    head.set(x, y - 0.05, z).addScaledVector(back, 1.9)
    f.trail.update(head, camPos, glow)
  }
  updaters.push((dt, t, k, camPos) => {
    const glow = 0.55 + 0.45 * k
    for (const c of sky) {
      c.s += c.speed * dt * c.lane.dir
      if (c.s > LANE_MAX) c.s -= LANE_LEN
      if (c.s < LANE_MIN) c.s += LANE_LEN
      const y = c.lane.y + Math.sin(t * 1.3 + c.ph) * 0.6
      if (c.lane.axis === 'x') place(c.f, c.s, y, c.lane.at, c.lane.dir > 0 ? 0 : Math.PI, 0, camPos, glow)
      else place(c.f, c.lane.at, y, c.s, c.lane.dir > 0 ? -Math.PI / 2 : Math.PI / 2, 0, camPos, glow)
    }
    for (const c of orbit) {
      c.a += c.speed * dt
      const x = BURJ.x + Math.cos(c.a) * c.r
      const z = BURJ.z - Math.sin(c.a) * c.r
      const heading = c.a + (c.speed > 0 ? Math.PI / 2 : -Math.PI / 2)
      place(c.f, x, c.y + Math.sin(t + c.a) * 1.5, z, heading, c.speed > 0 ? 0.3 : -0.3, camPos, glow)
    }
    for (const c of taxis) {
      const o = advance(c, dt)
      c.off = 0
      place(c.f, o.x, c.y + Math.sin(t * 1.1 + c.ph) * 1.2, o.z, o.a, 0, camPos, glow)
    }
    for (const n of nightLights) n.mat.emissiveIntensity = n.day + (n.night - n.day) * k
  })

  return {
    update(dt, t, k, camPos) {
      for (const u of updaters) u(dt, t, k, camPos)
    },
  }
}
