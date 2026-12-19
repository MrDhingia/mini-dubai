import * as THREE from 'three'
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js'

// Twinkling white lights spread over the surface of an object (the Burj Khalifa at night).
// Each light flashes briefly at its own random rhythm, like the tower's LED sparkle.
export function createSparkle(object, count, uniforms) {
  object.updateMatrixWorld(true)
  const meshes = []
  object.traverse(m => { if (m.isMesh) meshes.push(m) })
  // share the lights between meshes by their surface area
  const areas = meshes.map(m => {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, p = g.attributes.position, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
    let s = 0
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(p, i + 1).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(p, i + 2).applyMatrix4(m.matrixWorld)
      s += b.sub(a).cross(c.sub(a)).length() / 2
    }
    return s
  })
  const total = areas.reduce((x, y) => x + y, 0)
  const pos = new Float32Array(count * 3), seed = new Float32Array(count * 2)
  const p = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3()
  let k = 0
  meshes.forEach((m, mi) => {
    const want = mi === meshes.length - 1 ? count - k : Math.round(count * areas[mi] / total)
    const sampler = new MeshSurfaceSampler(m).build()
    nm.getNormalMatrix(m.matrixWorld)
    for (let i = 0; i < want && k < count; i++, k++) {
      sampler.sample(p, n)
      p.applyMatrix4(m.matrixWorld); n.applyMatrix3(nm).normalize()
      p.addScaledVector(n, 0.6)   // just off the facade
      if (p.y > 640) { i--; k--; continue }   // keep the bare spire clean
      pos.set([p.x, p.y, p.z], k * 3)
      seed.set([Math.random() * 100, 0.6 + Math.random() * 2.2], k * 2)
    }
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 2))
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: uniforms.uTime, uNight: uniforms.uNight, uScale: { value: 800 } },
    vertexShader: /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec2 seed;
uniform float uTime, uNight, uScale;
varying float vB; varying float vFlash; varying vec3 vCol;
void main(){
  float s = sin(uTime * seed.y * 2.3 + seed.x);
  float flash = pow(max(s, 0.0), 36.0);                       // short bright flashes
  float glint = 0.06 + 0.05 * sin(uTime * 0.9 + seed.x * 3.0); // soft steady shimmer
  vFlash = flash;
  vB = flash * mix(3.0, 5.0, uNight) + glint * uNight;   // by day only the flashes show
  // mostly white, some with a hint of rainbow "fire" like a cut diamond
  float h = fract(seed.x * 0.618);
  vec3 fire = 0.62 + 0.38 * cos(6.2831 * (h + vec3(0.0, 0.33, 0.67)));
  vCol = mix(vec3(1.0, 0.99, 0.97), fire, step(0.55, fract(seed.x * 1.37)) * 0.55);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = (1.7 + flash * 6.5) * uScale / max(-mv.z, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
varying float vB; varying float vFlash; varying vec3 vCol;
void main(){
  #include <logdepthbuf_fragment>
  if (vB < 0.004) discard;
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float core = smoothstep(0.22, 0.0, d);
  // four-pointed star rays plus a fainter diagonal pair
  float rays = exp(-abs(c.x) * 48.0) * exp(-abs(c.y) * 5.0) + exp(-abs(c.y) * 48.0) * exp(-abs(c.x) * 5.0);
  vec2 r = vec2(c.x + c.y, c.x - c.y) * 0.7071;
  rays += 0.45 * (exp(-abs(r.x) * 60.0) * exp(-abs(r.y) * 9.0) + exp(-abs(r.y) * 60.0) * exp(-abs(r.x) * 9.0));
  float star = core + rays * (0.25 + vFlash);
  gl_FragColor = vec4(vCol * vB, star * min(vB, 1.0));
}`,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false; points.renderOrder = 9
  return { points, update: () => { mat.uniforms.uScale.value = innerHeight * 1.2 } }
}
