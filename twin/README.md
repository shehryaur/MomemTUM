# Valparaíso 3D twin

CesiumJS twin of the plan, on receipted data; design assumptions are labelled `assumption` on screen:

- 117,235 Overture building footprints at GHSL heights (100 m cell mean)
- six hazard chips (one at a time); 363 worst-case flood water surfaces
- 880 clickable projects with sourced numbers; new homes; Moves
- Tour; Fly (WASD); Earth's turn; "Why this plan" table

## Run

```bash
python3 twin/scripts/build_layers.py   # packs data/derived + runs/* into twin/public/layers/
cd twin && npm install && npm run dev
```

The twin runs locally (`npm run dev`, or `npm run build` for a static bundle in `twin/dist`).

Imagery: Esri World Imagery + terrain when `VITE_ARCGIS_KEY` is set (e.g. in `twin/.env.local`,
which is not committed); otherwise Esri public World Imagery with no terrain, so the twin always opens.
