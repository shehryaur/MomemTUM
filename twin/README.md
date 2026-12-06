# Valparaíso 3D twin

CesiumJS twin of the plan, on **real, receipted data only**:

- 117,235 Overture building footprints at GHSL heights (100 m cell mean)
- people as dots (1 per 50 residents, PangeAI 2025 population, source tiles only)
- hazard zones per tile from `read_sites` zone shares; 363 worst-case flood water surfaces
- every recorded mayor run: phase timeline, mayor rail, hazard cards (today → after), move arcs,
  learning curve, council bulletin, tile receipts on click, and **Earth's turn**

## Run

```bash
python3 twin/scripts/build_layers.py   # packs data/derived + runs/* into twin/public/layers/
cd twin && npm install && npm run dev
```

`npm run build` makes a static site in `twin/dist`. The GitHub Action `.github/workflows/pages.yml`
publishes it on every push to `plan-final`.

Imagery: Esri World Imagery + terrain when `VITE_ARCGIS_KEY` is set (repo secret `ARCGIS_KEY` for
the published site); otherwise OpenStreetMap on a flat globe, so the twin always opens.
