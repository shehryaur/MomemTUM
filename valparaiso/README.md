# Valparaíso data (from `valparaiso-utopia`)

- `ledger/calls.jsonl`: every PangeAI call, with its verbatim reply in `data/raw/<call_id>.json`.
- `data/boundary/`: mainland commune boundary (PangeAI ref `b608a41a0eabef52`).
- `twin/data/zones/` + `zones.json`: worst-case hazard overlays (landslide, wildfire, river and coastal flood).
- `twin/data/flood.geojson`: flood water surfaces.
- `twin/data/buildings.geojson`: building footprints with visual heights. `height_source` beginning `assumed_` marks an assumption, not a measurement.
- `data/downloads/`: the grid exports these were built from. The large footprint and satellite files are left out; re-fetch them from the ledger.

File formats: `docs/TWIN-SCHEMA.md`. Rules: `docs/WORLD-RULES.md`.
