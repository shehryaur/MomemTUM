#!/usr/bin/env bash
# Copy the picked splats' viewer pages and thumbnails into the twin (only the 6 kept ones are committed; this refreshes them from MomemTUM-assets).
# Usage: splat/sync_twin.sh      (reads twin/public/splats/index.json)
set -euo pipefail
cd "$(dirname "$0")/.."
src=~/code/MomemTUM-assets/splats/web dst=twin/public/splats
for id in $(python3 -c "import json;print(' '.join(s['id'] for s in json.load(open('$dst/index.json'))['spots']))"); do
  cp "$src/$id.html" "$dst/$id.html"
  sips -Z 400 -s format jpeg -s formatOptions 80 "$src/$id.webp" --out "$dst/$id.thumb.jpg" >/dev/null  # card thumbnail, ~30 KB
done
rm -f "$dst"/*.webp
ls -la "$dst"
