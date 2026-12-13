// Sky, sun, moon, stars, fog and reflections. setNight(k) blends 0 = day .. 1 = night.
import * as THREE from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import * as T from './textures.js'

const lerp = (a, b, t) => a + (b - a) * t

export function createSky(scene, renderer) {
  // Physically based daytime sky with clouds
  const sky = new Sky()
  window.__sky = sky // handy for tuning in the console
  sky.scale.setScalar(4500)
  const u = sky.material.uniforms
  u.turbidity.value = 2.6
  u.rayleigh.value = 2.2
  u.mieCoefficient.value = 0.003
  u.mieDirectionalG.value = 0.82
  u.cloudCoverage.value = 0.12
  u.cloudDensity.value = 0.22
  scene.add(sky)

  // Night dome drawn over the day sky, fading in with the night factor
  const nightMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { opacity: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vDir; uniform float opacity;
      void main(){
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 zenith = vec3(0.012, 0.022, 0.07);
        vec3 mid = vec3(0.035, 0.06, 0.16);
        vec3 glow = vec3(0.20, 0.13, 0.22); // city glow on the horizon
        vec3 col = mix(glow, mid, smoothstep(0.0, 0.18, h));
        col = mix(col, zenith, smoothstep(0.18, 0.9, h));
        if (h < 0.0) col = mix(glow, vec3(0.02, 0.02, 0.04), smoothstep(0.0, -0.2, h));
        gl_FragColor = vec4(col, opacity);
      }`,
  })
  const nightDome = new THREE.Mesh(new THREE.SphereGeometry(4400, 48, 24), nightMat)
  nightDome.renderOrder = 1
  scene.add(nightDome)

  // Stars
  const starGeo = new THREE.BufferGeometry()
  const pos = []
  const col = []
  for (let i = 0; i < 4000; i++) {
    const v = new THREE.Vector3(T.rand() * 2 - 1, T.rand() * 0.95 + 0.03, T.rand() * 2 - 1).normalize().multiplyScalar(4200)
    pos.push(v.x, v.y, v.z)
    const b = 0.5 + Math.pow(T.rand(), 3) * 1.5
    const tint = T.rand()
    col.push(b * (tint < 0.2 ? 1 : 0.85), b * 0.9, b * (tint > 0.8 ? 1.1 : 0.95))
  }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  starGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  const starMat = new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false })
  const stars = new THREE.Points(starGeo, starMat)
  stars.renderOrder = 2
  scene.add(stars)

  // Moon
  const moonDir = new THREE.Vector3(-0.45, 0.55, -0.7).normalize()
  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.radial(), color: 0x9fb6ff, transparent: true, opacity: 0, depthWrite: false, fog: false }))
  moonGlow.scale.setScalar(900)
  moonGlow.position.copy(moonDir).multiplyScalar(4000)
  moonGlow.renderOrder = 3
  const moon = new THREE.Mesh(new THREE.CircleGeometry(70, 48), new THREE.MeshBasicMaterial({ color: 0xf4f1e4, transparent: true, opacity: 0, fog: false, depthWrite: false }))
  moon.position.copy(moonDir).multiplyScalar(3990)
  moon.lookAt(0, 0, 0)
  moon.renderOrder = 4
  scene.add(moonGlow, moon)

  // Lights
  const sun = new THREE.DirectionalLight(0xfff0dc, 3)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  const sc = sun.shadow.camera
  sc.left = sc.bottom = -230
  sc.right = sc.top = 230
  sc.near = 10
  sc.far = 1200
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.6
  scene.add(sun, sun.target)
  const moonLight = new THREE.DirectionalLight(0x9db4ff, 0)
  moonLight.position.copy(moonDir).multiplyScalar(500)
  scene.add(moonLight)
  const hemi = new THREE.HemisphereLight(0xcfe0ff, 0xd8b98a, 0.9)
  scene.add(hemi)

  scene.fog = new THREE.FogExp2(0xc6d4e2, 0.0005)
  const fogDay = new THREE.Color(0xc9d6e4)
  const fogDusk = new THREE.Color(0xe0a77e)
  const fogNight = new THREE.Color(0x080d20)

  // Reflections: render the sky into an environment map, refreshed as the light changes
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  const envSky = new THREE.Mesh(sky.geometry, sky.material)
  envSky.scale.setScalar(4500)
  envScene.add(envSky)
  const envNight = new THREE.Mesh(nightDome.geometry, nightMat)
  envScene.add(envNight)
  let envRT = null
  let envK = -1
  function refreshEnv(k) {
    if (Math.abs(k - envK) < 0.08 && envRT) return
    envK = k
    const old = envRT
    envRT = pmrem.fromScene(envScene, 0, 1, 5000)
    scene.environment = envRT.texture
    old?.dispose()
  }

  const sunDir = new THREE.Vector3()
  const center = new THREE.Vector3(0, 0, 0)
  let half = 230
  // The shadow box follows the point being looked at, and widens as the camera pulls back.
  // Both are snapped to steps so shadows don't shimmer as the camera moves.
  function setFocus(p, distance) {
    const step = 16
    center.set(Math.round(p.x / step) * step, 0, Math.round(p.z / step) * step)
    const h = Math.min(650, Math.max(160, Math.ceil((distance * 0.9) / 60) * 60))
    if (h !== half) {
      half = h
      sc.left = sc.bottom = -h
      sc.right = sc.top = h
      sc.far = 1400 + h
      sc.updateProjectionMatrix()
    }
  }

  function setNight(k, time) {
    // the sun sets as night falls, which gives a sunset on the way
    const elevation = lerp(34, -9, k)
    const azimuth = 50 // sun behind-right of the default view
    sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(azimuth))
    u.sunPosition.value.copy(sunDir)
    u.time.value = time
    const dusk = Math.sin(Math.min(k, 1) * Math.PI) // 0 at day/night, 1 mid transition
    u.turbidity.value = lerp(2.6, 9, dusk)
    sun.position.copy(center).addScaledVector(sunDir, 900)
    sun.target.position.copy(center)
    sun.intensity = Math.max(0, 4.2 * (1 - k * 1.15))
    sun.color.setHSL(0.09, lerp(0.35, 0.9, dusk), lerp(0.93, 0.7, dusk))
    sun.castShadow = k < 0.85
    moonLight.intensity = 0.55 * k
    hemi.intensity = lerp(0.9, 0.12, k)
    hemi.color.set(k > 0.5 ? 0x5b6fb0 : 0xcfe0ff)
    nightMat.uniforms.opacity.value = Math.min(1, Math.max(0, (k - 0.35) / 0.55))
    starMat.opacity = Math.max(0, (k - 0.55) / 0.45)
    moon.material.opacity = starMat.opacity
    moonGlow.material.opacity = starMat.opacity * 0.5
    scene.fog.color.copy(fogDay).lerp(fogDusk, dusk * 0.6).lerp(fogNight, Math.max(0, (k - 0.3) / 0.7))
    scene.fog.density = lerp(0.0005, 0.0008, k)
    scene.environmentIntensity = lerp(0.85, 0.45, k)
    refreshEnv(k)
  }

  return { setNight, setFocus, sunDir, sky }
}
