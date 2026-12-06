"""Turn a trained splat (.ply) into demo-ready files: centred, ground level, up = +Y, scaled so the dense part is ~10 m.

Writes to ~/code/MomemTUM-assets/splats/web/:
  <name>.sog   compressed splat for the twin's viewer (PlayCanvas SOG)
  <name>.html  self-contained viewer that opens on a 3/4 view from above
  <name>.spz   compressed splat for Cesium ion (decimated to stay under --max-mb)
  <name>.webp  preview render from the opening view
Run: uv run --with numpy --with plyfile --with pillow python splat/publish.py <name> --contact   (pick a side)
     uv run --with numpy --with plyfile --with pillow python splat/publish.py <name> --az 180

splat-transform reads a PLY into its own frame, which is the file frame with x and y negated; every
translate/rotate it does and every camera it renders is in that frame, so the maths below works there.
"""

import argparse
import json
import subprocess
from pathlib import Path

import numpy as np
from plyfile import PlyData

SPLATS = Path("~/code/MomemTUM-assets/splats").expanduser()
WEB = SPLATS / "web"
ST = ["npx", "-y", "@playcanvas/splat-transform", "-w", "-q"]
RADIUS = 10.0  # the dense part of each scene is scaled to this radius (60th percentile)
CROP = 1.4  # keep splats within CROP * RADIUS: the rim is never seen from enough angles and renders as streaks


def frame(ply: Path, keep: float = 0.7):
    v = PlyData.read(str(ply))["vertex"]
    p = np.stack([v["x"], v["y"], v["z"]], 1).astype(float)
    if "opacity" in v.data.dtype.names:
        p = p[1 / (1 + np.exp(-np.asarray(v["opacity"], float))) > 0.5]
    p[:, :2] *= -1  # into splat-transform's frame
    d = np.linalg.norm(p - np.median(p, 0), axis=1)
    dense = p[d < np.percentile(d, keep * 100)]
    c = dense.mean(0)
    w, vec = np.linalg.eigh(np.cov((dense - c).T))
    r = float(np.percentile(np.linalg.norm(dense - c, axis=1), 60))
    return c, vec[:, 0], r


def euler_to_y(n: np.ndarray) -> tuple[float, float]:
    """Angles (deg) about X then Z that carry unit vector n onto +Y."""
    ax = np.degrees(np.arctan2(-n[2], n[1]))  # about X: kill the z part
    y_after = np.hypot(n[1], n[2])
    az = np.degrees(np.arctan2(n[0], y_after))  # about Z: kill the x part
    return ax, az


def run(*args):
    subprocess.run([*ST, *map(str, args)], check=True, capture_output=True)


def sharpness(webp: Path) -> float:
    from PIL import Image

    g = np.asarray(Image.open(webp).convert("L"), float)
    lap = 4 * g[1:-1, 1:-1] - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]
    lit = (g > 20).mean()
    return float(lap.var() * lit)


def normalise(name: str) -> Path:
    src = SPLATS / f"{name}.ply"
    c, n, r = frame(src)
    best = None
    for sign in (1, -1):
        ax, az = euler_to_y(sign * n)
        out = WEB / f"{name}.norm{sign}.ply"
        s = RADIUS / r
        run(src, "-N", "-t", ",".join(f"{-x:.6f}" for x in c), "-r", f"{ax:.4f},0,0", "-r", f"0,0,{az:.4f}",
            "-s", f"{s:.6f}", "-S", f"0,0,0,{RADIUS * CROP}", "-F", f"{RADIUS / 60:.3f},0.1,0.004", out)
        # crop before the floater filter, and size its voxels to the scene: on an unbounded scene it can run for an hour
        img = WEB / f"{name}.test{sign}.webp"
        render(out, opening_camera(), img, "480x270")
        score = sharpness(img)
        if best is None or score > best[0]:
            best = (score, out)
    for sign in (1, -1):
        (WEB / f"{name}.test{sign}.webp").unlink(missing_ok=True)
        if WEB / f"{name}.norm{sign}.ply" != best[1]:
            (WEB / f"{name}.norm{sign}.ply").unlink(missing_ok=True)
    return best[1]


def opening_camera(az: float = 0, el: float = 65) -> dict:
    """Camera on a sphere around the centre: az degrees around +Y, el degrees above the ground."""
    d, a, e = RADIUS * 1.45, np.radians(az), np.radians(el)
    pos = [d * np.cos(e) * np.sin(a), d * np.sin(e), d * np.cos(e) * np.cos(a)]
    return {"position": [round(float(x), 2) for x in pos], "target": [0, 0, 0], "fov": 50}


def contact(name: str):
    """Four opening views (az 0/90/180/270) side by side, so a person can pick the cleanest side to open on."""
    from PIL import Image

    norm = normalised(name)
    sheet = Image.new("RGB", (960, 540))
    for i, az in enumerate((0, 90, 180, 270)):
        img = WEB / f"{name}.az{az}.webp"
        render(norm, opening_camera(az), img, "480x270")
        sheet.paste(Image.open(img), ((i % 2) * 480, (i // 2) * 270))
        img.unlink()
    sheet.save(WEB / f"{name}.contact.jpg")


def normalised(name: str) -> Path:
    for sign in (1, -1):
        if (WEB / f"{name}.norm{sign}.ply").exists():
            return WEB / f"{name}.norm{sign}.ply"
    return normalise(name)


def render(ply: Path, cam: dict, out: Path, res: str):
    run(ply, "--camera-pos", ",".join(map(str, cam["position"])), "--camera-target", "0,0,0", "--camera-up", "0,1,0",
        "--camera-fov", cam["fov"], "--resolution", res, out)


def publish(name: str, max_mb: float, az: float):
    norm = normalised(name)
    cam = opening_camera(az)
    render(norm, cam, WEB / f"{name}.webp", "1280x720")
    run(norm, WEB / f"{name}.sog")
    settings = WEB / f"{name}.settings.json"
    base = json.loads((Path(__file__).parent / "viewer_settings.json").read_text())
    base["cameras"] = [{"initial": cam}]
    settings.write_text(json.dumps(base))
    run(WEB / f"{name}.sog", "--viewer-settings", settings, WEB / f"{name}.html")
    spz = WEB / f"{name}.spz"
    run(norm, spz)
    keep = 100
    while spz.stat().st_size / 1e6 > max_mb and keep > 10:
        keep = int(keep * max_mb / (spz.stat().st_size / 1e6) * 0.95)
        dec = WEB / f"{name}.dec.ply"
        run(norm, "--decimate-adaptive", f"{keep}%", dec)
        run(dec, spz)
        dec.unlink()
    norm.unlink()
    print(json.dumps({"name": name, "sog_mb": round((WEB / f"{name}.sog").stat().st_size / 1e6, 1),
                      "spz_mb": round(spz.stat().st_size / 1e6, 1), "spz_keep_pct": keep}))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("names", nargs="+")
    ap.add_argument("--max-mb", type=float, default=9.5)
    ap.add_argument("--az", type=float, default=0, help="side to open on, from the contact sheet")
    ap.add_argument("--contact", action="store_true", help="only write <name>.contact.jpg (views from 4 sides)")
    a = ap.parse_args()
    WEB.mkdir(parents=True, exist_ok=True)
    for nm in a.names:
        contact(nm) if a.contact else publish(nm, a.max_mb, a.az)
