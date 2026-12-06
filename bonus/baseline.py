"""A6 step 2 (CPU baseline): a pixel classifier on RGB and local texture, out-of-fold.

Classes: 0 other, 1 building (Overture covers >= 30 % of the 10 m pixel), 2 green (land-cover
tree/shrub/grass >= 60 % and no building). Only pixels inside the boundary are used.
Spatial-block cross-validation: 2 km blocks in 4 folds, so every prediction comes from a model
that never saw the labels of that block.

    uv run --with numpy --with scipy --with scikit-learn python bonus/baseline.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from scipy.ndimage import uniform_filter
from sklearn.ensemble import HistGradientBoostingClassifier

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "bonus/work"
BLOCK = 200  # px = 2 km
FOLDS = 4
SEED = 0
TRAIN_PER_FOLD = 400_000
CLASSES = ("other", "building", "green")


def labels(d) -> np.ndarray:
    y = np.zeros(d["building"].shape, "uint8")
    y[(d["green"] >= 0.6) & (d["building"] < 0.05)] = 2
    y[d["building"] >= 0.3] = 1
    return y


def features(rgb: np.ndarray) -> np.ndarray:
    x = rgb.astype("float32") / 255.0
    feats = [x[i] for i in range(3)]
    for size in (3, 7, 15):
        for i in range(3):
            m = uniform_filter(x[i], size)
            feats += [m, np.sqrt(np.maximum(uniform_filter(x[i] ** 2, size) - m ** 2, 0))]
    r, g, b = x
    feats += [(g - r) / (g + r + 1e-3), (r - b) / (r + b + 1e-3), x.mean(0)]
    return np.stack(feats, -1)


def match(src: np.ndarray, ref: np.ndarray, mask: np.ndarray) -> np.ndarray:
    out = np.empty_like(src)
    for i in range(3):
        s, r = src[i][mask].astype("float32"), ref[i][mask].astype("float32")
        z = (src[i].astype("float32") - s.mean()) / (s.std() + 1e-6)
        out[i] = np.clip(z * r.std() + r.mean(), 0, 255).astype("uint8")
    return out


def folds(shape) -> np.ndarray:
    h, w = shape
    by, bx = np.mgrid[0:h, 0:w] // BLOCK
    rng = np.random.default_rng(SEED)
    perm = rng.permutation(int(by.max() + 1) * int(bx.max() + 1))
    return (perm[by * (bx.max() + 1) + bx] % FOLDS).astype("uint8")


def main() -> None:
    d = np.load(WORK / "scene.npz")
    y, inside = labels(d), d["inside"].astype(bool)
    X = features(d["rgb"])
    fold = folds(y.shape)
    proba = np.zeros(y.shape + (3,), "float32")
    rng = np.random.default_rng(SEED)
    per_fold = []
    for k in range(FOLDS):
        tr = np.flatnonzero((inside & (fold != k)).ravel())
        tr = rng.choice(tr, min(TRAIN_PER_FOLD, tr.size), replace=False)
        clf = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.1, random_state=SEED,
                                             class_weight="balanced")
        clf.fit(X.reshape(-1, X.shape[-1])[tr], y.ravel()[tr])
        te = (fold == k)
        proba[te] = clf.predict_proba(X[te])
        yk, pk = y[te & inside], proba[te & inside].argmax(-1)
        per_fold.append(float((yk == pk).mean()))
        print(f"fold {k}: accuracy {per_fold[-1]:.3f}")
    np.save(WORK / "proba_baseline.npy", proba.astype("float16"))

    # 2019 scene: one model on all labelled pixels, applied to the old image after matching each
    # band's mean and spread to 2026 (December vs May light); used only to find building sites.
    tr = rng.choice(np.flatnonzero(inside.ravel()), TRAIN_PER_FOLD, replace=False)
    clf = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.1, random_state=SEED,
                                         class_weight="balanced")
    clf.fit(X.reshape(-1, X.shape[-1])[tr], y.ravel()[tr])
    old = match(d["rgb_old"], d["rgb"], inside)
    Xo = features(old)
    np.save(WORK / "proba_old.npy", clf.predict_proba(Xo.reshape(-1, Xo.shape[-1]))
            .reshape(y.shape + (3,)).astype("float16"))
    (WORK / "baseline_folds.json").write_text(json.dumps({"fold_accuracy": per_fold}))


if __name__ == "__main__":
    main()
