# Progress (branch ali/twin-polish)

## Done
- Twin on CesiumJS (upgraded); optional Photoreal (Google 3D tiles via Cesium ion).
- Drone 3D: Gaussian splats trained on Modal (6 kept in the twin and in Cesium ion) (splatfacto-big), cleaned and published by `splat/publish.py`, shown from `twin/public/splats/index.json` (PSNR per splat; places set by hand, tagged "assumption").
- "How it's built" story (7 steps: ground, buildings, heights, hazards, 25 years, plan, drone).
- Phase timeline: Today → phase 1–4 (council §7 pick each phase) → phase 5 = adopted plan (Utopia). Data: `layers/phases.json` from `scoring/export_phases.py`.
- Council panel: the 4 mayors' candidates per phase, each with an animated 2D sandbox, numbers from `runs/final`, ★ on the §7 pick, "adopt" sets the 3D phase.
- Citizens: one dot per ~50 residents (layers/people.json) fly to new homes per phase, pulse red in a shown hazard.
- Earth's turn 3D effects: `twin/src/map/earth.js` core + one file per effect in `twin/src/map/earth/` (flood, wildfire, landslide, quake, heat).
- Cesium ion: 6 Gaussian splat 3D Tiles assets (Ali kept these six; not a data claim: ion asset IDs): 6245620 Port cranes (shot12), 6245622 Winding hill streets (shot07), 6245624 Steep hillside homes (shot21), 6245626 Hilltop houses (shot08), 6245628 Rooftops up close (shot02), 6245630 Hill neighbourhood (shot09). `splat/ion_upload.py` is the REST route (not used for these).

- PangeAI upload: aac3a1aaf6c6dc96 is the OLD plan (104 features), kept as history. Shehryar's reworked plan (113 shapes) lands on main ~10:30; re-upload runs/final/plan_city.geojson from that commit.

## Next
- Full e2e rerun on the keyless dev server.
- Commit and push ali/twin-polish (never main): on hold until Ali or Codex says go.
- 1-minute film (waiting on Ali: keep or drop).

## Open issues
- Hazards do not escalate per phase: the brief locks the worst case; every phase is hit by the same worst case.
- Phase 5 in the council picked engineer; the final adopted plan is planner (Hazard-proof rubric). Both shown.
