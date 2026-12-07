# Valparaíso 3D twin

CesiumJS twin of the plan, on receipted data. Design assumptions are labelled `assumption` on screen.

## Features

- **Phase timeline:** Today, 2030, 2035, 2040, 2045, 2050, with play. Data: `public/layers/phases.json` (from `scoring/export_phases.py`). Phases 1 to 4 show the council's pick; the last stop is the adopted plan.
- **Agents' Council** (`src/CouncilPanel.jsx`): four square live 2D sandboxes (`src/map/sandbox.js`). Hover an agent to see its step-by-step thinking and decision from its real data. Star on the pick; "adopt" sets the 3D phase.
- **How we fight it** (`src/Solutions.jsx`, `src/hazardFixes.js`): 3 to 5 fixes per hazard (prevent / protect / recover), each with its agent and "in the plan" or "idea". No numbers on purpose. Sources: `public/layers/projects.json`, agents' prompt rules.
- **Numbers panel:** closes with ×, reopens with the "Numbers" button.
- **Fixes as 3D models in Utopia:** in progress (`src/map/fixes3d.js`, not wired yet).
- **Citizen dots:** one dot per about 50 residents (`public/layers/people.json`, `src/map/people.js`). A picture, not a count; people numbers come from the scoreboards.
- **Earth's turn:** each worst case in 3D over the real zones (`src/map/earth.js` and `src/map/earth/*.js`: flood, wildfire, landslide, quake, heat). Hazards stay at the worst case in every phase. Game-style effects (flames and smoke on buildings, water over flood zones, debris) are illustrative, drawn on PangeAI zones (`src/map/earth/fxkit.js`).
- **Hazard chips** (one at a time), 363 worst-case flood water surfaces, relocation routes, 880 clickable projects with sourced numbers, "Why this plan" table.
- **Buildings:** 117,235 Overture footprints at GHSL heights (100 m cell mean).
- **How it's built** (`src/BuildStory.jsx`): the twin assembled layer by layer, each step with its source.
- **Drone 3D** (`src/SplatGallery.jsx`): six Gaussian splats trained on Modal from a drone video, listed in `public/splats/index.json`. Shown inside the 3D city from Cesium ion (`src/map/splats3d.js`, needs the ion token); the iframe viewer is the keyless fallback. Positions are placed by hand (`assumption`).
- **Satellite model finds:** the bonus model's finds (`bonus/`).
- **Photoreal (optional):** Google Photorealistic 3D Tiles via Cesium ion.
- Tour, Fly (WASD), sound (M to mute).

## Run

```bash
python3 twin/scripts/build_layers.py   # optional: repacks data/derived + runs/* into twin/public/layers/
cd twin && npm install && npm run dev
```

Keyless mode works: no key needed, imagery loads, no terrain. `npm run build` makes a static bundle in `twin/dist`.

## Keys (all optional, set in `twin/.env.local`, not committed)

| Variable | Adds |
|---|---|
| `VITE_ARCGIS_KEY` | Esri World Imagery and world terrain |
| `VITE_CESIUM_ION_TOKEN` | the Photoreal button (Google 3D tiles via Cesium ion) |

Without them the twin falls back to Esri public World Imagery with no terrain, so it always opens.
