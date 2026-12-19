// The Dubai Fountain and the blue laser show, ported unchanged from the previous Mini Dubai project.
// That project used a map where the Burj stood 260 units tall, so everything here is built in those
// units inside a group scaled by K, which turns it into real metres (x east, z south, Burj at the origin).
import * as T from 'three'

export const K = 828 / 260

// rooftop laser hosts from the old project: [x, roofY, z, id] in old units
const HOSTS = [[-63.05, 58.65, 176.85, 965], [-79.7, 87.7, 83.25, 948], [-90.3, 90.5, 122.8, 392], [-108, 82.85, 76.55, 536], [22.85, 53.95, 182.25, 790], [-88.55, 80, -55.45, 226], [149.5, 96.2, 110.35, 388], [-68, 111.9, 31.65, 885], [64.65, 86.5, -127.65, 110]]

function fountain(root) {
  const jets = [], v = new T.Vector3(), axis = new T.Vector3(0, 1, 0), obj = new T.Object3D()
  function add(x, z, id, a, core = false) {
    x = (x - 407) * .697; z = (z - 284) * .697
    jets.push({ position: new T.Vector3(x, .19, z), id, a, core })
  }
  const rings = [[429, 399, 8.4], [462, 386.8, 10.5], [497, 355, 6], [521, 351.5, 8.5], [543, 359, 6.2]]
  rings.forEach(([x, z, r], i) => {
    const n = Math.round(r * 3.4)
    for (let j = 0; j < n; j++) { const a = j / n * Math.PI * 2; add(x + r * Math.cos(a), z + r * Math.sin(a), i, a) }
    for (let j = 0; j < 7; j++) add(x + 1.5 * Math.cos(j * .898), z + 1.5 * Math.sin(j * .898), i, j * .898, true)
  })
  function arc(coords, id, n) {
    const curve = new T.CubicBezierCurve(...coords.map(p => new T.Vector2(...p)))
    curve.getSpacedPoints(n).forEach((p, i) => add(p.x, p.y, id, i / n * 6.28))
  }
  arc([[435, 422], [433, 381], [472, 345], [543, 363]], 5, 81)
  arc([[498, 355], [496, 319], [526, 327], [543, 359]], 6, 39)
  const geo = new T.CylinderGeometry(.14, .115, 1, 7, 8, true)
  geo.translate(0, .5, 0)
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { clock: { value: 0 }, dark: { value: 0 } },
    vertexShader: `
 #include <common>
 #include <logdepthbuf_pars_vertex>
 varying vec2 st;
 void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
 #include <logdepthbuf_vertex>
 }`,
    fragmentShader: `
 #include <common>
 #include <logdepthbuf_pars_fragment>
 varying vec2 st;uniform float clock,dark;
 void main(){
 #include <logdepthbuf_fragment>
 float f=fract(sin(dot(floor(vec2(st.x*10.,st.y*66.-clock*40.)),vec2(127.1,311.7)))*43758.5453);
 float alpha=(.52+.45*f)*(1.-smoothstep(.56,1.,st.y));
 vec3 c=mix(vec3(.59,.88,1.),vec3(.72,1.06,1.34),dark)+f*.27;
 gl_FragColor=vec4(c,alpha);
 }`,
  })
  const streams = new T.InstancedMesh(geo, mat, jets.length)
  const feet = new T.InstancedMesh(new T.CylinderGeometry(.38, .38, .08, 10), new T.MeshBasicMaterial({ color: 0xb5f7ff }), jets.length)
  for (const m of [streams, feet]) { m.frustumCulled = false; m.renderOrder = 7; root.add(m) }
  jets.forEach((j, i) => feet.setMatrixAt(i, new T.Matrix4().makeTranslation(...j.position.toArray())))
  const spray = new T.BufferGeometry(), pts = new T.BufferAttribute(new Float32Array(jets.length * 12 * 3), 3)
  spray.setAttribute('position', pts)
  const mist = new T.Points(spray, new T.PointsMaterial({ size: .16 * K, color: 0xe7faff, transparent: true, opacity: .72, depthWrite: false }))
  mist.frustumCulled = false; mist.renderOrder = 8; root.add(mist)
  function update(t, k) {
    mat.uniforms.clock.value = t; mat.uniforms.dark.value = k
    feet.material.color.setRGB(.32 + .55 * k, .85 + .3 * k, 1.1 + .31 * k)
    jets.forEach(({ position: p, id, a, core }, i) => {
      const wave = .5 + .5 * Math.sin(t * 2.05 - id * 1.14 + a * (id < 5 ? 2 : 1))
      const pulse = .5 + .5 * Math.sin(t * 1.38 - id * .91)
      const h = core ? 6 + Math.pow(pulse, 3) * (id === 1 ? 39 : 24) : 1.25 + wave * (id < 5 ? 8 : 4.5)
      const lean = h * (core ? .031 : .20 + .13 * Math.sin(t * 1.7 + id))
      v.set(Math.cos(a) * lean, h, Math.sin(a) * lean)
      obj.position.copy(p); obj.quaternion.setFromUnitVectors(axis, obj.up.copy(v).normalize())
      obj.scale.set(core ? 1.6 : 1, v.length(), core ? 1.6 : 1); obj.updateMatrix(); streams.setMatrixAt(i, obj.matrix)
      for (let j = 0; j < 12; j++) {
        const q = (j / 12 + t * .78 + i * .13) % 1, b = j * 2.4 + i
        const spread = .08 + q * (core ? .85 : .52)
        pts.setXYZ(i * 12 + j, p.x + v.x * (.86 + q * .5) + Math.cos(b) * spread, .19 + h * (.95 - .85 * (q - .27) ** 2), p.z + v.z * (.86 + q * .5) + Math.sin(b) * spread)
      }
    })
    streams.instanceMatrix.needsUpdate = true; pts.needsUpdate = true
  }
  return { jets, mesh: streams, feet, mist, update }
}

function lasers(root) {
  const lines = [], A = new T.Vector3(.957, 0, -.29), B = new T.Vector3(.29, 0, .957)
  const add = (p, side, u, j, kind, host = -1) => lines.push({ p, side, u, j, kind, host })
  for (const s of [-1, 1]) {
    for (let j = 0; j < 35; j++) { const u = j / 34; add(new T.Vector3(0, 12 + u * 207, 0), s, u, j, 0) }
    for (let j = 0; j < 125; j++) { const u = j / 124; add(new T.Vector3(0, 7 + u * 233, 0), s, u, j, 1) }
  }
  // attach the Burj beams to the tower's outer faces (vertex positions in old units)
  const fitToBurj = positions => {
    const P = new T.Vector3(), bins = Array.from({ length: 265 }, () => [])
    for (let i = 0; i < positions.length; i += 3) {
      P.set(positions[i], positions[i + 1], positions[i + 2])
      bins[Math.round(P.y)]?.push([P.dot(A), P.dot(B)])
    }
    for (const { p, side, host } of lines) {
      if (host >= 0) continue
      const y = Math.round(p.y)
      let max = 0, z = 0
      for (let a = y - 2; a <= y + 2; a++) for (const [x, b] of bins[a] || []) { if (side * x > max) { max = x * side; z = b } }
      p.set(0, p.y, 0).addScaledVector(A, side * (max + .14)).addScaledVector(B, z + .32)
    }
  }
  HOSTS.forEach(([x, y, z], h) => {
    for (let j = 0; j < 14; j++) add(new T.Vector3(x + (j % 2 ? 1 : -1) * .72, y, z), j % 2 ? 1 : -1, j / 13, j, j < 2 ? 0 : 1, h)
  })
  const geo = new T.InstancedBufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3))
  geo.setIndex([0, 1, 2, 2, 1, 3])
  const attr = n => new T.InstancedBufferAttribute(new Float32Array(lines.length * n), n)
  const starts = attr(3), ends = attr(3), style = attr(2)
  geo.setAttribute('origin', starts); geo.setAttribute('dest', ends); geo.setAttribute('style', style); geo.instanceCount = lines.length
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, forceSinglePass: true,
    vertexShader: `
 #include <common>
 #include <logdepthbuf_pars_vertex>
 attribute vec3 origin,dest;attribute vec2 style;
 varying vec2 uvRay;varying vec2 power;
 void main(){
 vec3 a=(modelViewMatrix*vec4(origin,1.)).xyz,b=(modelViewMatrix*vec4(dest,1.)).xyz;
 vec3 p=mix(a,b,position.y);
 vec3 right=normalize(cross(b-a,a));
 p+=right*position.x*mix(.94,style.x,position.y)*${K.toFixed(5)};
 gl_Position=projectionMatrix*vec4(p,1.);
 uvRay=position.xy;power=style;
 #include <logdepthbuf_vertex>
 }`,
    fragmentShader: `
 #include <common>
 #include <logdepthbuf_pars_fragment>
 varying vec2 uvRay,power;
 void main(){
 #include <logdepthbuf_fragment>
 float x=abs(uvRay.x),y=uvRay.y;
 float core=exp(-x*x/(.016+.055*min(1.,fwidth(uvRay.x)))),halo=exp(-4.8*x*x);
 vec3 col=vec3(.3,.64,1.85)*core+vec3(.015,.16,.95)*halo;
 gl_FragColor=vec4(col,power.y*(1.-smoothstep(.12,1.,y)));
 }`,
  })
  const mesh = new T.Mesh(geo, mat); mesh.renderOrder = 10; mesh.frustumCulled = false; root.add(mesh)
  function update(on, t) {
    mesh.visible = on; if (!on) return
    lines.forEach(({ p, side, u, j, kind, host }, i) => {
      let angle, tilt, gain, len
      if (host >= 0) {
        angle = Math.atan2(-p.x, -p.z) + side * .46 + .32 * Math.sin(t * .31 + host)
        tilt = kind ? 1.04 + u * .49 : .68 + .25 * Math.sin(.46 * t + host)
        gain = kind ? .021 : .23; len = kind ? 180 : 290
      } else if (kind === 0) {
        const high = T.MathUtils.smoothstep(u, .43, .75)
        angle = side * 1.57 + .295 + side * (.26 * Math.sin(j * 2.4 + t * .32))
        tilt = .055 + .16 * Math.sin(t * .48) * (1 - high) + high * .61 + (j % 2 ? 1 : -1) * (.17 + .08 * Math.sin(t * .6 + j * .1)) + .16 * u
        gain = .72 + .18 * Math.sin(t * 1.8 + u * 6); len = 410
      } else {
        angle = side * 1.57 + .295 + 1.25 * Math.sin(j * 1.47 + t * .08)
        tilt = .53 + u * .89 + .14 * Math.cos(j + t * .3)
        gain = .003 + .038 * Math.pow(Math.max(0, Math.cos(j * .49 - t * .7)), 12); len = 245
      }
      starts.setXYZ(i, p.x, p.y, p.z)
      ends.setXYZ(i, p.x + len * Math.sin(angle) * Math.cos(tilt), p.y + len * Math.sin(tilt), p.z + len * Math.cos(angle) * Math.cos(tilt))
      style.setXY(i, kind ? 8 : 2.55, gain)
    })
    starts.needsUpdate = ends.needsUpdate = style.needsUpdate = true
  }
  return { update, fitToBurj }
}

export function createLegacyShow(scene) {
  const root = new T.Group(); root.scale.setScalar(K); scene.add(root)
  const f = fountain(root), l = lasers(root)
  return {
    root,
    fountain: f,
    lasersOn: false,
    // positions: the Burj model's world vertex positions in metres
    fitBurj(positions) { const s = new Float32Array(positions.length); for (let i = 0; i < s.length; i++) s[i] = positions[i] / K; l.fitToBurj(s) },
    update(t, night) { f.update(t, night); l.update(this.lasersOn, t) },
  }
}
