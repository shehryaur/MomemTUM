"""A6 step 3: metrics, finds in hazard zones, ten picked finds with chips.

Reads the out-of-fold class probabilities (bonus/work/proba_<model>.npy) and writes
- bonus/metrics.json: per-class precision, recall, F1, IoU and accuracy, out-of-fold
- bonus/finds.geojson: every find that stands in a hazard zone (CONTRIBUTING schema)
- bonus/finds_top10.geojson + bonus/chips/NN.png: ten picked finds, spread over classes and hazards

Find classes: building (built-up block the model sees), site (built now, not built in the 2019
scene: a building site since then), park (a large green patch). Hazard: the 500 m / 1 km tile's
landslide or wildfire zone_share (tiles.json, read_sites per tile) or the flood polygons
(flood.geojson). Exposure counts stay with the scorer; these are image finds only.

    uv run --with numpy --with scipy --with rasterio --with shapely --with pillow python bonus/finds.py [model]
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from rasterio.features import rasterize, shapes
from rasterio.warp import transform_geom
from scipy import ndimage
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "bonus/work"
CHIPS = ROOT / "bonus/chips"
CLASSES = ("other", "building", "green")
TILE_HAZARDS = ("landslide", "wildfire")
MIN_PX = {"building": 12, "site": 8, "park": 100}  # 10 m pixels: 1,200 m2, 800 m2, 1 ha
P_MIN = {"building": 0.6, "site": 0.6, "park": 0.7}
SITE_OLD_MAX = 0.2
PICK_MAX_M2 = {"building": 50_000, "site": 50_000, "park": 300_000}  # picks must fit one chip
PICKS = [("building", "landslide"), ("building", "wildfire"), ("building", "flood_coast"),
         ("building", "flood_river"), ("site", "landslide"), ("site", "wildfire"),
         ("site", None), ("park", "wildfire"), ("park", "landslide"), ("building", None)]


def labels(d) -> np.ndarray:
    y = np.zeros(d["building"].shape, "uint8")
    y[(d["green"] >= 0.6) & (d["building"] < 0.05)] = 2
    y[d["building"] >= 0.3] = 1
    return y


def metrics(y, pred, inside, folds_json, model) -> dict:
    yy, pp = y[inside], pred[inside]
    per = {}
    for c, name in enumerate(CLASSES):
        tp = int(((pp == c) & (yy == c)).sum())
        fp = int(((pp == c) & (yy != c)).sum())
        fn = int(((pp != c) & (yy == c)).sum())
        prec = tp / (tp + fp) if tp + fp else 0.0
        rec = tp / (tp + fn) if tp + fn else 0.0
        per[name] = {"precision": round(prec, 3), "recall": round(rec, 3),
                     "f1": round(2 * prec * rec / (prec + rec), 3) if prec + rec else 0.0,
                     "iou": round(tp / (tp + fp + fn), 3) if tp + fp + fn else 0.0,
                     "pixels_labelled": int((yy == c).sum())}
    return {"model": model, "evaluation": "out-of-fold, 4 folds of 2 km spatial blocks; every "
            "prediction is from a model that never saw that block's labels",
            "pixels": int(inside.sum()), "pixel_m": 10,
            "accuracy": round(float((yy == pp).mean()), 3),
            "fold_accuracy": [round(a, 3) for a in folds_json.get("fold_accuracy", [])],
            "classes": per,
            "labels": {"building": "Overture footprints cover >= 30 % of the pixel (7524f3d5d05c0fcc)",
                       "green": "tree + shrub + grass >= 60 % from 100 m land cover (098cd9df0c2cdf13), "
                                "no building; coarse"},
            "input": "Sentinel-2 L2A true colour only (S2C_19HBD_20260502, find_scenes 0e0b075afe2c3603)"}


def hazard_rasters(meta, shape_hw):
    crs, tr = meta["crs"], rasterio.Affine(*meta["transform"])
    tiles = json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]
    tiles = [t for t in tiles if t["kind"] == "source"]
    tile_id = rasterize(((transform_geom("EPSG:4326", crs, t["geometry"]), i + 1)
                         for i, t in enumerate(tiles)), out_shape=shape_hw, transform=tr, dtype="int32")
    flood = json.loads((ROOT / "data/derived/flood.geojson").read_text())["features"]
    fl = {h: rasterize([(transform_geom("EPSG:4326", crs, f["geometry"]), 1) for f in flood
                        if f["properties"]["hazard"] == h] or [(_empty(), 0)],
                       out_shape=shape_hw, transform=tr, dtype="uint8")
          for h in ("flood_river", "flood_coast")}
    return tiles, tile_id, fl


def _empty():
    return {"type": "Polygon", "coordinates": [[[0, 0], [0, 0], [0, 0], [0, 0]]]}


def blob_hazard(mask, tiles, tile_id, fl):
    """(hazard, share, tile) for a blob: flood if it touches a flood polygon, else the tile zone."""
    for h in ("flood_coast", "flood_river"):
        if fl[h][mask].any():
            ids = tile_id[mask]
            t = tiles[np.bincount(ids[ids > 0]).argmax() - 1] if (ids > 0).any() else None
            return h, 1.0, t
    ids = tile_id[mask]
    if not (ids > 0).any():
        return None, 0.0, None
    t = tiles[np.bincount(ids[ids > 0]).argmax() - 1]
    best = max(TILE_HAZARDS, key=lambda h: t["in_zone"][h]["zone_share"])
    share = t["in_zone"][best]["zone_share"]
    return (best, share, t) if share > 0 else (None, 0.0, t)


def main() -> None:
    model = sys.argv[1] if len(sys.argv) > 1 else "baseline"
    d = np.load(WORK / "scene.npz")
    meta = json.loads((WORK / "scene_meta.json").read_text())
    proba = np.load(WORK / f"proba_{model}.npy").astype("float32")
    old_path = WORK / f"proba_old_{model}.npy"
    old = np.load(old_path if old_path.exists() else WORK / "proba_old.npy").astype("float32")
    inside = d["inside"].astype(bool)
    y = labels(d)
    pred = proba.argmax(-1)
    folds_json = json.loads((WORK / f"{model}_folds.json").read_text()) \
        if (WORK / f"{model}_folds.json").exists() else {}
    m = metrics(y, pred, inside, folds_json, model)
    tiles, tile_id, fl = hazard_rasters(meta, y.shape)
    crs, tr = meta["crs"], rasterio.Affine(*meta["transform"])

    masks = {
        "building": inside & (proba[..., 1] >= P_MIN["building"]),
        "site": inside & (proba[..., 1] >= P_MIN["site"]) & (old[..., 1] <= SITE_OLD_MAX),
        "park": inside & (proba[..., 2] >= P_MIN["park"]),
    }
    finds = []
    for cls, mk in masks.items():
        lab, n = ndimage.label(mk)
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        for i in np.flatnonzero(sizes >= MIN_PX[cls]) + 1:
            blob = lab == i
            hz, share, tile = blob_hazard(blob, tiles, tile_id, fl)
            if hz is None:
                continue
            p = proba[..., 1 if cls != "park" else 2][blob]
            geom = max((shape(g) for g, v in shapes(blob.astype("uint8"), mask=blob, transform=tr)),
                       key=lambda g: g.area)
            rows, cols = np.nonzero(blob)
            finds.append({
                "class": cls, "confidence": round(float(p.mean()), 3), "hazard": hz,
                "zone_share": round(float(share), 3), "area_m2": int(blob.sum() * 100),
                "overture_overlap": round(float((d["building"][blob] > 0).mean()), 3),
                "tile": tile["id"] if tile else None,
                "receipts": sorted({meta["scene_call_id"], meta["buildings_call_id"],
                                    *( [meta["old_scene_call_id"]] if cls == "site" else []),
                                    *([tile["call_id"]] if tile else []),
                                    *(["2888399a123baed0"] if hz.startswith("flood") else [])}),
                "_rc": (int(rows.mean()), int(cols.mean())),
                "_geom": transform_geom(crs, "EPSG:4326", geom.__geo_interface__),
            })
        print(f"{cls}: {sum(f['class'] == cls for f in finds)} finds in hazard zones")

    finds.sort(key=lambda f: (-f["confidence"], -f["area_m2"]))
    picked, used = [], set()
    for cls, hz in PICKS:
        cand = [f for f in finds if f["class"] == cls and (hz is None or f["hazard"] == hz)
                and id(f) not in used and f["area_m2"] <= PICK_MAX_M2[cls] and (cls != "site" or f["overture_overlap"] >= 0.3)
                and (cls != "building" or f["overture_overlap"] >= 0.5)]
        cand = [f for f in cand if all(abs(f["_rc"][0] - g["_rc"][0]) + abs(f["_rc"][1] - g["_rc"][1]) > 80
                                       for g in picked)]
        if cand:
            best = max(cand, key=lambda f: f["confidence"] * min(f["area_m2"], 20000) ** 0.5)
            picked.append(best)
            used.add(id(best))

    CHIPS.mkdir(parents=True, exist_ok=True)
    for old_chip in CHIPS.glob("*.png"):
        old_chip.unlink()
    for k, f in enumerate(picked, 1):
        f["chip"] = f"bonus/chips/{k:02d}_{f['class']}_{f['hazard']}.png"
        _chip(d, f, tr, crs, ROOT / f["chip"])
    m["finds"] = {c: sum(f["class"] == c for f in finds) for c in masks}
    m["finds_by_hazard"] = {h: sum(f["hazard"] == h for f in finds)
                            for h in ("landslide", "wildfire", "flood_river", "flood_coast")}
    m["picked"] = len(picked)
    m["site_rule"] = (f"building probability >= {P_MIN['site']} in 2026 and <= {SITE_OLD_MAX} in the "
                      "2019 scene (S2B_19HBD_20191220, find_scenes d27175b1b24068e4), bands matched")
    (ROOT / "bonus/metrics.json").write_text(json.dumps(m, indent=1, sort_keys=True) + "\n")
    _write(ROOT / "bonus/finds.geojson", finds)
    _write(ROOT / "bonus/finds_top10.geojson", picked)
    _readme(m, picked)
    print(json.dumps({k: m[k] for k in ("accuracy", "finds", "finds_by_hazard", "picked")}))


def _readme(m: dict, picked: list[dict]) -> None:
    c = m["classes"]
    rows = "\n".join(
        f"| {k} | {f['class']} | {f['hazard']} | {f['confidence']:.2f} | {f['area_m2']:,} | "
        f"{f['overture_overlap']:.2f} | ![]({Path(f['chip']).relative_to('bonus')}) |"
        for k, f in enumerate(picked, 1))
    model = {"baseline": "gradient-boosted pixel classifier on RGB and local texture (CPU)",
             "unet": "small U-Net (4 levels, 32-256 channels) trained on Modal A10G GPUs"}[m["model"]]
    text = f"""# Bonus model: what already stands in the hazard zones, seen from space

Generated by `bonus/finds.py` from `bonus/metrics.json`; every number below is in that file.

**Input:** one Sentinel-2 true-colour image (10 m, 2026-05-02, find_scenes `0e0b075afe2c3603`), RGB only.
**Model:** {model}.
**Labels (training only):** Overture building footprints (`7524f3d5d05c0fcc`) and 100 m land cover (`098cd9df0c2cdf13`).
**Evaluation:** {m['evaluation']}. Accuracy {m['accuracy']:.3f} over {m['pixels']:,} pixels.

| class | precision | recall | F1 | IoU |
|---|---|---|---|---|
""" + "\n".join(f"| {k} | {v['precision']:.3f} | {v['recall']:.3f} | {v['f1']:.3f} | {v['iou']:.3f} |"
                 for k, v in c.items()) + f"""

## Finds in hazard zones

{sum(m['finds'].values()):,} finds: {m['finds']['building']:,} built-up blocks, {m['finds']['site']:,} building sites (built since the 2019 scene, find_scenes `d27175b1b24068e4`), {m['finds']['park']:,} parks or green patches.
By hazard: landslide {m['finds_by_hazard']['landslide']:,}, wildfire {m['finds_by_hazard']['wildfire']:,}, river flood {m['finds_by_hazard']['flood_river']:,}, coastal flood {m['finds_by_hazard']['flood_coast']:,}.
All in `bonus/finds.geojson`; the {m['picked']} picks below are in `bonus/finds_top10.geojson`.

| # | class | hazard | confidence | area m² | Overture overlap | chip |
|---|---|---|---|---|---|---|
{rows}

## Limits

- 10 m pixels: the model sees built-up blocks, not single houses. RGB only.
- Green labels come from 100 m land cover, so park edges are coarse.
- Building sites compare two dates in different seasons (December 2019, May 2026); bands are matched, but some sites may be seasonal change.
- Hazard per find comes from the 500 m / 1 km tile zone share or the flood polygons, not a per-pixel hazard map.
- Exposure counts stay with the scorer; these are image finds, not resident counts.
"""
    (ROOT / "bonus/README.md").write_text(text)


def _write(path: Path, finds: list[dict]) -> None:
    fc = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": _round(f["_geom"]),
         "properties": {k: v for k, v in f.items() if not k.startswith("_")}} for f in finds]}
    path.write_text(json.dumps(fc, sort_keys=True) + "\n")


def _round(g):
    def r(c):
        return [round(c[0], 6), round(c[1], 6)] if isinstance(c[0], float) else [r(x) for x in c]
    return {"type": g["type"], "coordinates": r(g["coordinates"])}


def _chip(d, f, tr, crs, out: Path, half=40, scale=6) -> None:
    r, c = f["_rc"]
    h, w = d["inside"].shape
    r0, c0 = max(0, r - half), max(0, c - half)
    r1, c1 = min(h, r + half), min(w, c + half)
    img = Image.fromarray(d["rgb"][:, r0:r1, c0:c1].transpose(1, 2, 0))
    img = img.resize((img.width * scale, img.height * scale), Image.NEAREST)
    geom = transform_geom("EPSG:4326", crs, f["_geom"])
    inv = ~tr
    draw = ImageDraw.Draw(img)
    for ring in geom["coordinates"][:1]:
        pts = [((inv * (x, y))[0] - c0, (inv * (x, y))[1] - r0) for x, y in ring]
        draw.line([(px * scale, py * scale) for px, py in pts], fill=(255, 230, 0), width=3)
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out)


if __name__ == "__main__":
    main()
