import * as THREE from 'three'

// Soft round particles with per-particle colour, alpha and size, in world units.
// Includes the log-depth chunks because the renderer uses a logarithmic depth buffer.
const VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 pcolor;
attribute float palpha;
attribute float psize;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
void main(){
  vColor = pcolor; vAlpha = palpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = psize * uScale / max(-mv.z, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`
const FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
uniform float uGain;
void main(){
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(vColor * uGain, a * vAlpha);
}`

class Particles {
  constructor(max, scene) {
    this.max = max; this.n = 0; this.head = 0
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3)
    this.col = new Float32Array(max * 3); this.alpha = new Float32Array(max); this.size = new Float32Array(max)
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max); this.baseSize = new Float32Array(max)
    this.drag = new Float32Array(max); this.grav = new Float32Array(max)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('palpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7)
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: 800 }, uGain: { value: 1 } },
    })
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false
    scene.add(this.points)
  }
  spawn(p, v, color, size, life, grav = 9.8, drag = 0) {
    const i = this.head; this.head = (this.head + 1) % this.max; this.n = Math.min(this.n + 1, this.max)
    this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set([v.x, v.y, v.z], i * 3); this.col.set([color.r, color.g, color.b], i * 3)
    this.baseSize[i] = size; this.life[i] = life; this.maxLife[i] = life; this.grav[i] = grav; this.drag[i] = drag
  }
  update(dt, up) {
    const { pos, vel, life, maxLife, alpha, size, baseSize, grav, drag } = this
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { alpha[i] = 0; continue }
      life[i] -= dt
      const k = i * 3, dr = Math.max(0, 1 - drag[i] * dt), g = grav[i] * dt
      vel[k] = vel[k] * dr - up.x * g; vel[k + 1] = vel[k + 1] * dr - up.y * g; vel[k + 2] = vel[k + 2] * dr - up.z * g
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt
      const t = Math.max(0, life[i] / maxLife[i])
      alpha[i] = Math.min(1, t * 2.5); size[i] = baseSize[i] * (0.5 + 0.5 * t)
    }
    const a = this.points.geometry.attributes
    a.position.needsUpdate = a.pcolor.needsUpdate = a.palpha.needsUpdate = a.psize.needsUpdate = true
  }
}

/**
 * Shows over Downtown: the fountain on Burj Lake, fireworks around the Burj, and searchlights.
 * `frame` gives positions in scene space: { up, east, north, ground(lat,lon)->Vector3, burjTop }
 */
export function createFX(scene, frame) {
  const fx = { fountain: false, fireworks: false, lights: false, night: 0 }
  const water = new Particles(26000, scene)
  const sparks = new Particles(36000, scene)
  const tmpV = new THREE.Vector3(), tmpP = new THREE.Vector3(), col = new THREE.Color()

  // ---- fountain jets along the arc ----
  let jets = []
  fx.setFountainArc = pts => {
    const curve = new THREE.CatmullRomCurve3(pts)
    jets = curve.getSpacedPoints(55).map(p => p.clone())
  }
  let fT = 0, emitAcc = 0
  function patternHeight(i, t) {
    const n = jets.length, x = i / (n - 1), phase = Math.floor(t / 9) % 4, k = (t % 9) / 9
    switch (phase) {
      case 0: return 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.2 - x * 9)) // travelling wave
      case 1: return (i % 2 === (Math.floor(t * 1.5) % 2) ? 1 : 0.25)       // alternating pulses
      case 2: return 0.3 + 0.7 * Math.exp(-Math.pow((x - 0.5) / (0.08 + 0.4 * k), 2)) // grows from the centre
      default: return 0.25 + 0.75 * Math.abs(Math.sin(t * 3 + x * 18))       // shimmering
    }
  }

  // ---- fireworks ----
  const PALETTE = [[1.6, 0.35, 0.25], [1.7, 1.25, 0.35], [0.35, 1.2, 1.7], [1.5, 0.4, 1.6], [0.5, 1.6, 0.6], [1.8, 1.8, 1.8]]
  const shells = []
  let fireAcc = 0

  // ---- searchlights ----
  const beams = new THREE.Group(); scene.add(beams)
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uOpacity: { value: 0 } },
    vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
varying float vY; uniform float uOpacity; void main(){
#include <logdepthbuf_fragment>
gl_FragColor = vec4(vec3(0.85,0.92,1.0), uOpacity * pow(1.0 - vY, 1.6) * 0.5); }`,
  })
  const beamGeo = new THREE.CylinderGeometry(13, 1.2, 2200, 20, 1, true); beamGeo.translate(0, 1100, 0); beamGeo.rotateX(0)
  const beamList = []
  fx.setBeamBases = bases => {
    beams.clear(); beamList.length = 0
    bases.forEach((p, i) => {
      const pivot = new THREE.Group(); pivot.position.copy(p)
      pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), frame.up)
      const arm = new THREE.Group(); pivot.add(arm)
      const m = new THREE.Mesh(beamGeo, beamMat); arm.add(m)
      beams.add(pivot); beamList.push({ arm, ph: i * 0.9 })
    })
  }

  // ---- Burj beacon ----
  const beacon = new Particles(1, scene)

  let t = 0
  fx.update = (dt, camDist) => {
    t += dt
    const up = frame.up, gain = 1 + fx.night * 1.4
    water.mat.uniforms.uGain.value = 0.16 + fx.night * 0.1
    sparks.mat.uniforms.uGain.value = gain
    // particle size in px depends on screen height: keep it roughly constant in world units
    const scale = innerHeight * 1.2
    water.mat.uniforms.uScale.value = sparks.mat.uniforms.uScale.value = beacon.mat.uniforms.uScale.value = scale

    // fountain
    if (fx.fountain && jets.length) {
      fT += dt; emitAcc += dt * 40
      const per = Math.floor(emitAcc); emitAcc -= per
      for (let e = 0; e < per; e++) {
        for (let i = 0; i < jets.length; i++) {
          const h = 25 + 125 * patternHeight(i, fT)
          const v0 = Math.sqrt(2 * 9.8 * h)
          tmpV.copy(up).multiplyScalar(v0 * (0.95 + Math.random() * 0.08))
          tmpV.x += (Math.random() - 0.5) * 3; tmpV.z += (Math.random() - 0.5) * 3
          col.setRGB(0.85, 0.93, 1.0)
          water.spawn(jets[i], tmpV, col, 2.2 + Math.random() * 1.6, 2 * v0 / 9.8, 9.8, 0.05)
        }
      }
    }
    water.update(dt, up)

    // fireworks
    if (fx.fireworks) {
      fireAcc += dt
      if (fireAcc > 0.45) {
        fireAcc = 0
        const ang = Math.random() * Math.PI * 2, r = 80 + Math.random() * 260
        const base = frame.burjBase.clone().addScaledVector(frame.east, Math.cos(ang) * r).addScaledVector(frame.north, Math.sin(ang) * r)
        const target = 280 + Math.random() * 420
        shells.push({ p: base, v: up.clone().multiplyScalar(Math.sqrt(2 * 70 * target)), c: PALETTE[Math.floor(Math.random() * PALETTE.length)] })
      }
    }
    for (let s = shells.length - 1; s >= 0; s--) {
      const sh = shells[s]
      sh.v.addScaledVector(up, -70 * dt); sh.p.addScaledVector(sh.v, dt)
      col.setRGB(1.4, 1.1, 0.7); sparks.spawn(sh.p, tmpV.set(0, 0, 0), col, 4, 0.5, 0, 0) // trail
      if (sh.v.dot(up) <= 0) {
        const n = 260 + Math.floor(Math.random() * 160), speed = 45 + Math.random() * 35
        for (let k = 0; k < n; k++) {
          tmpV.randomDirection().multiplyScalar(speed * (0.85 + Math.random() * 0.3))
          col.setRGB(sh.c[0], sh.c[1], sh.c[2])
          sparks.spawn(sh.p, tmpV, col, 7 + Math.random() * 4, 2.2 + Math.random() * 1.2, 6, 0.9)
        }
        shells.splice(s, 1)
      }
    }
    sparks.update(dt, up)

    // searchlights
    const target = fx.lights ? 0.16 + fx.night * 0.22 : 0
    beamMat.uniforms.uOpacity.value += (target - beamMat.uniforms.uOpacity.value) * Math.min(1, dt * 2)
    beams.visible = beamMat.uniforms.uOpacity.value > 0.003
    beamList.forEach(b => { b.arm.rotation.set(Math.sin(t * 0.45 + b.ph) * 0.42, 0, Math.cos(t * 0.37 + b.ph * 1.3) * 0.42) })

    // beacon on the Burj spire, blinking
    if (frame.burjTop) {
      beacon.pos.set([frame.burjTop.x, frame.burjTop.y, frame.burjTop.z], 0)
      const on = (t % 1.6) < 0.5
      beacon.col.set([2.2, 0.15, 0.1], 0); beacon.alpha[0] = on ? 1 : 0.08; beacon.size[0] = 14
      const a = beacon.points.geometry.attributes; a.position.needsUpdate = a.pcolor.needsUpdate = a.palpha.needsUpdate = a.psize.needsUpdate = true
    }
  }
  return fx
}
