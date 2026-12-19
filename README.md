# Downtown Dubai 3D

Fly around Downtown Dubai in your browser: the Burj Khalifa, the Dubai Fountain, Dubai Mall, Dubai Opera and the towers around them, with day, golden-hour and night moods, a fountain show, fireworks and a blue laser show.

Live: https://mrdhingia.github.io/mini-dubai/

## How it works

- **City:** built live in three.js from open map data ([OpenFreeMap](https://openfreemap.org) vector tiles, © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, © [OpenMapTiles](https://www.openmaptiles.org/)). No API keys and no usage limits. Only about 1.5 km around the Burj Khalifa is shown.
- **Burj Khalifa model:** by khansatsabita on Sketchfab, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Look:** custom shaders for glass towers, lit windows at night, water, roads and sky.

## Run locally

```
npm install
npm run dev
```

`npm run build` writes the site to `dist/`, which is published on the `gh-pages` branch.
