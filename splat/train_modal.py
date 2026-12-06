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
    n, total = _posed(proc)
    if n < 0.6 * total and (best := _biggest(Path(proc) / "colmap/sparse")) is not None:
        _use_model(name, best)
        n, total = _posed(proc)
    if n < 0.6 * total:
        raise RuntimeError(f"{name}: only {n}/{total} frames got a camera pose; run the fix entrypoint")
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


def _posed(proc: str) -> tuple[int, int]:
    frames = json.load(open(f"{proc}/transforms.json"))["frames"] if Path(f"{proc}/transforms.json").exists() else []
    return len(frames), len(list(Path(f"{proc}/images").glob("*")))


def _use_model(name: str, model_dir: Path) -> float:
    import subprocess

    proc = f"{ROOT}/{name}/proc"
    subprocess.run(["ns-process-data", "images", "--data", f"{ROOT}/{name}/frames", "--output-dir", proc,
                    "--skip-colmap", "--skip-image-processing", "--colmap-model-path", str(model_dir.relative_to(proc))], check=True)
    n, total = _posed(proc)
    print(f"[{name}] {model_dir.relative_to(proc)} posed {n}/{total}", flush=True)
    return n / max(total, 1)


def _biggest(sparse: Path) -> Path | None:
    models = [m for m in sparse.glob("*") if (m / "images.bin").exists()]
    return max(models, key=lambda m: (m / "images.bin").stat().st_size) if models else None


@app.function(image=image, cpu=16, memory=32768, volumes={ROOT: vol}, timeout=3 * 3600)
def repose(name: str, min_posed: float = 0.6) -> float:
    """Fix a shot whose transforms.json has too few camera poses. nerfstudio always reads colmap/sparse/0, but COLMAP
    often puts most frames in sparse/1, so first take the biggest model it already made. If that is still too small,
    rerun only the mapper on the saved matches with settings that start on low-parallax drone footage."""
    import subprocess

    proc = Path(f"{ROOT}/{name}/proc")
    share = 0.0
    if (best := _biggest(proc / "colmap/sparse")) is not None:
        share = _use_model(name, best)
    if share < min_posed:
        out = proc / "colmap/sparse_relaxed"
        subprocess.run(["rm", "-rf", str(out)], check=True)
        out.mkdir(parents=True)
        subprocess.run(["colmap", "mapper", "--database_path", str(proc / "colmap/database.db"), "--image_path", str(proc / "images"),
                        "--output_path", str(out), "--Mapper.init_min_tri_angle", "2", "--Mapper.init_min_num_inliers", "40",
                        "--Mapper.abs_pose_min_num_inliers", "15", "--Mapper.multiple_models", "1",
                        "--Mapper.ba_global_function_tolerance", "1e-6", "--Mapper.num_threads", "16"], check=True)
        if (best := _biggest(out)) is not None:
            share = max(share, _use_model(name, best))
    vol.commit()
    return share


@app.function(image=image, gpu="A100-40GB", cpu=8, memory=32768, volumes={ROOT: vol}, timeout=6 * 3600, max_containers=10)
def train_only(name: str, model: str = "splatfacto-big", iters: int = 30000) -> str:
    import subprocess

    d = f"{ROOT}/{name}"
    subprocess.run(["ns-train", model, "--data", f"{d}/proc", "--output-dir", f"{d}/out2", "--max-num-iterations", str(iters),
                    "--viewer.quit-on-train-completion", "True", "--pipeline.model.cull-alpha-thresh", "0.005",
                    "nerfstudio-data", "--downscale-factor", "1"], check=True)
    cfg = sorted(Path(f"{d}/out2").rglob("config.yml"))[-1]
    subprocess.run(["ns-export", "gaussian-splat", "--load-config", str(cfg), "--output-dir", f"{d}/export"], check=True)
    vol.commit()
    return f"{name}/export/splat.ply"


@app.local_entrypoint()
def fix(names: str, min_posed: float = 0.6, iters: int = 30000, posed: bool = False):
    """Repose weak shots on CPU, then retrain the ones that now have enough camera poses.
    --posed skips reposing (the shots already passed it): one hopeless shot's mapper can otherwise hold up the rest."""
    names = names.split(",")
    shares = [1.0] * len(names) if posed else list(repose.map(names, return_exceptions=True))
    good = []
    for n, r in zip(names, shares):
        print(f"{n}: {'FAILED ' + str(r) if isinstance(r, Exception) else f'{r:.0%} posed'}")
        if not isinstance(r, Exception) and r >= min_posed:
            good.append(n)
    dst = Path("~/code/MomemTUM-assets/splats").expanduser()
    for n, rel in zip(good, train_only.starmap([(n, "splatfacto-big", iters) for n in good], return_exceptions=True)):
        if isinstance(rel, Exception):
            print(f"{n}: FAILED {rel}")
            continue
        with open(dst / f"{n}.ply", "wb") as f:
            for chunk in vol.read_file(rel):
                f.write(chunk)
        print(f"{n}: {(dst / f'{n}.ply').stat().st_size / 1e6:.0f} MB")


@app.function(image=image, gpu="A10G", timeout=900)
def check() -> str:
    import subprocess

    run = lambda *c: subprocess.run(c, capture_output=True, text=True).stdout.strip().splitlines()[:1]  # noqa: E731
    out = f"gpu={run('nvidia-smi', '-L')} colmap={run('colmap', '-h')} ns={run('which', 'ns-train')} ffmpeg={run('ffmpeg', '-version')}"
    print(out, flush=True)
    return out


@app.function(image=image, cpu=2, volumes={ROOT: vol}, timeout=600)
def inspect() -> str:
    """Posed share and COLMAP sub-model sizes for every job on this volume, plus the mapper's help for flag names."""
    import subprocess

    lines = []
    for d in sorted(Path(ROOT).iterdir()):
        proc = d / "proc"
        if not proc.exists():
            continue
        n, total = _posed(str(proc))
        models = {m.name: (m / "images.bin").stat().st_size for m in (proc / "colmap/sparse").glob("*") if (m / "images.bin").exists()}
        lines.append(f"{d.name}: posed {n}/{total} models(images.bin bytes)={models}")
    h = subprocess.run(["colmap", "mapper", "-h"], capture_output=True, text=True).stdout
    lines += [l for l in h.splitlines() if any(k in l for k in ("init_", "forward", "ba_refine", "function_tolerance", "multiple_models"))]
    out = "\n".join(lines)
    print(out, flush=True)
    return out


@app.function(image=image.pip_install("pillow"), gpu="A10G", cpu=4, memory=16384, volumes={ROOT: vol}, timeout=1800, max_containers=10)
def evaluate(name: str) -> dict:
    """Score a trained splat: PSNR/SSIM on nerfstudio's eval frames, plus a 3-frame strip (render above, photo below)."""
    import subprocess

    from PIL import Image

    d = Path(f"{ROOT}/{name}")
    cfg = max(d.glob("out*/**/config.yml"), key=lambda p: p.stat().st_mtime)
    subprocess.run(["ns-eval", "--load-config", str(cfg), "--output-path", str(d / "eval.json")], check=True)
    renders = d / "renders"
    subprocess.run(["rm", "-rf", str(renders)], check=True)
    subprocess.run(["ns-render", "dataset", "--load-config", str(cfg), "--split", "train", "--output-path", str(renders),
                    "--rendered-output-names", "rgb", "gt-rgb"], check=True)
    rgb = sorted(renders.rglob("rgb/*.jpg")) or sorted(renders.rglob("rgb/*.png"))
    gt = sorted(renders.rglob("gt-rgb/*.jpg")) or sorted(renders.rglob("gt-rgb/*.png"))
    picks = [len(rgb) // 6, len(rgb) // 2, 5 * len(rgb) // 6]
    w = 640
    tiles = [[Image.open(src[i]).convert("RGB") for i in picks] for src in (rgb, gt)]
    h = int(tiles[0][0].height * w / tiles[0][0].width)
    sheet = Image.new("RGB", (w * 3, h * 2))
    for r, row in enumerate(tiles):
        for c, im in enumerate(row):
            sheet.paste(im.resize((w, h)), (c * w, r * h))
    sheet.save(d / "preview.jpg", quality=85)
    vol.commit()
    res = json.load(open(d / "eval.json"))["results"]
    return {"name": name, "psnr": round(res["psnr"], 2), "ssim": round(res["ssim"], 3), "frames": len(rgb)}


@app.local_entrypoint()
def score(names: str):
    dst = Path("~/code/MomemTUM-assets/splats/previews").expanduser()
    dst.mkdir(parents=True, exist_ok=True)
    names = names.split(",")
    for n, r in zip(names, evaluate.map(names, return_exceptions=True)):
        if isinstance(r, Exception):
            print(f"{n}: EVAL FAILED {r}")
            continue
        with open(dst / f"{n}.jpg", "wb") as f:
            for chunk in vol.read_file(f"{n}/preview.jpg"):
                f.write(chunk)
        print(f"SCORE {json.dumps(r)}", flush=True)
