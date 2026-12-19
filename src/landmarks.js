// Landmarks of Downtown Dubai (the model covers about 1.5 km around the Burj).
// lat/lon in degrees; label = height of the floating label above the ground (m);
// view = where the camera sits when you fly there: distance (m), bearing from the landmark (deg, 0 = north), pitch (deg)
export const BURJ = { lat: 25.19720, lon: 55.27437 }

export const LANDMARKS = [
  { id: 'burj', name: 'Burj Khalifa', sub: '828 m · tallest building in the world', lat: 25.19720, lon: 55.27437, label: 845, look: 330, view: { dist: 1500, bearing: 205, pitch: 14 } },
  { id: 'fountain', name: 'The Dubai Fountain', sub: 'Burj Lake · shows every evening', lat: 25.19525, lon: 55.27545, label: 30, look: 120, view: { dist: 640, bearing: 160, pitch: 16 } },
  { id: 'mall', name: 'The Dubai Mall', sub: 'One of the largest malls on Earth', lat: 25.19790, lon: 55.27960, label: 70, look: 20, view: { dist: 950, bearing: 150, pitch: 42 } },
  { id: 'opera', name: 'Dubai Opera', sub: 'Dhow-shaped performing arts centre', lat: 25.19560, lon: 55.27190, label: 55, look: 20, view: { dist: 380, bearing: 240, pitch: 22 } },
  { id: 'address', name: 'Address Sky View', sub: 'Twin towers joined by a sky bridge', lat: 25.20030, lon: 55.27070, label: 250, look: 110, view: { dist: 700, bearing: 300, pitch: 18 } },
  { id: 'souk', name: 'Souk Al Bahar', sub: 'Arabian-style souk on the lake', lat: 25.19350, lon: 55.27500, label: 40, look: 15, view: { dist: 340, bearing: 190, pitch: 24 } },
]

// The fountain jets: a gentle curve through the middle of Burj Lake, in local metres (x east, z south of the Burj)
export const FOUNTAIN_LOCAL = [[10, 206], [80, 199], [150, 195], [220, 199], [290, 210]]