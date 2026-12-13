import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { createSky } from './sky.js'
import { buildCity, heightAt, BURJ } from './city.js'
import { createTraffic } from './vehicles.js'

const lerp = (a, b, t) => a + (b - a) * t

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
// shadows are refreshed once per frame (not again for the lake reflection pass)
renderer.shadowMap.autoUpdate = false
document.getElementById('app').appendChild(renderer.domElement)

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.3, 9000)
camera.position.set(330, 150, 470)

const sky = createSky(scene, renderer)
const city = buildCity(scene)
const traffic = createTraffic(scene, city)

// ---------- post-processing ----------
const composer = new EffectComposer(renderer)
composer.addPass(new RenderPass(scene, camera))
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.2, 0.55, 0.9)
composer.addPass(bloom)
composer.addPass(new OutputPass())

// ---------- day / night ----------
const saved = localStorage.getItem('dubai-daynight')
let target = saved === 'day' ? 0 : 1
let night = target
const dnBtn = document.getElementById('btn-daynight')
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
function renderDayNightButton() {
  dnBtn.innerHTML = target > 0.5 ? MOON + 'Night' : SUN + 'Day'
}
renderDayNightButton()
dnBtn.addEventListener('click', () => {
  target = target > 0.5 ? 0 : 1
  localStorage.setItem('dubai-daynight', target > 0.5 ? 'night' : 'day')
  renderDayNightButton()
})

// ---------- controls ----------
const orbit = new OrbitControls(camera, renderer.domElement)
orbit.target.set(BURJ.x + 30, 70, BURJ.z + 60)
orbit.enableDamping = true
orbit.dampingFactor = 0.06
orbit.maxPolarAngle = Math.PI * 0.49
orbit.minDistance = 12
orbit.maxDistance = 2400
orbit.autoRotateSpeed = 0.35
orbit.update()

const fps = new PointerLockControls(camera, document.body)
const keys = {}
window.addEventListener('keydown', e => {
  keys[e.code] = true
  if (e.code === 'KeyN') dnBtn.click()
})
window.addEventListener('keyup', e => (keys[e.code] = false))

let mode = 'orbit'
const hint = document.getElementById('hint')
const HINTS = {
  orbit: 'Drag to look around · right-drag to pan · scroll to zoom · N for day/night',
  walk: 'Click to start · WASD to walk · Shift to run · mouse to look · Esc to release',
  fly: 'Click to start · WASD to fly · Q/E down/up · Shift for speed · Esc to release',
  walkDrag: 'Drag to look · WASD to walk · Shift to run',
  flyDrag: 'Drag to look · WASD to fly · Q/E down/up · Shift for speed',
}
function setMode(m) {
  mode = m
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === m))
  hint.textContent = HINTS[m !== 'orbit' && dragLook ? m + 'Drag' : m]
  orbit.enabled = m === 'orbit'
  if (m === 'orbit') {
    fps.unlock()
    camera.position.set(330, 150, 470)
    orbit.target.set(BURJ.x + 30, 70, BURJ.z + 60)
    orbit.update()
  } else if (m === 'walk') {
    orbit.autoRotate = false
    tourBtn.classList.remove('active')
    // start on the lake promenade, looking across the water at the Burj
    const [sx, sz] = city.shorePoint(60, 200)
    camera.position.set(sx, 1.1, sz)
    camera.lookAt(BURJ.x, 90, BURJ.z)
  } else {
    orbit.autoRotate = false
    tourBtn.classList.remove('active')
    camera.position.set(60, 70, 320)
    camera.lookAt(BURJ.x, 90, BURJ.z)
  }
}
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)))
// Pointer lock is refused in some places (embedded frames, previews, some mobiles).
// Request it ourselves so the refusal can be caught, and fall back to drag-to-look.
document.removeEventListener('pointerlockerror', fps._onPointerlockError)
let dragLook = false
function useDragLook() {
  dragLook = true
  hint.textContent = HINTS[mode + 'Drag']
}
renderer.domElement.addEventListener('click', () => {
  if (mode === 'orbit' || fps.isLocked || dragLook) return
  if (!document.body.requestPointerLock) return useDragLook()
  try {
    const p = document.body.requestPointerLock()
    if (p && p.catch) p.catch(useDragLook)
  } catch {
    useDragLook()
  }
})
document.addEventListener('pointerlockerror', useDragLook)
const look = new THREE.Euler(0, 0, 0, 'YXZ')
let dragging = null
renderer.domElement.addEventListener('pointerdown', e => {
  if (mode !== 'orbit' && dragLook) dragging = { x: e.clientX, y: e.clientY }
})
window.addEventListener('pointerup', () => (dragging = null))
window.addEventListener('pointermove', e => {
  if (!dragging || mode === 'orbit') return
  look.setFromQuaternion(camera.quaternion)
  look.y -= (e.clientX - dragging.x) * 0.004
  look.x = THREE.MathUtils.clamp(look.x - (e.clientY - dragging.y) * 0.004, -1.5, 1.5)
  camera.quaternion.setFromEuler(look)
  dragging = { x: e.clientX, y: e.clientY }
})
const tourBtn = document.getElementById('btn-tour')
tourBtn.addEventListener('click', () => {
  if (mode !== 'orbit') setMode('orbit')
  orbit.autoRotate = !orbit.autoRotate
  tourBtn.classList.toggle('active', orbit.autoRotate)
})
setMode('orbit')
window.__view = { camera, orbit, setNight: v => (target = v) } // for debugging in the console

// movement for walk / fly
const EYE = 1.1 // eye height at map scale
const fwd = new THREE.Vector3()
const right = new THREE.Vector3()
const move = new THREE.Vector3()
function moveFirstPerson(dt) {
  const flying = mode === 'fly'
  // the map is at about 1:3 scale, so walking speeds are scaled down to match
  const speed = flying ? (keys.ShiftLeft || keys.ShiftRight ? 120 : 35) : keys.ShiftLeft || keys.ShiftRight ? 8 : 2.5
  camera.getWorldDirection(fwd)
  if (!flying) fwd.y = 0
  fwd.normalize()
  right.crossVectors(fwd, camera.up).normalize()
  move.set(0, 0, 0)
  if (keys.KeyW || keys.ArrowUp) move.add(fwd)
  if (keys.KeyS || keys.ArrowDown) move.sub(fwd)
  if (keys.KeyD || keys.ArrowRight) move.add(right)
  if (keys.KeyA || keys.ArrowLeft) move.sub(right)
  if (flying && keys.KeyE) move.y += 1
  if (flying && keys.KeyQ) move.y -= 1
  if (move.lengthSq() > 0) camera.position.addScaledVector(move.normalize(), speed * dt)
  const ground = heightAt(camera.position.x, camera.position.z)
  if (flying) {
    camera.position.y = Math.max(camera.position.y, ground + 1.5)
  } else {
    camera.position.y = ground + EYE
    // keep the walker out of buildings
    city.resolve(camera.position, 0.4, ground)
  }
}

// ---------- loop ----------
const clock = new THREE.Clock()
let t = 0
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05)
  t += dt
  night += Math.sign(target - night) * Math.min(Math.abs(target - night), dt * 0.35)

  const focus = mode === 'orbit' ? orbit.target : camera.position
  const span = mode === 'orbit' ? camera.position.distanceTo(orbit.target) : 150
  sky.setFocus(focus, span)
  sky.setNight(night, t)
  city.water.material.uniforms.sunDirection.value.copy(sky.sunDir)
  city.water.material.uniforms.sunColor.value.setScalar(lerp(1, 0.25, night))
  renderer.toneMappingExposure = lerp(0.36, 0.8, night)
  // bloom only as dusk falls: the bright day sky would smear a white haze over everything
  const bk = Math.max(0, (night - 0.4) / 0.6)
  bloom.enabled = bk > 0.01
  bloom.strength = 0.55 * bk
  bloom.threshold = 0.62
  bloom.radius = lerp(0.45, 0.5, night)

  city.update(dt, t, night)
  traffic.update(dt, t, night, camera.position)

  if (mode === 'orbit') orbit.update()
  else if (fps.isLocked || dragLook) moveFirstPerson(dt)

  renderer.shadowMap.needsUpdate = true
  composer.render()
  requestAnimationFrame(frame)
}
city.ready
  .catch(err => console.error('Burj model failed to load', err))
  .finally(() => {
    requestAnimationFrame(frame)
    setTimeout(() => document.getElementById('loader').classList.add('done'), 150)
  })

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
  composer.setSize(window.innerWidth, window.innerHeight)
})
