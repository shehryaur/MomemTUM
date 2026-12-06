"""Gaussian splats of Valparaíso from the drone video, one splat per shot, all shots on parallel Modal GPUs.

Remote, per shot: ffmpeg frames (watermarks cropped) -> COLMAP poses (ns-process-data) -> splatfacto(-big) -> .ply
Run:    MODAL_PROFILE=shehryar-hassan modal run splat/train_modal.py --video <mp4>
Output: ~/code/MomemTUM-assets/splats/<shot>.ply
"""

import json
from pathlib import Path

import modal

app = modal.App("valparaiso-splat")
vol = modal.Volume.from_name("valparaiso-splat", create_if_missing=True)
image = modal.Image.from_registry("ghcr.io/nerfstudio-project/nerfstudio:latest", add_python="3.11").env({"QT_QPA_PLATFORM": "offscreen"})
ROOT = "/vol"
VIDEO = f"{ROOT}/drone.mp4"
CROP = "crop=iw:ih-190:0:95"  # drops the burned-in "Valparaíso" and "#TheTMax" text (top right, bottom left)


@app.function(image=image, gpu="A100-40GB", cpu=8, memory=32768, volumes={ROOT: vol}, timeout=6 * 3600, max_containers=10)  # workspace limit: 10 GPUs
def train(name: str, segs: list, model: str = "splatfacto-big", iters: int = 30000, fps: float = 3,
          width: int = 1600, matching: str = "sequential") -> str:
    import subprocess

    def sh(*cmd):
        print(f"[{name}] +", " ".join(cmd), flush=True)
        subprocess.run(cmd, check=True)

    d = f"{ROOT}/{name}"
    frames, proc, out = f"{d}/frames", f"{d}/proc", f"{d}/out"
    Path(frames).mkdir(parents=True, exist_ok=True)
    for i, (start, end) in enumerate(segs):
        sh("ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", str(start), "-to", str(end), "-i", VIDEO,
           "-vf", f"{CROP},fps={fps},scale={width}:-2", "-q:v", "2", f"{frames}/{i}_%05d.jpg")
    sh("ns-process-data", "images", "--data", frames, "--output-dir", proc, "--matching-method", matching)
    if not Path(f"{proc}/transforms.json").exists():
        raise RuntimeError(f"{name}: COLMAP found no camera poses")
    sh("ns-train", model, "--data", proc, "--output-dir", out, "--max-num-iterations", str(iters),
       "--viewer.quit-on-train-completion", "True", "--pipeline.model.cull-alpha-thresh", "0.005",
       "nerfstudio-data", "--downscale-factor", "1")
    cfg = sorted(Path(out).rglob("config.yml"))[-1]
    sh("ns-export", "gaussian-splat", "--load-config", str(cfg), "--output-dir", f"{d}/export")
    vol.commit()
    return f"{name}/export/splat.ply"


@app.local_entrypoint()
def main(video: str, shots: str = "splat/shots.json", jobs: str = "", model: str = "splatfacto-big", iters: int = 30000,
         only: str = "", fps: float = 3, matching: str = "sequential"):
    """Default: one splat per shot in shots.json. --jobs <json>: a list of {name, segs, fps, matching, iters}."""
    if not [e for e in vol.listdir("/") if e.path == "drone.mp4"]:
        with vol.batch_upload() as up:
            up.put_file(str(Path(video).expanduser()), "drone.mp4")
        print("uploaded video")
    if jobs:
        todo = json.load(open(jobs))
    else:
        todo = [{"name": f"shot{i:02d}", "segs": [ab]} for i, ab in enumerate(json.load(open(shots))["shots"], 1)]
    if only:
        todo = [j for j in todo if j["name"] in only.split(",")]
    args = [(j["name"], j["segs"], model, j.get("iters", iters), j.get("fps", fps), 1600, j.get("matching", matching)) for j in todo]
    print(f"training {len(args)} splats in parallel (max 10 GPUs)…")
    dst = Path("~/code/MomemTUM-assets/splats").expanduser()
    for (name, *_), rel in zip(args, train.starmap(args, return_exceptions=True)):
        if isinstance(rel, Exception):
            print(f"{name}: FAILED {rel}")
            continue
        with open(dst / f"{name}.ply", "wb") as f:
            for chunk in vol.read_file(rel):
                f.write(chunk)
        print(f"{name}: {(dst / f'{name}.ply').stat().st_size / 1e6:.0f} MB")


@app.function(image=image, gpu="A10G", timeout=900)
def check() -> str:
    import subprocess

    run = lambda *c: subprocess.run(c, capture_output=True, text=True).stdout.strip().splitlines()[:1]  # noqa: E731
    out = f"gpu={run('nvidia-smi', '-L')} colmap={run('colmap', '-h')} ns={run('which', 'ns-train')} ffmpeg={run('ffmpeg', '-version')}"
    print(out, flush=True)
    return out
