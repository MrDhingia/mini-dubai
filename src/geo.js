// Local map projection: metres around the Burj Khalifa.
// +X = east, +Z = south (so north is -Z), +Y = up. Web Mercator scaled to true metres at the origin.
export const ORIGIN = { lat: 25.19720, lon: 55.27437 }
const R = 6378137, D = Math.PI / 180
const K = Math.cos(ORIGIN.lat * D)
const MX0 = R * ORIGIN.lon * D
const MY0 = R * Math.log(Math.tan(Math.PI / 4 + (ORIGIN.lat * D) / 2))

export function project(lat, lon) {
  const mx = R * lon * D, my = R * Math.log(Math.tan(Math.PI / 4 + (lat * D) / 2))
  return [(mx - MX0) * K, -(my - MY0) * K]
}
export function unproject(x, z) {
  const mx = x / K + MX0, my = -z / K + MY0
  return [(2 * Math.atan(Math.exp(my / R)) - Math.PI / 2) / D, mx / R / D]
}
// a point inside tile (z, tx, ty) at tile pixel (px, py) of `extent`
export function tileToLocal(z, tx, ty, px, py, extent) {
  const n = 2 ** z, fx = (tx + px / extent) / n, fy = (ty + py / extent) / n
  const mx = (fx - 0.5) * 2 * Math.PI * R, my = (0.5 - fy) * 2 * Math.PI * R
  return [(mx - MX0) * K, -(my - MY0) * K]
}
export function tileAt(lat, lon, z) {
  const n = 2 ** z
  const x = Math.floor(((lon + 180) / 360) * n)
  const y = Math.floor(((1 - Math.log(Math.tan(lat * D) + 1 / Math.cos(lat * D)) / Math.PI) / 2) * n)
  return [x, y]
}
