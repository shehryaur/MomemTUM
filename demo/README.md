# Demo

- `script.md`: 3-minute spoken demo. Clicks follow the story: Today, Council (four sandbox worlds), play 2030 to 2050 with the dots moving, Earth's turn, result sidebar, Drone 3D. Numbers are footnoted to receipts.
- `make_film.sh`: one command for the 1-minute film: `bash demo/make_film.sh` (about 6 min). Writes `demo/out/film.mp4` (1920x1080, about 60 s, no sound; `demo/out` is gitignored: never commit or upload it).
  Needs both dev servers running: keyless `:5190`, keyed `:5195` (Drone 3D city splat). Also needs `ffmpeg`, `node`, and playwright (`PLAYWRIGHT_PATH`, default the npx cache path used by `twin/e2e`).
  Env: `OUT_DIR`, `TWIN_URL`, `TWIN_KEYED_URL`, `PLAYWRIGHT_PATH`, `GPU=0` for software GL.
- `capture.mjs`: records raw footage (waits on testids, not fixed sleeps) and `marks.json`. `assemble.mjs`: cuts and cross-fades with ffmpeg.
  Shots: Tour, Earth's turn (coast, river, landslide, wildfire, finale), landslide "How we fight it", Council hover, Port cranes splat (shot12), final "people moved" number.
  If `demo/out/blender_fire.mp4` exists it is cross-faded in after the wildfire (about 4.5 s); otherwise skipped.

## 1-minute film plan

The film is cut from twin captures plus Blender fly-throughs of the drone splats (made with `splat/blender_render.py`; outputs kept outside the repo in `~/code/MomemTUM-assets/blender/`). The film and those outputs are not committed yet: TODO Ali to decide whether to keep or drop it, then add the zipped MP4 here.
