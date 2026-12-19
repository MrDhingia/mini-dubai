import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { project, unproject, tileAt } from './geo.js'
import { LANDMARKS } from './landmarks.js'
import { createFX } from './fx.js'
import { createLegacyShow, K } from './legacy.js'
import { createSparkle } from './sparkle.js'
import { U, makeMaterials } from './materials.js'
import TileWorker from './tileWorker.js?worker'

const RADIUS = 1500            // metres of Downtown around the Burj Khalifa
const Z = 14
const DEG = Math.PI / 180
const BASE = import.meta.env.BASE_URL
const $ = id => document.getElementById(id)
const isTouch = matchMedia('(pointer: coarse)').matches
if (isTouch) document.documentElement.classList.add('touch')

/* ---------------- renderer ---------------- */
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' })
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 1.75))
renderer.setSize(innerWidth, innerHeight)
renderer.toneMapping = THREE.ACESFilmicToneMapping
$('app').appendChild(renderer.domElement)

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 120000)
const composer = new EffectComposer(renderer)
composer.addPass(new RenderPass(scene, camera))
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.5, 1.0)
composer.addPass(bloom)
composer.addPass(new OutputPass())

const waterTex = new THREE.TextureLoader().load(BASE + 'textures/waternormals.jpg')
const M = makeMaterials(waterTex)

// sky dome (follows the camera) and desert ground
const sky = new THREE.Mesh(new THREE.SphereGeometry(60000, 48, 24), M.sky)
sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky)
const ground = new THREE.Mesh(new THREE.CircleGeometry(60000, 96).rotateX(-Math.PI / 2), M.ground)
scene.add(ground)

// lights only for the Burj Khalifa model (the city uses its own shaders)
const sunLight = new THREE.DirectionalLight(0xffffff, 2.5); scene.add(sunLight)
const hemi = new THREE.HemisphereLight(0xbcd3e6, 0x8a7a60, 1); scene.add(hemi)
scene.fog = new THREE.FogExp2(0xc7d3dd, 0.0001)

/* ---------------- moods ---------------- */
const MOODS = {
  day:    { top: '#3d78c2', hor: '#bdd2e4', gnd: '#9c8d72', amb: '#8c9db3', sun: [220, 52], sunCol: '#fff1dc', sunI: 1.15, fog: '#c9d5df', den: 0.00011, night: 0, exp: 1.0 },
  golden: { top: '#2d3c78', hor: '#f2a466', gnd: '#6a5444', amb: '#7c6c7c', sun: [262, 6], sunCol: '#ffae66', sunI: 1.5, fog: '#e2a77c', den: 0.00014, night: 0.3, exp: 1.05 },
  night:  { top: '#02040d', hor: '#16223f', gnd: '#08090e', amb: '#1d2440', sun: [200, 38], sunCol: '#8ea0d4', sunI: 0.22, fog: '#121a2e', den: 0.00016, night: 1, exp: 1.0 },
}
let mood = 'day'
const pmrem = new THREE.PMREMGenerator(renderer)
const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), M.sky))
let envRT = null, burjMat = null, sparkle = null, crown = []
const fx = { night: 0 }
function setMood(name) {
  mood = name; const m = MOODS[name]
  U.uSkyTop.value.set(m.top); U.uSkyHor.value.set(m.hor); U.uSkyGnd.value.set(m.gnd); U.uAmb.value.set(m.amb)
  U.uFogCol.value.set(m.fog); U.uFogDen.value = m.den; U.uNight.value = m.night
  U.uSunCol.value.set(m.sunCol).multiplyScalar(m.sunI)
  const az = m.sun[0] * DEG, el = m.sun[1] * DEG
  U.uSun.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize()
  sunLight.position.copy(U.uSun.value).multiplyScalar(1000); sunLight.color.copy(U.uSunCol.value); sunLight.intensity = 2.6
  hemi.color.set(m.hor); hemi.groundColor.set(m.gnd); hemi.intensity = m.night ? 0.35 : 1
  scene.fog.color.set(m.fog); scene.fog.density = m.den * 0.8
  renderer.toneMappingExposure = m.exp
  if (envRT) envRT.dispose()
  envRT = pmrem.fromScene(envScene, 0, 0.1, 1000)
  if (burjMat) { burjMat.envMap = envRT.texture; burjMat.emissiveIntensity = m.night * 0.22; burjMat.needsUpdate = true }
  shows.night = m.night
  bloom.strength = 0.3 + m.night * 0.3
  document.querySelectorAll('[data-mood]').forEach(b => b.classList.toggle('on', b.dataset.mood === name))
}

/* ---------------- Burj Khalifa model ---------------- */
let burjReady = false
new GLTFLoader().load(BASE + 'models/burj_khalifa.glb', g => {
  const o = g.scene
  o.scale.setScalar(0.01)
  // centre on the spire tip (the Y-shaped plan is not centred in its bounding box), as in the old project
  o.updateMatrixWorld(true)
  const pos = [], v = new THREE.Vector3()
  o.traverse(m => { if (!m.isMesh) return; const a = m.geometry.attributes.position; for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); pos.push(v.x, v.y, v.z) } })
  let minY = Infinity, maxY = -Infinity
  for (let i = 1; i < pos.length; i += 3) { minY = Math.min(minY, pos[i]); maxY = Math.max(maxY, pos[i]) }
  const tipY = maxY - (maxY - minY) * 0.02
  let ax = 0, az = 0, n = 0
  for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] >= tipY) { ax += pos[i]; az += pos[i + 2]; n++ }
  ax /= n; az /= n
  o.position.set(-ax, -minY, -az)
  for (let i = 0; i < pos.length; i += 3) { pos[i] -= ax; pos[i + 1] -= minY; pos[i + 2] -= az }
  legacy.fitBurj(pos)
  // the showstopper: mirror-polished, faceted, with a rainbow sheen like a cut gem
  burjMat = new THREE.MeshPhysicalMaterial({
    color: 0xa9bdd4, metalness: 0.8, roughness: 0.1, flatShading: true,
    clearcoat: 1, clearcoatRoughness: 0.02,
    iridescence: 0.85, iridescenceIOR: 1.7, iridescenceThicknessRange: [220, 820],
    envMapIntensity: 1.35, emissive: 0xdde6ff, emissiveIntensity: U.uNight.value * 0.22,
  })
  if (envRT) burjMat.envMap = envRT.texture
  o.traverse(m => { if (m.isMesh) m.material = burjMat })
  scene.add(o)
  sparkle = createSparkle(o, isTouch ? 7000 : 14000, U); scene.add(sparkle.points)
  // glowing crown near the top of the tower
  const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(225,235,255,.55)'); r.addColorStop(1, 'rgba(180,200,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c) })()
  crown = [[720, 80, 0.35], [795, 46, 0.7]].map(([y, size, k]) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xe6eeff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }))
    sp.position.set(0, y, 0); sp.scale.set(size, size * 2.2, 1); sp.userData.k = k; scene.add(sp); return sp
  })
  burjReady = true; checkReady()
}, undefined, e => { console.warn('Burj model failed', e); burjReady = true; checkReady() })

/* ---------------- OpenFreeMap tiles (Downtown only) ---------------- */
const city = new THREE.Group(); scene.add(city)
const workers = Array.from({ length: Math.min(4, navigator.hardwareConcurrency || 2) }, () => new TileWorker())
const tilesWanted = []
{
  // the tiles that touch the Downtown circle
  const [lat0, lon0] = unproject(-RADIUS, -RADIUS), [lat1, lon1] = unproject(RADIUS, RADIUS)
  const [x0, y0] = tileAt(lat0, lon0, Z), [x1, y1] = tileAt(lat1, lon1, Z)
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) tilesWanted.push({ x, y })
}
let tilesDone = 0, tilesFailed = 0
const rising = []
function geom(o, size) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(o.p, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(o.n, 3))
  if (o.a) g.setAttribute('a', new THREE.BufferAttribute(o.a, size))
  if (o.uv) g.setAttribute('uv', new THREE.BufferAttribute(o.uv, 2))
  g.setIndex(new THREE.BufferAttribute(o.i, 1))
  g.computeBoundingSphere()
  return g
}
async function loadTiles() {
  let template = 'https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf'
  try { const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json(); if (tj.tiles && tj.tiles[0]) template = tj.tiles[0] } catch (e) { console.warn('tilejson', e) }
  tilesWanted.forEach((t, k) => {
    const w = workers[k % workers.length]
    const url = template.replace('{z}', Z).replace('{x}', t.x).replace('{y}', t.y)
    const id = `${t.x}/${t.y}`
    const onMsg = ({ data }) => {
      if (data.id !== id) return
      w.removeEventListener('message', onMsg)
      if (data.error) { tilesFailed++; console.warn('tile', id, data.error) }
      else {
        if (data.water.i.length) city.add(new THREE.Mesh(geom(data.water), M.water))
        if (data.green.i.length) city.add(new THREE.Mesh(geom(data.green), M.green))
        if (data.roads.i.length) city.add(new THREE.Mesh(geom(data.roads, 2), M.road))
        if (data.buildings.i.length) {
          const b = new THREE.Mesh(geom(data.buildings, 4), M.building)
          b.scale.y = 0.001; b.userData.t = -0.25 * k; rising.push(b); city.add(b)
        }
      }
      tilesDone++; checkReady()
    }
    w.addEventListener('message', onMsg)
    w.postMessage({ id, url, z: Z, x: t.x, y: t.y, radius: RADIUS })
  })
}
loadTiles()

/* ---------------- local frame + effects ---------------- */
const frame = { up: new THREE.Vector3(0, 1, 0), east: new THREE.Vector3(1, 0, 0), north: new THREE.Vector3(0, 0, -1), burjBase: new THREE.Vector3(), burjTop: new THREE.Vector3(0, 832, 0) }
const at = (lat, lon, h = 0, v = new THREE.Vector3()) => { const [x, z] = project(lat, lon); return v.set(x, h, z) }
const shows = createFX(scene, frame)
// the fountain and the blue lasers from the previous Mini Dubai project
const legacy = createLegacyShow(scene)
shows.setBeamBases([[25.1940, 55.2725], [25.1938, 55.2770], [25.1965, 55.2785], [25.1985, 55.2725], [25.1958, 55.2712], [25.1990, 55.2760]].map(([la, lo]) => at(la, lo, 2)))

/* ---------------- controls ---------------- */
const orbit = new OrbitControls(camera, renderer.domElement)
orbit.enableDamping = true; orbit.dampingFactor = 0.07
orbit.minDistance = 40; orbit.maxDistance = 5200
orbit.maxPolarAngle = Math.PI * 0.485
orbit.zoomSpeed = 1.1

function viewOf(l) {
  const target = at(l.lat, l.lon, l.look)
  const b = l.view.bearing * DEG, p = l.view.pitch * DEG, d = l.view.dist
  const pos = target.clone().add(new THREE.Vector3(Math.sin(b) * Math.cos(p) * d, Math.sin(p) * d, -Math.cos(b) * Math.cos(p) * d))
  return { pos, target }
}
let mode = 'orbit', flight = null
function flyTo(l, dur = 4) {
  const v = viewOf(l)
  flight = { p0: camera.position.clone(), t0: orbit.target.clone(), p1: v.pos, t1: v.target, k: 0, dur }
  if (mode === 'fly') setMode('orbit', true)
  document.querySelectorAll('#plist button').forEach(b => b.classList.toggle('on', b.dataset.id === l.id))
}
function stepFlight(dt) {
  if (!flight) return
  flight.k = Math.min(1, flight.k + dt / flight.dur)
  const s = flight.k * flight.k * (3 - 2 * flight.k)
  const dist = flight.p0.distanceTo(flight.p1)
  camera.position.lerpVectors(flight.p0, flight.p1, s); camera.position.y += Math.sin(Math.PI * s) * dist * 0.2
  orbit.target.lerpVectors(flight.t0, flight.t1, s)
  camera.lookAt(orbit.target)
  if (flight.k >= 1) flight = null
}

const keys = new Set(), look = new THREE.Euler(0, 0, 0, 'YXZ')
const touchMove = { x: 0, y: 0 }; let touchUp = false, touchDown = false
let tour = null
function setMode(m, quiet) {
  mode = m
  if (m !== 'orbit') flight = null
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m))
  document.documentElement.classList.toggle('fly', m === 'fly')
  orbit.enabled = m !== 'fly'
  orbit.autoRotate = false
  if (m === 'fly') { look.setFromQuaternion(camera.quaternion); $('hint').textContent = isTouch ? '' : 'Drag to look · WASD to fly · Q/E down/up · Shift for speed' }
  else $('hint').textContent = 'Drag to orbit · right-drag to pan · scroll to zoom'
  if (m === 'tour') startTour(); else tour = null
  if (m === 'orbit' && !quiet) {
    const dir = camera.getWorldDirection(new THREE.Vector3())
    const t = dir.y < -0.05 ? Math.min(camera.position.y / -dir.y, 3000) : 600
    orbit.target.copy(camera.position).addScaledVector(dir, t)
  }
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode))
addEventListener('keydown', e => {
  keys.add(e.code)
  if (!$('intro').classList.contains('out')) return
  if (e.code === 'KeyF') setMode(mode === 'fly' ? 'orbit' : 'fly')
  if (e.code === 'KeyN') setMood(mood === 'night' ? 'day' : 'night')
})
addEventListener('keyup', e => keys.delete(e.code))
addEventListener('blur', () => keys.clear())

let joyId = null, lookId = null, joyO = null, lookLast = null
const joy = $('joy')
renderer.domElement.addEventListener('pointerdown', e => {
  if (tour) setMode('orbit', true)
  flight = null
  if (mode !== 'fly') return
  if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.45 && joyId === null) {
    joyId = e.pointerId; joyO = { x: e.clientX, y: e.clientY }
    joy.style.left = e.clientX + 'px'; joy.style.top = e.clientY + 'px'; joy.classList.remove('hide')
  } else { lookId = e.pointerId; lookLast = { x: e.clientX, y: e.clientY } }
})
addEventListener('pointermove', e => {
  if (mode !== 'fly') return
  if (e.pointerId === joyId) {
    let dx = (e.clientX - joyO.x) / 50, dy = (e.clientY - joyO.y) / 50; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l }
    touchMove.x = dx; touchMove.y = dy; joy.firstElementChild.style.transform = `translate(${dx * 36}px,${dy * 36}px)`
  } else if (e.pointerId === lookId) {
    const k = e.pointerType === 'touch' ? 0.005 : 0.0035
    look.y -= (e.clientX - lookLast.x) * k; look.x = THREE.MathUtils.clamp(look.x - (e.clientY - lookLast.y) * k, -1.5, 1.5)
    lookLast = { x: e.clientX, y: e.clientY }
  }
})
const endPtr = e => {
  if (e.pointerId === joyId) { joyId = null; touchMove.x = touchMove.y = 0; joy.classList.add('hide'); joy.firstElementChild.style.transform = '' }
  if (e.pointerId === lookId) lookId = null
}
addEventListener('pointerup', endPtr); addEventListener('pointercancel', endPtr)
const hold = (id, fn) => { const el = $(id); el.addEventListener('pointerdown', e => { e.preventDefault(); fn(true) }); ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => el.addEventListener(t, () => fn(false))) }
hold('bup', v => touchUp = v); hold('bdn', v => touchDown = v)

const fwd = new THREE.Vector3(), side = new THREE.Vector3()
function stepFly(dt) {
  camera.quaternion.setFromEuler(look)
  let f = 0, s = 0, u = 0
  if (keys.has('KeyW') || keys.has('ArrowUp')) f++
  if (keys.has('KeyS') || keys.has('ArrowDown')) f--
  if (keys.has('KeyD') || keys.has('ArrowRight')) s++
  if (keys.has('KeyA') || keys.has('ArrowLeft')) s--
  if (keys.has('KeyE') || keys.has('Space') || touchUp) u++
  if (keys.has('KeyQ') || keys.has('KeyC') || touchDown) u--
  f -= touchMove.y; s += touchMove.x
  const speed = THREE.MathUtils.clamp(camera.position.y * 0.5, 20, 300) * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1)
  camera.getWorldDirection(fwd); side.crossVectors(fwd, frame.up).normalize()
  camera.position.addScaledVector(fwd, f * speed * dt).addScaledVector(side, s * speed * dt); camera.position.y += u * speed * dt
  keepInside()
}
function keepInside() {
  camera.position.y = Math.max(camera.position.y, 3)
  const r = Math.hypot(camera.position.x, camera.position.z), max = RADIUS * 3
  if (r > max) { camera.position.x *= max / r; camera.position.z *= max / r }
  const tr = Math.hypot(orbit.target.x, orbit.target.z)
  if (tr > RADIUS) { orbit.target.x *= RADIUS / tr; orbit.target.z *= RADIUS / tr }
  if (orbit.target.y < 0) orbit.target.y = 0
}

/* ---------------- tour ---------------- */
const TOUR = ['burj', 'fountain', 'opera', 'souk', 'mall', 'address']
function startTour() { tour = { i: -1, wait: 0 }; nextStop() }
function nextStop() {
  tour.i = (tour.i + 1) % TOUR.length
  const l = LANDMARKS.find(x => x.id === TOUR[tour.i])
  flyTo(l, 5); tour.wait = 0; toast(l.name)
}
function stepTour(dt) {
  if (!tour) return
  if (flight) { orbit.autoRotate = false; return }
  orbit.autoRotate = true; orbit.autoRotateSpeed = 1.3
  tour.wait += dt
  if (tour.wait > 8) nextStop()
}

/* ---------------- landmarks list + labels ---------------- */
$('plist').innerHTML = LANDMARKS.map(l => `<button data-id="${l.id}">${l.name}<small>${l.sub}</small></button>`).join('')
const go = l => { if (mode === 'tour') setMode('orbit', true); flyTo(l); toast(l.name) }
document.querySelectorAll('#plist button').forEach(b => b.onclick = () => go(LANDMARKS.find(x => x.id === b.dataset.id)))
const labels = LANDMARKS.map(l => {
  const el = document.createElement('div'); el.className = 'lab'; el.innerHTML = `<b>${l.name}</b><i></i>`
  el.onclick = () => go(l); $('labels').appendChild(el)
  return { el, p: at(l.lat, l.lon, l.label) }
})
const proj = new THREE.Vector3()
function updateLabels() {
  const w = innerWidth, h = innerHeight
  labels.forEach(o => {
    proj.copy(o.p).project(camera)
    const d = camera.position.distanceTo(o.p)
    const vis = proj.z < 1 && Math.abs(proj.x) < 1.1 && Math.abs(proj.y) < 1.1 && d > 60 && d < 6000
    if (!vis) { o.el.style.opacity = 0; o.el.style.pointerEvents = 'none'; return }
    o.el.style.opacity = THREE.MathUtils.clamp((6000 - d) / 2000, 0, 1)
    o.el.style.pointerEvents = 'auto'
    o.el.style.transform = `translate(${(proj.x * 0.5 + 0.5) * w}px,${(-proj.y * 0.5 + 0.5) * h}px) translate(-50%,-100%)`
  })
}

/* ---------------- shows + moods UI ---------------- */
function toggleShow(id, key) { shows[key] = !shows[key]; $(id).classList.toggle('on', shows[key]) }
const lm = id => LANDMARKS.find(l => l.id === id)
let fountainOn = true; $('sfountain').classList.add('on')
$('sfountain').onclick = () => {
  fountainOn = !fountainOn; $('sfountain').classList.toggle('on', fountainOn)
  const f = legacy.fountain; f.mesh.visible = f.feet.visible = f.mist.visible = fountainOn
  if (fountainOn) { flyTo(lm('fountain')); toast('The Dubai Fountain') }
}
$('sfire').onclick = () => { toggleShow('sfire', 'fireworks'); if (shows.fireworks) { if (mood === 'day') setMood('night'); flyTo(lm('burj')); toast('Fireworks over the Burj') } }
let moodBeforeLasers = 'day'
$('slights').onclick = () => {
  legacy.lasersOn = !legacy.lasersOn; $('slights').classList.toggle('on', legacy.lasersOn)
  if (legacy.lasersOn) {
    moodBeforeLasers = mood; if (mood !== 'night') setMood('night')
    flyTo({ id: 'lasers', lat: 25.19720, lon: 55.27437, look: 103 * K, view: { dist: 300 * K, bearing: 90, pitch: 23 } })
    toast('Laser show on the Burj Khalifa')
  } else if (moodBeforeLasers !== 'night') setMood(moodBeforeLasers)
}
document.querySelectorAll('[data-mood]').forEach(b => b.onclick = () => setMood(b.dataset.mood))

const toastEl = $('toast'); let toastT
function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 2200) }

function updateCoords() {
  const [lat, lon] = unproject(camera.position.x, camera.position.z), alt = camera.position.y
  $('coords').textContent = `${lat.toFixed(4)}° N · ${lon.toFixed(4)}° E · ${alt < 1000 ? Math.round(alt) + ' m' : (alt / 1000).toFixed(1) + ' km'}`
}

/* ---------------- intro ---------------- */
const enterBtn = $('enter')
let ready = false
function checkReady() {
  const p = (tilesDone + (burjReady ? 1 : 0)) / (tilesWanted.length + 1)
  $('pbar').style.width = Math.max(8, p * 100) + '%'
  $('plbl').textContent = tilesFailed ? 'Some map tiles could not load. Check your connection and reload.' : p < 1 ? `Building Downtown · ${Math.round(p * 100)}%` : 'Downtown is ready'
  if (p >= 1 && !ready) { ready = true; enterBtn.disabled = false; enterBtn.textContent = 'Enter Downtown' }
}
enterBtn.onclick = () => {
  $('intro').classList.add('out'); $('hud').classList.remove('hide')
  orbit.autoRotate = false
  flyTo(LANDMARKS[0], 4.5)
}
// intro: slow circle around the Burj
camera.position.set(-2200, 900, 1900); orbit.target.set(0, 220, 0)
orbit.autoRotate = true; orbit.autoRotateSpeed = 0.5

/* ---------------- loop ---------------- */
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight)
})
setMood('day')
const timer = new THREE.Timer(); timer.connect(document)
let frameN = 0
renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05)
  frameN++
  U.uTime.value += dt
  if (mode === 'fly') stepFly(dt)
  else { stepFlight(dt); stepTour(dt); if (!flight) orbit.update(); keepInside() }
  sky.position.copy(camera.position)
  for (let i = rising.length - 1; i >= 0; i--) {
    const b = rising[i]; b.userData.t += dt
    const k = THREE.MathUtils.clamp(b.userData.t / 1.6, 0, 1)
    b.scale.y = Math.max(0.001, 1 - Math.pow(1 - k, 3))
    if (k >= 1) rising.splice(i, 1)
  }
  shows.update(dt)
  legacy.update(U.uTime.value, U.uNight.value)
  if (sparkle) sparkle.update()
  crown.forEach(sp => { sp.material.opacity = sp.userData.k * U.uNight.value * (0.85 + 0.15 * Math.sin(U.uTime.value * 1.3)) })
  if ($('intro').classList.contains('out')) {
    updateLabels()
    if (frameN % 15 === 0) updateCoords()
  }
  composer.render()
})
window.__dubai = { camera, orbit, city, scene, setMood, flyTo, LANDMARKS, shows, at, U }
