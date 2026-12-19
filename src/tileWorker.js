// Downloads an OpenFreeMap vector tile and turns it into ready-to-draw geometry arrays.
import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import earcut from 'earcut'
import { tileToLocal } from './geo.js'

// road width (m) and draw order per OpenMapTiles class
const ROADS = {
  motorway: [26, 0], trunk: [22, 0], primary: [17, 1], secondary: [13, 1], tertiary: [10, 2],
  minor: [7, 2], service: [4.5, 3], busway: [7, 2], raceway: [8, 2], track: [3, 4], path: [2.2, 4], pier: [5, 4],
}
const GREEN_LANDCOVER = new Set(['grass', 'wood', 'farmland', 'wetland'])

class Geo {
  constructor(infoSize) { this.p = []; this.n = []; this.i = []; this.a = []; this.uv = []; this.s = infoSize }
  get count() { return this.p.length / 3 }
  pack(withUV) {
    const o = { p: new Float32Array(this.p), n: new Float32Array(this.n), i: new Uint32Array(this.i) }
    if (this.s) o.a = new Float32Array(this.a)
    if (withUV) o.uv = new Float32Array(this.uv)
    return o
  }
}
const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s) }
const ringArea = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2 }

// flat polygon (outer + holes) at height y, facing up
function fill(g, poly, y, withUV) {
  const flat = [], holes = []
  poly.forEach((ring, k) => { if (k) holes.push(flat.length / 2); ring.forEach(p => flat.push(p[0], p[1])) })
  const tri = earcut(flat, holes)
  const base = g.count
  for (let k = 0; k < flat.length; k += 2) {
    g.p.push(flat[k], y, flat[k + 1]); g.n.push(0, 1, 0)
    if (withUV) g.uv.push(flat[k] / 60, flat[k + 1] / 60)
  }
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2]
    // make sure the triangle faces up
    const cy = (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2]) - (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1])
    if (cy >= 0) g.i.push(base + a, base + b, base + c); else g.i.push(base + a, base + c, base + b)
  }
  return { base, n: flat.length / 2 }
}

function toLocal(rings, z, x, y, ext) {
  return rings.map(r => {
    const out = r.map(p => tileToLocal(z, x, y, p.x, p.y, ext))
    if (out.length > 1) { const f = out[0], l = out[out.length - 1]; if (f[0] === l[0] && f[1] === l[1]) out.pop() }
    return out
  })
}

let RADIUS = 1500
function buildings(layer, z, x, y, B) {
  if (!layer) return
  for (let f = 0; f < layer.length; f++) {
    const feat = layer.feature(f)
    if (feat.type !== 3) continue
    const pr = feat.properties
    if (pr.hide_3d) continue
    let h = pr.render_height || 0, minH = pr.render_min_height || 0
    if (h < 3) h = 3 + hash(f, h) * 4
    if (h - minH < 0.8) continue
    for (const poly of classifyRings(feat.loadGeometry())) {
      const rings = toLocal(poly, z, x, y, layer.extent)
      const outer = rings[0]; if (!outer || outer.length < 3) continue
      let cx = 0, cz = 0; outer.forEach(p => { cx += p[0]; cz += p[1] }); cx /= outer.length; cz /= outer.length
      // the Burj Khalifa is drawn from its own 3D model
      if (h > 30 && Math.hypot(cx, cz) < 115) continue
      // only Downtown: drop buildings outside the circle (they would fade out anyway)
      if (Math.hypot(cx, cz) > RADIUS - 140) continue
      const seed = hash(Math.round(cx), Math.round(cz))
      // walls
      rings.forEach((ring, ri) => {
        const A = ringArea(ring), hole = ri > 0
        let u = 0
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length]
          const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz)
          if (len < 0.05) continue
          let nx = A > 0 ? dz : -dz, nz = A > 0 ? -dx : dx
          if (hole) { nx = -nx; nz = -nz }
          nx /= len; nz /= len
          const base = B.count
          B.p.push(a[0], minH, a[1], b[0], minH, b[1], b[0], h, b[1], a[0], h, a[1])
          for (let k = 0; k < 4; k++) B.n.push(nx, 0, nz)
          B.a.push(u, 0, seed, h, u + len, 0, seed, h, u + len, 0, seed, h, u, 0, seed, h)
          // winding that matches the outward normal
          if (-dz * nx + dx * nz > 0) B.i.push(base, base + 1, base + 2, base, base + 2, base + 3)
          else B.i.push(base, base + 2, base + 1, base, base + 3, base + 2)
          u += len
        }
      })
      const r = fill(B, rings, h)
      for (let k = 0; k < r.n; k++) B.a.push(0, 1, seed, h)
    }
  }
}

function roads(layer, z, x, y, G) {
  if (!layer) return
  for (let f = 0; f < layer.length; f++) {
    const feat = layer.feature(f)
    if (feat.type !== 2) continue
    const pr = feat.properties
    if (pr.brunnel === 'tunnel') continue
    const spec = ROADS[pr.class]; if (!spec) continue
    const [w, order] = spec
    const yy = 0.18 + (4 - order) * 0.04 + (pr.brunnel === 'bridge' ? 0.05 : 0)
    for (const line of toLocal(feat.loadGeometry(), z, x, y, layer.extent)) {
      for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i], b = line[i + 1]
        if (Math.hypot(a[0], a[1]) > RADIUS + 300 && Math.hypot(b[0], b[1]) > RADIUS + 300) continue
        let dx = b[0] - a[0], dz = b[1] - a[1]; const len = Math.hypot(dx, dz); if (len < 0.05) continue
        dx /= len; dz /= len
        const ex = w * 0.35, px = -dz * w / 2, pz = dx * w / 2
        const ax = a[0] - dx * ex, az = a[1] - dz * ex, bx = b[0] + dx * ex, bz = b[1] + dz * ex
        const base = G.count
        G.p.push(ax + px, yy, az + pz, ax - px, yy, az - pz, bx - px, yy, bz - pz, bx + px, yy, bz + pz)
        for (let k = 0; k < 4; k++) { G.n.push(0, 1, 0); G.a.push(order, w) }
        // face up: (p1-p0) x (p2-p0) must have +y
        const cy = (-2 * pz) * (bx - px - ax - px) - (-2 * px) * (bz - pz - az - pz)
        if (cy >= 0) G.i.push(base, base + 1, base + 2, base, base + 2, base + 3)
        else G.i.push(base, base + 2, base + 1, base, base + 3, base + 2)
      }
    }
  }
}

function areas(layer, z, x, y, G, yy, test, withUV) {
  if (!layer) return
  for (let f = 0; f < layer.length; f++) {
    const feat = layer.feature(f)
    if (feat.type !== 3 || !test(feat.properties)) continue
    for (const poly of classifyRings(feat.loadGeometry())) {
      const rings = toLocal(poly, z, x, y, layer.extent)
      if (rings[0] && rings[0].length >= 3) fill(G, rings, yy, withUV)
    }
  }
}

self.onmessage = async ({ data }) => {
  const { id, url, z, x, y } = data
  if (data.radius) RADIUS = data.radius
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const tile = new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer())))
    const L = tile.layers
    const B = new Geo(4), Rd = new Geo(2), W = new Geo(0), Gr = new Geo(0)
    buildings(L.building, z, x, y, B)
    roads(L.transportation, z, x, y, Rd)
    areas(L.water, z, x, y, W, 0.12, p => p.class !== 'swimming_pool' || true, true)
    areas(L.park, z, x, y, Gr, 0.08, () => true)
    areas(L.landcover, z, x, y, Gr, 0.08, p => GREEN_LANDCOVER.has(p.class))
    const out = { id, buildings: B.pack(), roads: Rd.pack(), water: W.pack(true), green: Gr.pack() }
    const tr = []
    for (const k of ['buildings', 'roads', 'water', 'green']) for (const v of Object.values(out[k])) tr.push(v.buffer)
    self.postMessage(out, tr)
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) })
  }
}
