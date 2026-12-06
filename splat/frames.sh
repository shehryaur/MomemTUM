#!/usr/bin/env bash
# Drone video -> sharp, evenly spaced frames for splat training.
# Usage: splat/frames.sh <video> <name> [fps=2] [width=1920]
set -euo pipefail
video=$1 name=$2 fps=${3:-2} width=${4:-1920}
out=~/code/MomemTUM-assets/frames/$name
mkdir -p "$out"
ffmpeg -hide_banner -loglevel error -i "$video" -vf "fps=$fps,scale=$width:-2" -q:v 2 "$out/%05d.jpg"
echo "$(ls "$out" | wc -l | tr -d ' ') frames -> $out"
