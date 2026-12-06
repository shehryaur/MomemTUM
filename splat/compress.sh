#!/usr/bin/env bash
# Full .ply splat -> demo-light copies: floaters/NaN removed, .sog for the web twin, .html for a quick look.
# Usage: splat/compress.sh <name>   (reads ~/code/MomemTUM-assets/splats/<name>.ply)
set -euo pipefail
name=$1 dir=~/code/MomemTUM-assets/splats
mkdir -p "$dir/web"
npx -y @playcanvas/splat-transform -w "$dir/$name.ply" -N -F "$dir/web/$name.sog"
npx -y @playcanvas/splat-transform -w "$dir/web/$name.sog" "$dir/web/$name.html"
ls -la "$dir/web/$name".*
