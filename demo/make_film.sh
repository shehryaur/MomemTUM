#!/usr/bin/env bash
# One command: capture the twin, then cut and join the 1-minute film.
#   bash demo/make_film.sh
# Env: OUT_DIR (default demo/out), TWIN_URL (keyless, :5190), TWIN_KEYED_URL (keyed, :5195), PLAYWRIGHT_PATH.
# Optional Blender clip: demo/out/blender_fire.mp4 (placed after Earth's wildfire; skipped if missing).
# Needs the two dev servers running, plus ffmpeg and node. The film stays in demo/out (gitignored): never commit or upload it.
set -euo pipefail
cd "$(dirname "$0")/.."
export OUT_DIR="${OUT_DIR:-demo/out}"
for u in "${TWIN_URL:-http://localhost:5190}" "${TWIN_KEYED_URL:-http://localhost:5195}"; do
  curl -sf -o /dev/null "$u" || { echo "FAIL: $u is not answering. Start the dev servers first." >&2; exit 1; }
done
command -v ffmpeg >/dev/null || { echo "FAIL: ffmpeg not found" >&2; exit 1; }
node demo/capture.mjs
node demo/assemble.mjs
echo "done: $OUT_DIR/film.mp4"
