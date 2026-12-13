// Converts the OpenStreetMap download (tools/osm-downtown.json) into the compact city layout
// the site loads (src/data/downtown.json).
//   node tools/build-map.cjs
// Everything is scaled uniformly by SCALE so the 828 m Burj Khalifa stands BURJ_HEIGHT tall.
// Coordinates: metres, x east, z south, Burj Khalifa at the origin.
// Map data © OpenStreetMap contributors, ODbL.
const fs = require('fs')
const path = require('path')

const BURJ_HEIGHT = 260
const SCALE = BURJ_HEIGHT / 828
const LAT0 = 25.1972
const LON0 = 55.27416
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180)
const KZ = 110574

const src = JSON.parse(fs.readFileSync(path.join(__dirname, 'osm-downtown.json'), 'utf8'))
const r1 = v => Math.round(v * 10) / 10
const proj = g => [(g.lon - LON0) * KX * SCALE, -(g.lat - LAT0) * KZ * SCALE]

// deterministic pseudo-random per OSM id
const hash = id => {
  let x = Number(id % 2147483647) || 1
  x = (x ^ 61) ^ (x >>> 16)
  x = (x + (x << 3)) | 0
  x ^= x >>> 4
  x = Math.imul(x, 0x27d4eb2d)
  x ^= x >>> 15
  return (x >>> 0) / 4294967296
}

function ring(geom) {
  const pts = []
  for (const g of geom) {
    const [x, z] = proj(g)
    const last = pts[pts.length - 1]
    if (!last || Math.hypot(x - last[0], z - last[1]) > 0.35) pts.push([x, z])
  }
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.35) pts.pop()
  return pts
}
const area = p => {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i]
    const [x2, z2] = p[(i + 1) % p.length]
    a += x1 * z2 - x2 * z1
  }
  return a / 2
}
const centroid = p => p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0])
function inside(pt, poly) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]
    const [xj, zj] = poly[j]
    if (zi > pt[1] !== zj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}
// outer rings of a way or multipolygon relation (open member ways are joined end to end)
function outers(e) {
  if (e.type === 'way') return e.geometry ? [ring(e.geometry)] : []
  const segs = (e.members || []).filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry.slice())
  const out = []
  while (segs.length) {
    let cur = segs.shift()
    let grew = true
    while (grew) {
      grew = false
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i]
        const same = (a, b) => a.lat === b.lat && a.lon === b.lon
        if (same(cur.at(-1), s[0])) cur = cur.concat(s.slice(1))
        else if (same(cur.at(-1), s.at(-1))) cur = cur.concat(s.slice(0, -1).reverse())
        else continue
        segs.splice(i, 1)
        grew = true
        break
      }
    }
    out.push(ring(cur))
  }
  return out
}
const num = v => {
  const n = parseFloat(String(v || '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

const outlines = []
const parts = []
const roads = []
const water = []
const parks = []
const ROAD_W = { motorway: 21, trunk: 19, primary: 15, secondary: 12, tertiary: 9, motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6 }

for (const e of src.elements) {
  const t = e.tags || {}
  if (t.building || t['building:part']) {
    for (const p of outers(e)) {
      if (p.length < 3) continue
      const a = Math.abs(area(p))
      if (a < 2) continue
      const realArea = a / SCALE / SCALE
      let h = num(t.height)
      if (h === null && num(t['building:levels']) !== null) h = num(t['building:levels']) * 3.4 + 2
      const r = hash(e.id)
      if (h === null) h = realArea < 150 ? 4 + r * 3 : realArea < 800 ? 8 + r * 12 : realArea < 3000 ? 14 + r * 40 : 18 + r * 60
      let m = num(t.min_height)
      if (m === null && num(t['building:min_level']) !== null) m = num(t['building:min_level']) * 3.4
      if (t.building === 'roof' || t['building:part'] === 'roof') m = Math.max(m || 0, h - 1.5)
      const b = { id: e.id, p: area(p) < 0 ? p.slice().reverse() : p, h: h * SCALE, m: (m || 0) * SCALE, name: t['name:en'] || t.name || '', part: !!t['building:part'] }
      ;(b.part ? parts : outlines).push(b)
    }
  } else if (t.highway && e.geometry) {
    const p = ring(e.geometry)
    // ring() drops a duplicated end point, which roads that loop back need: restore it
    const first = e.geometry[0]
    const lastG = e.geometry.at(-1)
    if (first.lat === lastG.lat && first.lon === lastG.lon && p.length > 2) p.push(p[0])
    if (p.length < 2) continue
    const lanes = num(t.lanes)
    const real = lanes ? lanes * 3.4 + 1 : ROAD_W[t.highway] || 8
    roads.push({ p, w: Math.max(2.6, real * SCALE * 1.15), c: t.highway.replace('_link', ''), o: t.oneway === 'yes' || t.highway === 'motorway' ? 1 : 0 })
  } else if (t.natural === 'water') {
    for (const p of outers(e)) if (p.length > 2) water.push({ p, name: t['name:en'] || t.name || '' })
  } else if (t.leisure || t.landuse) {
    for (const p of outers(e)) if (p.length > 2) parks.push({ p })
  }
}

// OSM convention: when a building is split into parts, render the parts and drop the outline
const kept = outlines.filter(b => !parts.some(q => inside(centroid(q.p), b.p)))
let buildings = kept.concat(parts)
// the Burj itself comes from the 3D model
buildings = buildings.filter(b => Math.hypot(...centroid(b.p)) > 26)

let minX = Infinity
let maxX = -Infinity
let minZ = Infinity
let maxZ = -Infinity
for (const b of buildings)
  for (const [x, z] of b.p) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minZ = Math.min(minZ, z)
    maxZ = Math.max(maxZ, z)
  }

const flat = p => p.flatMap(([x, z]) => [r1(x), r1(z)])
const out = {
  attribution: 'Map data © OpenStreetMap contributors (ODbL)',
  scale: SCALE,
  bounds: [r1(minX), r1(minZ), r1(maxX), r1(maxZ)],
  buildings: buildings.map(b => ({ p: flat(b.p), h: r1(b.h), m: r1(b.m), s: Math.round(hash(b.id) * 1000), ...(b.name && b.h > 25 ? { n: b.name } : {}) })),
  roads: roads.map(r => ({ p: flat(r.p), w: r1(r.w), c: r.c, ...(r.o ? { o: 1 } : {}) })),
  water: water.map(w => ({ p: flat(w.p), ...(w.name ? { n: w.name } : {}) })),
  parks: parks.map(p => flat(p.p)),
}
const file = path.join(__dirname, '..', 'src', 'data', 'downtown.json')
fs.writeFileSync(file, JSON.stringify(out))
console.log('buildings', out.buildings.length, '(outlines kept', kept.length, 'parts', parts.length + ')', 'roads', out.roads.length, 'water', out.water.length, 'parks', out.parks.length)
console.log('bounds', out.bounds, 'tallest', Math.max(...out.buildings.map(b => b.h)), 'size KB', Math.round(fs.statSync(file).size / 1024))
console.log('water names', out.water.map(w => w.n).filter(Boolean))
