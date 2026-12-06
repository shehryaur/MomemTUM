# Demo
- `script.md`: 3-minute live flythrough plus the 1-minute film; every number is read from `runs/final/adopted_scoreboard.json` or `adoption.json` and cited next to it.
- `capture.mjs`: records the 1-minute film (Today chips, Simulation Run to step 18, Utopia, Earth's turn ending with all worst cases on). Not recorded yet.
  Record (from repo root, twin running via `cd twin && npm run dev`):
  `node demo/capture.mjs` (writes `demo/out/`, not committed; set `OUT_DIR` to change)
  Needs: `playwright` with chromium (`npm i playwright`, or point `PLAYWRIGHT_PATH` at an existing install), `ffmpeg` (with `ffprobe`), `zip`.
  Env: `TWIN_URL` (default: the local Vite dev server address), `OUT_DIR` (default `demo/out`), `PLAYWRIGHT_PATH` (default: `playwright` resolved normally).
  The script exits non-zero if a control is missing, Earth's turn did not run, or the film is not about 60 s.
