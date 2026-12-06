# Twin data contract (v2, 2026-12-05)

One rule: **the twin shows only what the backend computed, and every number on screen carries its source.**
A source is a PangeAI `call_id`, `"computed:<script>"` for a committed step on receipted inputs, or
`"assumption"` (shown in the UI with an "assumption" tag). Nothing else.

## Adopted plan
`scoring/adopt.py` picks the final plan by the brief's Hazard-proof rubric over the four phase-5 plans
(gate: fewer people and buildings than today in each of the four movable hazards, landslide, wildfire, river flood and coastal flood; liquefaction has no residents today; then most hazard x {people, buildings}
cells won; then least biomass lost). It writes `runs/final/adopted_plan.json`,
`runs/final/adopted_scoreboard.json` and `runs/final/adoption.json`. The council history
(`runs/final/p*_hybrid_*`) stays as recorded. Everything downstream (export, README, twin) reads the
adopted plan.

## Files `twin/scripts/build_layers.py` writes (in `twin/public/layers/`)

### `projects.json`
```json
{
  "plan": "runs/final/adopted_plan.json",
  "adopted_from": "hybrid",
  "projects": [
    {
      "id": "asset-wind-108",             // unique, stable: <kind>-<type>-<index in plan list>
      "kind": "asset",                    // "asset" | "measure" | "land_use"
      "type": "wind",                     // plan type string
      "label": "Wind turbine",            // short human name
      "hazards": [],                      // hazards it defends (from mayors/infra.json for measures)
      "tile": "D5-r175-c355",
      "lon": <tile centroid>, "lat": <tile centroid>,  // from the tile ring in tiles.json, deterministic offset per index so icons don't stack
      "what": "one line, from infra.json 'what' or a fixed label",
      "rule": null,                       // measures: infra.json rule ids joined, else the plan item's rule string, else null; assets and land use are always null
      "numbers": [
        {"name": "Power", "value": 0.6261, "unit": "MW", "source": "computed:engine/solver.py"},
        {"name": "Site safety check", "value": null, "unit": "", "source": "8cbd1f32e1a6a783"},
        {"name": "Wind power at 100 m", "value": 270.1, "unit": "W/m2", "source": "1e4073596ff3191e"}
      ]
    }
  ]
}
```
A call_id source is allowed only when that reply contains that exact value (or the tile field it carries).
Numbers come only from the plan item itself (with its `call_id`) and the tile's receipted fields in
`data/derived/tiles.json` (`solar_pvout`, `wind_power_100m`, `slope_mean_deg`, `biomass_t`,
`green_ha`, `in_zone.*` from the tile `call_id`). Plan-item numbers (power, energy, residents
covered) always get `"source": "computed:engine/<file>.py"` (`item_number` in `build_layers.py`); the
item's `call_id` is shown only as the "Site safety check" row (value null), never as the number's source.

### `adoption.json`
Copy of `runs/final/adoption.json` plus `today`/`today_built` per hazard and the adopted scoreboard's
`after`, `after_built` (the liquefaction entry is labelled by its source in `sources`), `people_moved`, `biomass_t`, `green_ha`, power summary. The sidebar reads only this
for its big numbers.

`sources` names each block's source (`today`: check_city call_id; `after`, `people_moved`:
`computed:scoring/adopt.py`; `power`: `computed:mayors/power.py`).

### `plan.json`
The adopted plan for the Utopia view: `vacated` (tile ids emptied), `placed`
(`{tile, residents, floors, footprint_m2, height_m, storey_m, source}`; floors and footprint from
`scoring/export_plan.py`, height = floors x `storey_m`, an assumption shown as such), and `flows`
(`{from, to, people}`). Moves are drawn only when the Moves chip is on.

### `sim.json`
A replay document: `build_layers.py::build_sim` copies `meta`, `today`, `worlds`, `winner_by_step` and
`tiles_ref` from the recorded `runs/sim/run.json`. `meta` carries `start_year`, `step_years`,
`max_steps`, `replay_note`, the step budgets (`people_per_step` is an assumption; `land_ha_per_step`
is computed from free safe land / terms) and `step_sources` (why a step is one four-year term).
`worlds.<world>[i]` is step `i + 1` for the four sandboxes and the hybrid: `scoreboard.after` (people
per hazard), `after_built`, `vacated`, `built` (`{tile, residents}`), `decisions`
(`{tile, to, people}`), and for the hybrid `picked_from` / `pick_reason`. `winner_by_step[k]` names
the leading world at step `k` with the rubric's `gate`, `cells_won` and `rule`. The app only reads
this file; Run replays it (no live model calls), and the 3D view follows the leading world's step.

Existing files (`tiles.json`, `buildings.json`, `flood.json`, `boundary.json`, `people.json`,
`finds.json`, `runs.json`, `meta.json`) keep their shape. `runs.json` gains nothing; the twin's main view
is the adopted plan. `people.json` is the dot layer (1 dot ≈ 50 people, from the per-tile residents);
the receipted city population is 264,210 (check_city `533b3725f338e2f4`), which is the total to quote.
Dot and per-tile counts are in `meta.json`, generated by `twin/scripts/build_layers.py`.

## Pick payload (TwinMap -> App)
`onPick({kind: "project", id})`, `onPick({kind: "tile", id})`, `onPick({kind: "home", id: tile})` or
`onPick({kind: "find", id})` with find ids `pick-<n>` (the ten checked picks) or `find-<index>`.
App looks the id up in the loaded JSON; TwinMap never formats numbers.

## Hazards the twin can switch on (all six)
`flood_coast`, `flood_river`, `landslide`, `wildfire`, `liquefaction`, `hot_days`.
Draw each only inside its real zone (tile zone_share > 0, flood polygons for floods). Liquefaction has 0
residents (say so). `hot_days` is city-wide and coarse (about 28 km, see `docs/DATA-LIMITS.md`; say so; draw as a light whole-city tint).
One hazard at a time by default.

## Test hook (always on)
`window.__twin = { ready: bool, viewer, projects: [...ids], screenPos(id) -> {x, y} | null,
  camera() -> {lon, lat, height, heading, pitch}, tour(): Promise, hazard(name|null), picked() }`.
With render-on-demand, `screenPos` and `camera` call `viewer.scene.requestRender()` first.
