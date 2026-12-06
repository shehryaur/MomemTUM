# Demo
- `script.md`: 3-minute spoken demo, numbers footnoted to receipts.
- `capture.mjs`: records the 1-minute film (20 s overview, four hazard chips, Earth's turn). Not recorded yet.
  Record (from repo root, twin running via `cd twin && npm run dev`):
  `node demo/capture.mjs` (writes `demo/out/`, not committed; set `OUT_DIR` to change)
  Needs: `playwright` with chromium (`npm i playwright`, or point `PLAYWRIGHT_PATH` at an existing install), `ffmpeg` (with `ffprobe`), `zip`.
  Env: `TWIN_URL` (default: the local Vite dev server address), `OUT_DIR` (default `demo/out`), `PLAYWRIGHT_PATH` (default: `playwright` resolved normally).
  The script exits non-zero if a control is missing, Earth's turn did not run, or the film is not about 60 s.
