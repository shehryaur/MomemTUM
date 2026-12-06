"""A6 step 4: a small U-Net on Modal GPUs, same labels and the same 4 spatial-block folds.

Input is the 2026 RGB only. For each fold k the net trains on random 128 px crops whose loss
counts only pixels inside the boundary and outside fold k's blocks, then predicts fold k's
blocks. The stitched out-of-fold probabilities replace the baseline's when they score better.
A fifth net trained on every block predicts the 2019 scene for building sites.

    uv run --with modal --with numpy modal run bonus/unet_modal.py      # Modal GPUs
    uv run --with modal --with numpy --with torch python bonus/unet_modal.py   # fallback: Apple GPU (MPS)
    # writes bonus/work/proba_unet.npy, proba_old_unet.npy, unet_folds.json
"""

from __future__ import annotations

import io
import json
from pathlib import Path

import modal

app = modal.App("momentum-a6-unet")
image = modal.Image.debian_slim(python_version="3.11").pip_install("torch==2.5.1", "numpy<2")
# the 40 MB scene goes up once to a volume instead of once per call
vol = modal.Volume.from_name("momentum-a6-scene", create_if_missing=True)

BLOCK, FOLDS, SEED = 200, 4, 0
CROP, STEPS, BATCH = 128, 2500, 32


def _train(npz: bytes, k: int, dev: str) -> bytes:
    import numpy as np
    import torch
    import torch.nn as nn
    import torch.nn.functional as F

    torch.manual_seed(SEED + k)
    if dev == "mps":
        torch.mps.manual_seed(SEED + k)
    d = np.load(io.BytesIO(npz))
    rgb = d["rgb"].astype("float32") / 255.0
    y = np.zeros(d["building"].shape, "int64")
    y[(d["green"] >= 0.6) & (d["building"] < 0.05)] = 2
    y[d["building"] >= 0.3] = 1
    inside = d["inside"].astype(bool)
    h, w = y.shape
    by, bx = np.mgrid[0:h, 0:w] // BLOCK
    perm = np.random.default_rng(SEED).permutation(int(by.max() + 1) * int(bx.max() + 1))
    fold = perm[by * (bx.max() + 1) + bx] % FOLDS
    train_mask = inside & (fold != k) if k < FOLDS else inside
    old = d["rgb_old"].astype("float32") / 255.0
    for i in range(3):  # match 2019 band mean and spread to 2026 (December vs May light)
        s, r = old[i][inside], rgb[i][inside]
        old[i] = np.clip((old[i] - s.mean()) / (s.std() + 1e-6) * r.std() + r.mean(), 0, 1)

    def block(cin, cout):
        return nn.Sequential(nn.Conv2d(cin, cout, 3, padding=1), nn.BatchNorm2d(cout), nn.ReLU(True),
                             nn.Conv2d(cout, cout, 3, padding=1), nn.BatchNorm2d(cout), nn.ReLU(True))

    class UNet(nn.Module):
        def __init__(self):
            super().__init__()
            self.e1, self.e2, self.e3, self.e4 = block(3, 32), block(32, 64), block(64, 128), block(128, 256)
            self.u3, self.d3 = nn.ConvTranspose2d(256, 128, 2, 2), block(256, 128)
            self.u2, self.d2 = nn.ConvTranspose2d(128, 64, 2, 2), block(128, 64)
            self.u1, self.d1 = nn.ConvTranspose2d(64, 32, 2, 2), block(64, 32)
            self.out = nn.Conv2d(32, 3, 1)

        def forward(self, x):
            e1 = self.e1(x)
            e2 = self.e2(F.max_pool2d(e1, 2))
            e3 = self.e3(F.max_pool2d(e2, 2))
            e4 = self.e4(F.max_pool2d(e3, 2))
            x = self.d3(torch.cat([self.u3(e4), e3], 1))
            x = self.d2(torch.cat([self.u2(x), e2], 1))
            x = self.d1(torch.cat([self.u1(x), e1], 1))
            return self.out(x)

    net = UNet().to(dev)
    opt = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=STEPS)
    counts = np.bincount(y[train_mask], minlength=3).astype("float32")
    weight = torch.tensor((counts.sum() / (3 * counts)) ** 0.5, device=dev)
    rgb_t = torch.from_numpy(rgb).to(dev)
    y_t = torch.from_numpy(y).to(dev)
    m_t = torch.from_numpy(train_mask).to(dev)
    rows, cols = np.nonzero(train_mask[: h - CROP, : w - CROP])
    rng = np.random.default_rng(SEED + k)
    net.train()
    for step in range(STEPS):
        idx = rng.integers(0, rows.size, BATCH)
        xs, ys, ms = [], [], []
        for r, c in zip(rows[idx], cols[idx]):
            x = rgb_t[:, r:r + CROP, c:c + CROP]
            t, mm = y_t[r:r + CROP, c:c + CROP], m_t[r:r + CROP, c:c + CROP]
            if rng.random() < 0.5:
                x, t, mm = x.flip(-1), t.flip(-1), mm.flip(-1)
            q = int(rng.integers(0, 4))
            xs.append(torch.rot90(x, q, (1, 2)))
            ys.append(torch.rot90(t, q, (0, 1)))
            ms.append(torch.rot90(mm, q, (0, 1)))
        x, t, mm = torch.stack(xs), torch.stack(ys), torch.stack(ms)
        loss = (F.cross_entropy(net(x), t, weight=weight, reduction="none") * mm).sum() / mm.sum().clamp(min=1)
        opt.zero_grad()
        loss.backward()
        opt.step()
        sched.step()

    net.eval()

    def predict(img: np.ndarray) -> np.ndarray:
        H, W = img.shape[1:]
        ph, pw = (-H) % 16 + 32, (-W) % 16 + 32
        x = torch.from_numpy(np.pad(img, ((0, 0), (16, ph - 16), (16, pw - 16)), mode="reflect")).to(dev)
        out = np.zeros((3, H, W), "float32")
        with torch.no_grad():
            T = 512
            for r in range(0, H, T):
                for c in range(0, W, T):
                    r1, c1 = min(r + T, H), min(c + T, W)
                    tile = x[:, r:r1 + 32 + (-(r1 - r)) % 16, c:c1 + 32 + (-(c1 - c)) % 16][None]
                    p = F.softmax(net(tile), 1)[0, :, 16:16 + r1 - r, 16:16 + c1 - c]
                    out[:, r:r1, c:c1] = p.cpu().numpy()
        return out.transpose(1, 2, 0)

    buf = io.BytesIO()
    if k < FOLDS:
        np.save(buf, predict(rgb).astype("float16"))
    else:
        np.save(buf, predict(old).astype("float16"))
    return buf.getvalue()


@app.function(image=image, gpu=["A10G", "L4", "T4"], timeout=3600, volumes={"/scene": vol})
def train_fold(k: int) -> bytes:
    import torch
    print(f"net {k} on {torch.cuda.get_device_name(0)}", flush=True)
    return _train(Path("/scene/scene.npz").read_bytes(), k, "cuda")


@app.local_entrypoint()
def main():
    work = Path(__file__).resolve().parent / "work"
    with vol.batch_upload(force=True) as up:
        up.put_file(str(work / "scene.npz"), "/scene.npz")
    print("scene uploaded to volume momentum-a6-scene", flush=True)
    stitch(list(train_fold.map(range(FOLDS + 1))), "Modal GPU (A10G/L4/T4), Shehryar's account")


def stitch(outs: list[bytes], where: str) -> None:
    import numpy as np

    work = Path(__file__).resolve().parent / "work"
    d = np.load(work / "scene.npz")
    h, w = d["inside"].shape
    by, bx = np.mgrid[0:h, 0:w] // BLOCK
    perm = np.random.default_rng(SEED).permutation(int(by.max() + 1) * int(bx.max() + 1))
    fold = perm[by * (bx.max() + 1) + bx] % FOLDS
    y = np.zeros((h, w), "uint8")
    y[(d["green"] >= 0.6) & (d["building"] < 0.05)] = 2
    y[d["building"] >= 0.3] = 1
    inside = d["inside"].astype(bool)
    proba = np.zeros((h, w, 3), "float16")
    acc = []
    for k in range(FOLDS):
        p = np.load(io.BytesIO(outs[k]))
        proba[fold == k] = p[fold == k]
        sel = (fold == k) & inside
        acc.append(float((p[sel].argmax(-1) == y[sel]).mean()))
        print(f"fold {k}: accuracy {acc[-1]:.3f}")
    np.save(work / "proba_unet.npy", proba)
    np.save(work / "proba_old_unet.npy", np.load(io.BytesIO(outs[FOLDS])))
    (work / "unet_folds.json").write_text(json.dumps({"fold_accuracy": acc, "trained_on": where}))


if __name__ == "__main__":  # local fallback: Apple GPU (MPS), same code and folds
    work = Path(__file__).resolve().parent / "work"
    npz = (work / "scene.npz").read_bytes()
    outs = []
    for k in range(FOLDS + 1):
        outs.append(_train(npz, k, "mps"))
        print(f"trained net {k}", flush=True)
    stitch(outs, "local Apple M4 GPU (MPS)")
