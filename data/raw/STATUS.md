# PangeAI receipts: ledger state (2026-12-06)

- `data/ledger/*.jsonl` has one line per reply in `data/raw/replies/` (142 calls; the pending reply `pending_building_height_100m.json` has no line); each line has `raw_sha256` of its reply file and a `provenance` field.
- `calls_valparaiso_utopia.jsonl` (99 lines): calls made in Ali's session, with args and reply copied from the session transcript by `tool_use_id` (the valparaiso-utopia ledger sync). It holds the tile reads behind `data/derived/tiles.json`, the boundary save_shapes `2440026fe10d2f34` (returned ref `b608a41a0eabef52`, a different boundary save from this job's `ba7f5325a0e5a217`; both are described in the note in `data/boundary/valparaiso_mainland.geojson`. The tile reads and the headline check_city `533b3725f338e2f4` use b608; this job's own calls use ba7f) and export_grid `098cd9df0c2cdf13` (its GeoTIFF is `data/raw/grids/grid_100m_ebe6f318.tif`).
- Call ids are deterministic: the same args give the same call_id and reply (only the signed download URL changes). Re-called on 2026-12-06 with the logged args, identical replies: `aabada0aa4173e52`, `1e4073596ff3191e` and the 7 export_features calls (each has a `rechecks` entry in its ledger line). No ledger line records a re-call of `533b3725f338e2f4`, `fb3dff302f27c355` or `1baff74fe3c8503e`. The claim that every transcript copy of a reply (195) parses equal to the saved file cannot be checked from the repo (transcripts are not stored).
- Lines carry `"verified": true|false`; `data/check_receipts.py` trusts only verified lines whose reply sha256 matches.
- Unverified (`"verified": false`): the 9 shelter read_sites in `calls.jsonl` (no transcript; reply files re-shaped). Their site values equal the same tiles in verified reads, listed in `corroborated_by`.
- `pending_building_height_100m.json` below is a pending reply with no call_id. The export later finished as `b16d0be7390a5ecb`.

# PangeAI data job: status

Run 2026-12-05, about 22:46–22:56 UTC. data_version `2026-12-02b` on every call. Boundary ref `ba7f5325a0e5a217` (mainland Valparaíso, 310.84 km², from `data/boundary/valparaiso_mainland_simplified.geojson`).
Ledger: `data/ledger/calls.jsonl` (this job wrote its first 10 lines, one per finished call). Full replies: `data/raw/replies/<call_id>.json`.
Each downloaded file's sha256 starts with the 16-hex file ref PangeAI returned, so the downloads match the server's files.

| # | Step | Status | call_id | File | Size (bytes) | Notes |
|---|---|---|---|---|---:|---|
| 1 | save_shapes (boundary) | done | 33d1a4d60c565feb | data/raw/refs.json | — | ref `ba7f5325a0e5a217`, 1 feature, 310.84 km², 1,660 vertices |
| 2 | check_city | done | aabada0aa4173e52 | data/raw/baseline_compare.md | — | 264,336 residents; 3/6 hazards (quake city-wide, landslide, wildfire). Matches Ali's baseline within 0.05%, except coastal flood 297 vs 316 |
| 3 | export_grid building_height_100m | **failed (timed out)** | — (none issued) | — | — | Earth Engine export stayed at "built 0 of 4 grid pieces" for 9 tries from about 22:47:20 to 22:55:40 UTC (~8.5 min). Gave up as instructed. Last pending reply: `replies/pending_building_height_100m.json`. Pending pieces 471_534, 470_535, 471_535, 472_535. Calling again later with the same args should resume |
| 4 | export_grid 10 layers @100 m | done | 1e4073596ff3191e | data/raw/grid_solar_wind_landcover_terrain_green_biomass_cdd_pop.tif | 775,301 | All 10 layers in one call, no split needed: 20 bands (land_cover = 11 class-share bands), 401×218 cells, EPSG:4326. sha256 508eaa8a…058310 |
| 5a | export_features roads | done | 85b8b70d8f134715 | data/raw/features_roads.geojson | 6,890,038 | 16,938 roads, Overture 2026-11-18.0. sha256 ce7a6b48…58c8ea |
| 5b | export_features substations | done | 64b2e8333344d628 | data/raw/features_substations.geojson | 1,038 | 6 substations. sha256 4dde1cfc…278f51 |
| 5c | export_features power_lines | done | bd2b880e1a61b4bf | data/raw/features_power_lines.geojson | 16,753 | 23 lines (OSM, with voltages). sha256 a9ff7579…bff02 |
| 5d | export_features power_plants | done | 46450ea1eabe755f | data/raw/features_power_plants.geojson | 627 | 3 plants (WRI GPPD v1.3.0; the source is sparse). sha256 4deba403…41ff0e0 |
| 5e | export_features railways | done | 242bc30dfc6a0d76 | data/raw/features_railways.geojson | 71,709 | 28 railways. sha256 9878777a…2127f8 |
| 5f | export_features protected_areas | done | d1d92cee4dd6ea41 | data/raw/features_protected_areas.geojson | 119,089 | 4 protected areas. sha256 d171b617…bd0f7b |
| 5g | export_features waterways | done | bdfdf739e346337f | data/raw/features_waterways.geojson | 827 | 2 waterways. sha256 c14757c8…77531a |

No feature export was split into parts, since the area is 311 km², under the 2,500 km² cap.

Other notes:
- `data/raw/replies/0e0b075afe2c3603.json` (find_scenes) and `775ba171e1f9c9c9.json` (list_layers) were written by another process during this run. They are not part of this job; they are logged in `data/ledger/calls_scenes.jsonl`.
- Licences to cite: GHSL population licence is flagged "ambiguous"; GEM quake data is CC BY-NC-SA (non-commercial); the full list is in each reply's `sources`.
