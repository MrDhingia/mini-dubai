# Mini Downtown Dubai

A walkable 3D Downtown Dubai in the browser, built with [three.js](https://threejs.org).
Real building footprints, heights, roads, Burj Khalifa Lake and the Dubai Canal from OpenStreetMap,
at about 1:3 scale around a model of the Burj Khalifa, with day/night, traffic and flying cars.

## Run locally

```
npm install
npm run dev
```

Open http://localhost:5173. `npm run build` writes the static site to `dist/`. To publish an update to GitHub Pages:

```
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\deploy.ps1
```

## Controls

- **Orbit**: drag to look around, right-drag to pan, scroll to zoom
- **Walk** / **Fly**: WASD to move, Shift to go faster, Q/E down/up when flying
- **N** or the Day/Night button switches the lighting; **Tour** circles the city

## Map data

`tools/osm-downtown.json` is an OpenStreetMap extract of the area. `node tools/build-map.cjs`
turns it into the compact layout the site loads (`src/data/downtown.json`).

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the
  Open Database License (ODbL).
- Burj Khalifa model by [khansatsabita](https://sketchfab.com/khansatsabita)
  ([source](https://sketchfab.com/3d-models/burj-khalifa-7db3c5cdbbbe47e38b69bed21386a296)),
  licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); re-textured and scaled for this project.
- All other textures are generated in code.
