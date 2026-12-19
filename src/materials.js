import * as THREE from 'three'

// Shared lighting / atmosphere uniforms: every city material reads these, so a mood change is one update.
export const U = {
  uSun: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uSkyTop: { value: new THREE.Color() },
  uSkyHor: { value: new THREE.Color() },
  uSkyGnd: { value: new THREE.Color() },
  uAmb: { value: new THREE.Color() },
  uFogCol: { value: new THREE.Color() },
  uFogDen: { value: 0.0001 },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uRadius: { value: 1500 },
  uGroundCol: { value: new THREE.Color('#c6b597') },
}

const VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 a;
varying vec3 vW; varying vec3 vN; varying vec4 vA; varying float vY; varying vec2 vUv;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vA = a; vY = position.y; vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}`

const COMMON = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSun, uSunCol, uSkyTop, uSkyHor, uSkyGnd, uAmb, uFogCol;
uniform float uNight, uFogDen, uTime, uRadius; uniform vec3 uGroundCol;
varying vec3 vW; varying vec3 vN; varying vec4 vA; varying float vY; varying vec2 vUv;
float edge(){ return smoothstep(uRadius, uRadius - 260.0, length(vW.xz)); }
vec3 skyCol(vec3 d){
  vec3 c = d.y > 0.0 ? mix(uSkyHor, uSkyTop, pow(clamp(d.y, 0.0, 1.0), 0.5)) : mix(uSkyHor, uSkyGnd, clamp(-d.y * 5.0, 0.0, 1.0));
  float s = max(dot(d, uSun), 0.0);
  return c + uSunCol * (pow(s, 6.0) * 0.18 + pow(s, 60.0) * 0.35);
}
vec3 fogIt(vec3 c, float dist){
  float f = 1.0 - exp(-uFogDen * uFogDen * dist * dist);
  return mix(c, uFogCol, clamp(f, 0.0, 1.0));
}
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`

// --- buildings: a = (distance along wall, isRoof, seed, height) ---
const BUILDING_FRAG = COMMON + /* glsl */`
uniform vec3 uPal[8];
void main(){
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  float roof = vA.y, seed = vA.z, H = vA.w;
  vec3 toP = vW - cameraPosition; float dist = length(toP); vec3 V = toP / dist;
  float r1 = fract(seed * 7.13 + 0.17), r2 = fract(seed * 13.7 + 0.31), r3 = fract(seed * 31.3);
  bool glassy = H > 42.0 ? r1 > 0.2 : r1 > 0.9;
  int pi = glassy ? 4 + int(r2 * 3.999) : int(r2 * 3.999);
  vec3 base = uPal[pi];
  float diff = max(dot(N, uSun), 0.0);
  vec3 hemi = mix(uSkyGnd * 0.7, uAmb, N.y * 0.5 + 0.5);
  vec3 col; vec3 emis = vec3(0.0);
  if (roof > 0.5) {
    float n = h21(floor(vW.xz * 0.2) + seed);
    vec3 rc = mix(vec3(0.36, 0.35, 0.33), base, 0.4) * (0.88 + 0.12 * n);
    col = rc * (uSunCol * diff + hemi);
  } else {
    float fh = glassy ? 3.9 : 3.4, cw = glassy ? 1.8 : 3.2;
    float fu = vA.x / cw, fv = vY / fh;
    vec2 cell = floor(vec2(fu, fv)); vec2 f = fract(vec2(fu, fv));
    float winS = glassy ? step(0.07, f.x) * step(0.18, f.y) : step(0.22, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.82);
    float aa = clamp(1.6 - max(fwidth(fu), fwidth(fv)) * 2.2, 0.0, 1.0);
    float win = mix(glassy ? 0.75 : 0.3, winS, aa);
    float podium = 1.0 - step(5.0, vY);
    vec3 wall = base * (uSunCol * diff + hemi);
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
    vec3 R = reflect(V, N);
    vec3 tintG = glassy ? base : vec3(0.08, 0.1, 0.12);
    vec3 glass = tintG * (uSunCol * diff * 0.3 + hemi * 0.45) + skyCol(R) * mix(0.22, 1.0, fres) * (glassy ? 0.8 : 0.5);
    glass += uSunCol * pow(max(dot(R, uSun), 0.0), 240.0) * 4.0 * (1.0 - uNight);
    col = mix(wall, glass, win);
    // night: lit windows, whole lit floors, warm or cool
    float lit = step(0.48 - 0.18 * r3, h21(cell + seed * 17.0)) * mix(0.35, 1.0, step(0.35, h21(vec2(cell.y, seed * 9.0))));
    vec3 warm = mix(vec3(1.0, 0.7, 0.4), vec3(0.75, 0.88, 1.0), step(0.55, h21(vec2(seed, cell.y * 0.37))));
    float litAvg = 0.36;
    emis += warm * mix(litAvg * win, lit * winS, aa) * uNight * 0.75;
    emis += podium * uNight * vec3(1.0, 0.78, 0.5) * 0.45;
    // coloured crown lights on the tallest towers
    if (glassy && H > 110.0) {
      float crown = smoothstep(H - 9.0, H - 2.0, vY);
      vec3 cc = r3 < 0.33 ? vec3(0.3, 0.6, 1.6) : r3 < 0.66 ? vec3(1.4, 0.4, 1.3) : vec3(1.4, 1.3, 1.1);
      emis += cc * crown * smoothstep(0.5, 1.0, uNight) * 0.9;
    }
    col *= mix(0.55, 1.0, smoothstep(0.0, 18.0, vY));
  }
  gl_FragColor = vec4(fogIt(col + emis, dist), 1.0);
}`

// --- flat surfaces (roads, parks, ground): a.x = road class order ---
const FLAT_FRAG = COMMON + /* glsl */`
uniform vec3 uColor; uniform float uGlow; uniform float uNoise; uniform float uEdge;
void main(){
  #include <logdepthbuf_fragment>
  float e = uEdge > 0.0 ? edge() : 1.0;
  if (e <= 0.0) discard;
  float dist = length(vW - cameraPosition);
  float diff = max(uSun.y, 0.0);
  float n = uNoise > 0.0 ? h21(floor(vW.xz / 37.0)) * 0.5 + h21(floor(vW.xz / 9.0)) * 0.5 : 0.5;
  vec3 c = uColor * (1.0 + (n - 0.5) * uNoise) * (uSunCol * diff + uAmb);
  float major = 1.0 - step(1.5, vA.x);
  c += uGlow * uNight * mix(vec3(0.35, 0.22, 0.09), vec3(1.05, 0.62, 0.26), major);
  vec3 g = uGroundCol * (uSunCol * diff + uAmb);
  c = mix(g, c, e);
  gl_FragColor = vec4(fogIt(c, dist), 1.0);
}`

// --- water: scrolling normal map, sky reflection, sun glitter ---
const WATER_FRAG = COMMON + /* glsl */`
uniform sampler2D uNorm;
void main(){
  #include <logdepthbuf_fragment>
  float e = edge();
  if (e <= 0.0) discard;
  vec3 toP = vW - cameraPosition; float dist = length(toP); vec3 V = toP / dist;
  vec3 n1 = texture2D(uNorm, vUv * 0.5 + vec2(uTime * 0.012, uTime * 0.009)).xyz * 2.0 - 1.0;
  vec3 n2 = texture2D(uNorm, vUv * 1.9 - vec2(uTime * 0.015, -uTime * 0.007)).xyz * 2.0 - 1.0;
  vec3 n = n1 + n2;
  float k = clamp(1.0 - dist / 9000.0, 0.15, 1.0);
  vec3 N = normalize(vec3(n.x * 0.22 * k, 1.0, n.y * 0.22 * k));
  vec3 R = reflect(V, N);
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
  vec3 deep = mix(vec3(0.0, 0.16, 0.18), vec3(0.004, 0.012, 0.03), uNight);
  vec3 c = mix(deep * (uAmb + uSunCol * 0.4), skyCol(R), fres);
  c += uSunCol * pow(max(dot(R, uSun), 0.0), 350.0) * 5.0;
  // city light shimmer at night
  c += uNight * vec3(1.0, 0.72, 0.42) * 0.25 * pow(h21(floor(vW.xz * 0.6) + floor(uTime * 4.0)), 18.0) * (n.x * 0.5 + 0.5);
  c = mix(uGroundCol * (uSunCol * max(uSun.y, 0.0) + uAmb), c, e);
  gl_FragColor = vec4(fogIt(c, dist), 1.0);
}`

const SKY_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vD;
void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
#include <logdepthbuf_vertex>
}`
const SKY_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSun, uSunCol, uSkyTop, uSkyHor, uSkyGnd, uFogCol; uniform float uNight;
varying vec3 vD;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vD);
  vec3 c = d.y > 0.0 ? mix(uSkyHor, uSkyTop, pow(clamp(d.y, 0.0, 1.0), 0.5)) : mix(uSkyHor, uSkyGnd, clamp(-d.y * 5.0, 0.0, 1.0));
  float s = max(dot(d, uSun), 0.0);
  c += uSunCol * (pow(s, 6.0) * 0.2 + pow(s, 60.0) * 0.5 + smoothstep(0.9993, 0.9997, s) * (6.0 - uNight * 4.5));
  vec2 g = floor(vec2(atan(d.z, d.x) * 260.0, d.y * 420.0));
  c += uNight * step(0.9975, h21(g)) * smoothstep(0.05, 0.3, d.y) * vec3(0.9, 0.95, 1.0) * (0.6 + 0.4 * h21(g + 3.1));
  c = mix(c, uFogCol, pow(1.0 - clamp(abs(d.y), 0.0, 1.0), 10.0) * 0.85);
  gl_FragColor = vec4(c, 1.0);
}`

const PALETTE = ['#d9ccb3', '#ebe8e1', '#c8c1b4', '#bba78a', '#3c6b78', '#2c4864', '#52676f', '#7f939b']

export function makeMaterials(waterNormals) {
  const pal = PALETTE.map(h => new THREE.Color(h))
  const building = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: BUILDING_FRAG, uniforms: { ...U, uPal: { value: pal } } })
  const flat = (hex, glow = 0, noise = 0, edgeFade = true) => new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FLAT_FRAG,
    uniforms: { ...U, uColor: { value: new THREE.Color(hex) }, uGlow: { value: glow }, uNoise: { value: noise }, uEdge: { value: edgeFade ? 1 : 0 } },
  })
  waterNormals.wrapS = waterNormals.wrapT = THREE.RepeatWrapping
  const water = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: WATER_FRAG, uniforms: { ...U, uNorm: { value: waterNormals } } })
  const sky = new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: U, side: THREE.BackSide, depthWrite: false })
  return {
    building, water, sky,
    road: flat('#3b3d42', 1),
    green: flat('#56763a', 0, 0.35),
    ground: flat('#c6b597', 0, 0.22, false),
  }
}
