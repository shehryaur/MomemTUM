# Valparaíso 3D twin

CesiumJS twin of the plan, on receipted data; design assumptions are labelled `assumption` on screen:

- 117,235 Overture building footprints at GHSL heights (100 m cell mean)
- six hazard chips (one at a time); 363 worst-case flood water surfaces
- 880 clickable projects with sourced numbers; new homes; Moves
- Tour; Fly (WASD); Earth's turn; "Why this plan" table
- Simulation: a recorded council run replayed step by step (below)

## Run

```bash
python3 twin/scripts/build_layers.py   # packs data/derived + runs/* into twin/public/layers/
cd twin && npm install && npm run dev
```

The twin runs locally (`npm run dev`, or `npm run build` for a static bundle in `twin/dist`).

Imagery: Esri World Imagery + terrain when `VITE_ARCGIS_KEY` is set (e.g. in `twin/.env.local`,
which is not committed); otherwise Esri public World Imagery with no terrain, so the twin always opens.

## Simulation (a replay, not a live model)

The Simulation tab replays `layers/sim.json`, built by `build_layers.py` from the recorded
`runs/sim/run.json`; it never calls a model and never falls back to the e2e fixture. Four sandboxes
(Engineer, Gardener, Neighbour, Planner) each propose a step, and the Hybrid is the §7 council's pick
across them. A step is one four-year municipal term, from `meta.start_year` to the last recorded step;
the horizon slider and ticks are labelled from that meta. The banner names the leading world at the
step by the judges' rubric. Only at the final step, and only when that world is the adopted plan in
`adoption.json`, does it add "Final step: this world becomes the Utopia"; the Utopia view is always
the judged, adopted plan. Run replays one recorded step every 1.5 s, and the 3D map follows the
leading world's step (vacated tiles, new homes, moves).
