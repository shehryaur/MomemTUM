"""A6 step 3: metrics, finds in hazard zones, ten picked finds with chips.

Reads the out-of-fold class probabilities (bonus/work/proba_<model>.npy) and writes
- bonus/metrics.json: per-class precision, recall, F1, IoU and accuracy (out-of-fold), the find
  rules, and find precision vs Overture before and after the rules were tightened
- bonus/finds.geojson: every find clearly in a hazard zone (CONTRIBUTING schema)
- bonus/finds_top10.geojson + bonus/chips/NN.png: ten picks, hazard and zone_share from read_sites
- bonus/README.md

Find classes: building (built-up block the model sees) and park (a large green patch). The
2019-vs-2026 "site" class was dropped (seasonal change, not checkable). A find needs the model's
own confidence and size (imagery only) and must sit clearly in a zone: the whole tile in the
landslide / wildfire zone (tiles.json), or half the blob inside a flood polygon (flood.geojson).
Overture footprints only measure precision; they never keep or drop a find.

Picks: the run writes bonus/work/pick_candidates.json (two per slot); those polygons are read with
read_sites, the reply call_ids go in PICK_CALL_IDS, and the next run takes hazard and zone_share
for each pick from the server.

    uv run --with numpy --with scipy --with rasterio --with shapely --with pillow python bonus/finds.py [model]
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from rasterio.features import rasterize, shapes
from rasterio.warp import transform_geom
from scipy import ndimage
from shapely.geometry import Polygon, shape

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "bonus/work"
CHIPS = ROOT / "bonus/chips"
REPLIES = ROOT / "data/raw/replies"
CLASSES = ("other", "building", "green")
TILE_HAZARDS = ("landslide", "wildfire")
HAZARDS = ("landslide", "wildfire", "flood_river", "flood_coast")
# Find rules. Chosen on the out-of-fold predictions so that a random building find is almost always
# a real built-up block (precision vs Overture >= 0.95); the rules themselves use imagery + hazard only.
# 0.7 was tuned on the baseline; for the U-Net run 0.6 was chosen by hand on the same out-of-fold set
# (assumption: no sweep output is committed). Its measured precision is in metrics.json.
P_MIN = {"building": 0.6 if "unet" in sys.argv[1:] else 0.7, "park": 0.7}  # pixel probability for the class
MIN_PX = {"building": 20, "park": 100}        # 10 m pixels: 2,000 m2 and 1 ha
PARK_CONF_MIN = 0.8                           # mean park probability over the blob
ZONE_SHARE_MIN = 1.0                          # landslide / wildfire: whole 500 m / 1 km tile in zone
FLOOD_SHARE_MIN = 0.5                         # flood: at least half the blob inside the flood polygon
LEGACY = {"P_MIN": 0.6, "MIN_PX": 12}         # the first run's building rule, for the before/after
OVERLAP_OK = 0.3                              # a building find "matches Overture" (measurement only)
PICK_MAX_M2 = {"building": 50_000, "park": 300_000}  # picks must fit one chip
PICKS = [("building", "landslide"), ("building", "wildfire"), ("building", "flood_coast"),
         ("building", "flood_river"), ("park", "wildfire"), ("park", "landslide"),
         ("building", None), ("building", None), ("building", None), ("building", None)]
PICK_SHARE_MIN = 0.5                          # server zone_share a pick needs to count as in zone
# read_sites replies (data/raw/replies/<id>.json) that checked the pick candidates.
PICK_CALL_IDS: list[str] = ["643f7ea017a34e5f", "47c13c1efa0aeee1", "72465127c258f404"]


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


def blob_hazard(mask, tiles, tile_id, fl, legacy=False):
    """(hazard, share, tile) for a blob, or hazard None when it is not clearly in a zone.

    Flood: share = part of the blob inside the flood polygon (>= FLOOD_SHARE_MIN).
    Landslide / wildfire: share = the tile's zone_share (>= ZONE_SHARE_MIN).
    legacy=True is the first run's rule (any flood pixel, any tile share > 0), kept for the before."""
    ids = tile_id[mask]
    t = tiles[np.bincount(ids[ids > 0]).argmax() - 1] if (ids > 0).any() else None
    for h in ("flood_coast", "flood_river"):
        share = float(fl[h][mask].mean())
        if (share > 0) if legacy else (share >= FLOOD_SHARE_MIN):
            return h, (1.0 if legacy else share), t
    if t is None:
        return None, 0.0, None
    best = max(TILE_HAZARDS, key=lambda h: t["in_zone"][h]["zone_share"])
    share = t["in_zone"][best]["zone_share"]
    ok = share > 0 if legacy else share >= ZONE_SHARE_MIN
    return (best, share, t) if ok else (None, 0.0, t)


def blobs(mask, min_px):
    lab, n = ndimage.label(mask)
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
    for i in np.flatnonzero(sizes >= min_px) + 1:
        yield lab == i


def precision_vs_overture(overlaps: list[float]) -> float:
    return round(sum(o >= OVERLAP_OK for o in overlaps) / len(overlaps), 3) if overlaps else 0.0


def site_id(f) -> str:
    """Stable id for a find, from its geometry: matches read_sites replies back to finds."""
    return "f" + hashlib.sha1(json.dumps(_round(f["_geom"]), sort_keys=True).encode()).hexdigest()[:12]


def main() -> None:
    model = sys.argv[1] if len(sys.argv) > 1 else "baseline"
    d = np.load(WORK / "scene.npz")
    meta = json.loads((WORK / "scene_meta.json").read_text())
    proba = np.load(WORK / f"proba_{model}.npy").astype("float32")
    inside = d["inside"].astype(bool)
    y = labels(d)
    pred = proba.argmax(-1)
    folds_json = json.loads((WORK / f"{model}_folds.json").read_text()) \
        if (WORK / f"{model}_folds.json").exists() else {}
    m = metrics(y, pred, inside, folds_json, model)
    tiles, tile_id, fl = hazard_rasters(meta, y.shape)
    crs, tr = meta["crs"], rasterio.Affine(*meta["transform"])
    overture = d["building"] > 0

    # Before: the first run's building rule, same data, same measure.
    legacy = [float(overture[b].mean()) for b in blobs(inside & (proba[..., 1] >= LEGACY["P_MIN"]), LEGACY["MIN_PX"])
              if blob_hazard(b, tiles, tile_id, fl, legacy=True)[0]]

    masks = {"building": inside & (proba[..., 1] >= P_MIN["building"]),
             "park": inside & (proba[..., 2] >= P_MIN["park"])}
    finds = []
    for cls, mk in masks.items():
        for blob in blobs(mk, MIN_PX[cls]):
            p = float(proba[..., 1 if cls == "building" else 2][blob].mean())
            if cls == "park" and p < PARK_CONF_MIN:
                continue
            hz, share, tile = blob_hazard(blob, tiles, tile_id, fl)
            if hz is None:
                continue
            geom = max((shape(g) for g, v in shapes(blob.astype("uint8"), mask=blob, transform=tr)),
                       key=lambda g: g.area)
            # the block outline, pixel stairs smoothed by one pixel (10 m); small holes add nothing
            geom = Polygon(geom.exterior).simplify(10, preserve_topology=True)
            rows, cols = np.nonzero(blob)
            f = {"class": cls, "confidence": round(p, 3), "hazard": hz,
                 "zone_share": round(float(share), 3), "area_m2": int(blob.sum() * 100),
                 "overture_overlap": round(float(overture[blob].mean()), 3),
                 "tile": tile["id"] if tile else None,
                 "receipts": sorted({meta["scene_call_id"], meta["buildings_call_id"],
                                     *([tile["call_id"]] if tile else []),
                                     *(["2888399a123baed0"] if hz.startswith("flood") else [])}),
                 "_rc": (int(rows.mean()), int(cols.mean())),
                 "_geom": transform_geom(crs, "EPSG:4326", geom.__geo_interface__)}
            f["id"] = site_id(f)
            finds.append(f)
        print(f"{cls}: {sum(f['class'] == cls for f in finds)} finds in hazard zones")

    finds.sort(key=lambda f: (-f["confidence"], -f["area_m2"]))
    cands = candidates(finds)
    (WORK / "pick_candidates.json").write_text(json.dumps(
        [{"id": f["id"], "geometry": _round(f["_geom"])} for f in cands]) + "\n")
    picked = pick(cands)
    dropped = [f["id"] for f in finds if f.get("_server_out")]
    finds = [f for f in finds if not f.get("_server_out")]

    CHIPS.mkdir(parents=True, exist_ok=True)
    for old_chip in CHIPS.glob("*.png"):
        old_chip.unlink()
    for k, f in enumerate(picked, 1):
        f["chip"] = f"bonus/chips/{k:02d}_{f['class']}_{f['hazard']}.png"
        _chip(d, f, tr, crs, ROOT / f["chip"])
    after = [f["overture_overlap"] for f in finds if f["class"] == "building"]
    m["finds"] = {c: sum(f["class"] == c for f in finds) for c in masks}
    m["finds_by_hazard"] = {h: sum(f["hazard"] == h for f in finds) for h in HAZARDS}
    m["find_rules"] = {"building_p_min": P_MIN["building"], "building_min_px": MIN_PX["building"],
                       "park_p_min": P_MIN["park"], "park_min_px": MIN_PX["park"],
                       "park_confidence_min": PARK_CONF_MIN, "tile_zone_share_min": ZONE_SHARE_MIN,
                       "flood_share_min": FLOOD_SHARE_MIN, "overture_overlap_ok": OVERLAP_OK,
                       "pick_server_zone_share_min": PICK_SHARE_MIN,
                       "legacy_building_p_min": LEGACY["P_MIN"], "legacy_building_min_px": LEGACY["MIN_PX"]}
    m["find_precision_vs_overture"] = {
        "before": precision_vs_overture(legacy), "after": precision_vs_overture(after),
        "after_on_shipped_outlines": precision_vs_overture(
            [float(overture[rasterize([(transform_geom("EPSG:4326", crs, f["_geom"]), 1)], out_shape=y.shape,
                                      transform=tr, dtype="uint8").astype(bool)].mean())
             for f in finds if f["class"] == "building"]),
        "building_finds_before": len(legacy), "building_finds_after": len(after),
        "measure": f"share of building finds whose pixels are >= {OVERLAP_OK:g} covered by Overture "
                   "footprints; Overture is used only to measure, never to keep or drop a find"}
    m["site_class"] = ("dropped: it rested on a December 2019 vs May 2026 change, which mixes "
                       "season with construction and cannot be checked from one image")
    m["picked"] = len(picked)
    m["pick_call_ids"] = PICK_CALL_IDS
    m["server_dropped"] = dropped
    m["pick_relabelled"] = sum(f.get("relabelled_from") is not None for f in picked)
    (ROOT / "bonus/metrics.json").write_text(json.dumps(m, indent=1, sort_keys=True) + "\n")
    _write(ROOT / "bonus/finds.geojson", finds)
    _write(ROOT / "bonus/finds_top10.geojson", picked)
    _readme(m, picked)
    print(json.dumps({k: m[k] for k in ("finds", "finds_by_hazard", "find_precision_vs_overture", "picked")}))


def candidates(finds: list[dict], per_slot: int = 2) -> list[dict]:
    """Up to per_slot spread-out candidates per pick slot, ranked by confidence and size only."""
    out: list[dict] = []
    for cls, hz in PICKS:
        cand = [f for f in finds if f["class"] == cls and (hz is None or f["hazard"] == hz)
                and f not in out and f["area_m2"] <= PICK_MAX_M2[cls]]
        cand.sort(key=lambda f: -f["confidence"] * min(f["area_m2"], 20000) ** 0.5)
        k = 0
        for f in cand:
            if k == per_slot:
                break
            if all(abs(f["_rc"][0] - g["_rc"][0]) + abs(f["_rc"][1] - g["_rc"][1]) > 80 for g in out):
                f["_slot"] = (cls, hz)
                out.append(f)
                k += 1
    return out


def server_reads() -> dict[str, dict]:
    """id -> exposure from the read_sites replies in PICK_CALL_IDS."""
    out = {}
    for cid in PICK_CALL_IDS:
        r = json.loads((REPLIES / f"{cid}.json").read_text())
        assert r["call_id"] == cid and r["ok"], cid
        for s in r["payload"]["sites"]:
            out[s["id"]] = {"call_id": cid, "exposure": s["exposure"]}
    return out


def pick(cands: list[dict]) -> list[dict]:
    """One pick per slot: the first candidate the server puts in a hazard zone (zone_share >=
    PICK_SHARE_MIN). Hazard and zone_share come from the server; a candidate whose own hazard the
    server does not confirm is relabelled to the server's strongest hazard."""
    reads = server_reads()
    if not reads:
        print("no read_sites replies yet: picks are unchecked; send bonus/work/pick_candidates.json")
    if reads:
        missing = [f["id"] for f in cands if f["id"] not in reads]
        assert not missing, f"candidates not in the replies: {missing}"
    def confirm(f) -> bool:
        if not reads:
            return True
        ex = reads[f["id"]]["exposure"]
        share = {h: float(ex[h]["zone_share"] or 0) for h in HAZARDS}
        hz = f["hazard"] if share[f["hazard"]] >= PICK_SHARE_MIN else max(HAZARDS, key=share.get)
        if share[hz] < PICK_SHARE_MIN:
            f["_server_out"] = True  # the server puts it in no zone: dropped from the finds too
            return False
        if hz != f["hazard"]:
            f["relabelled_from"] = f["hazard"]
        f["hazard"], f["zone_share"] = hz, round(share[hz], 3)
        f["receipts"] = sorted({*f["receipts"], reads[f["id"]]["call_id"]})
        return True

    picked = []
    for slot in PICKS:  # one per slot; an empty slot (e.g. no river-flood find) is filled below
        f = next((c for c in cands if c["_slot"] == slot and c not in picked and confirm(c)), None)
        if f is not None:
            picked.append(f)
    for c in cands:
        if len(picked) >= len(PICKS):
            break
        if c not in picked and confirm(c):
            picked.append(c)
    return picked


def _readme(m: dict, picked: list[dict]) -> None:
    c, r, fp = m["classes"], m["find_rules"], m["find_precision_vs_overture"]
    rows = "\n".join(
        f"| {k} | {f['class']} | {f['hazard']}{' (was ' + f['relabelled_from'] + ')' if f.get('relabelled_from') else ''} | "
        f"{f['zone_share']:.2f} | {f['confidence']:.2f} | {f['area_m2']:,} | {f['overture_overlap']:.2f} | "
        f"{', '.join('`' + x + '`' for x in f['receipts'] if x in m['pick_call_ids']) or 'unchecked'} | "
        f"![]({Path(f['chip']).relative_to('bonus')}) |"
        for k, f in enumerate(picked, 1))
    model = {"baseline": "gradient-boosted pixel classifier on RGB and local texture (CPU)",
             "unet": "small U-Net (4 levels, 32-256 channels), 4 spatial-fold nets trained in parallel on Modal GPUs (A10G/L4/T4 fallback, per `unet_modal.py`) (Shehryar's account)"}[m["model"]]
    fh = m["finds_by_hazard"]
    text = f"""# Bonus model: what already stands in the hazard zones, seen from space

Generated by `bonus/finds.py` from `bonus/metrics.json`; every number below is in that file.

## How it was built

- **Input:** one Sentinel-2 true-colour image (10 m, 2026-05-02, find_scenes `0e0b075afe2c3603`), RGB only.
- **Model:** {model}.
- **Labels (training only):** a pixel is building when Overture footprints (`7524f3d5d05c0fcc`) cover >= 30 % of it; green when 100 m land cover (`098cd9df0c2cdf13`) is >= 60 % tree, shrub or grass with no building.
- **Evaluation:** {m['evaluation']}. Accuracy {m['accuracy']:.3f} over {m['pixels']:,} pixels.

| class | precision | recall | F1 | IoU |
|---|---|---|---|---|
""" + "\n".join(f"| {k} | {v['precision']:.3f} | {v['recall']:.3f} | {v['f1']:.3f} | {v['iou']:.3f} |"
                 for k, v in c.items()) + f"""

## From pixels to finds

A find is a connected blob of pixels. The rules use only the model's output and the hazard zones:

- **Building:** pixel probability >= {r['building_p_min']}, at least {r['building_min_px']} pixels ({r['building_min_px'] * 100:,} m²).
- **Park:** pixel probability >= {r['park_p_min']}, at least {r['park_min_px']} pixels, mean probability >= {r['park_confidence_min']}.
- **In the zone:** the whole 500 m / 1 km tile is in the landslide or wildfire zone (tile zone_share >= {r['tile_zone_share_min']}, from per-tile read_sites), or at least {r['flood_share_min']:.0%} of the blob is inside a flood polygon.

Thresholds were chosen on the out-of-fold predictions by measuring **find precision vs Overture**: {fp['measure']}.
The thresholds were picked on the same out-of-fold set that the precision is measured on, so the number is a little optimistic. The 0.3 overlap counts any Overture coverage, so it is a lenient test.

| | rule | building finds | precision vs Overture |
|---|---|---|---|
| before | p >= {r['legacy_building_p_min']}, >= {r['legacy_building_min_px']} px, any zone share | {fp['building_finds_before']:,} | {fp['before']:.3f} |
| after | rules above | {fp['building_finds_after']:,} | {fp['after']:.3f} |

Measured on the smoothed outlines shipped in `finds.geojson` instead of the blob pixels, the after precision is {fp['after_on_shipped_outlines']:.3f}.

Parks have no footprint data to check against, so their precision is not measured by Overture. Only parks with mean confidence >= {r['park_confidence_min']} are kept; green pixels score {c['green']['precision']:.3f} precision out-of-fold.

The building-site class (built since 2019) was **{m['site_class']}**.

## Finds

{sum(m['finds'].values()):,} finds: {m['finds']['building']:,} built-up blocks and {m['finds']['park']:,} parks or green patches.
By hazard: landslide {fh['landslide']:,}, wildfire {fh['wildfire']:,}, river flood {fh['flood_river']:,}, coastal flood {fh['flood_coast']:,}.
All in `bonus/finds.geojson`.

## Ten picks

The {m['picked']} picks in `bonus/finds_top10.geojson` are ranked by confidence and size, spread over classes and hazards. Each pick's hazard and zone_share come from a fresh PangeAI `read_sites` call on its own polygon (a pick needs server zone_share >= {r['pick_server_zone_share_min']}) (call_id in the table and in its receipts); {m['pick_relabelled']} pick(s) were relabelled to the hazard the server reported. {len(m['server_dropped'])} checked candidate(s) the server put in no zone were dropped from the finds ({', '.join('`' + x + '`' for x in m['server_dropped']) or 'none'}).

| # | class | hazard | zone_share (server) | confidence | area m² | Overture overlap | read_sites | chip |
|---|---|---|---|---|---|---|---|---|
{{rows}}

## Limits

- 10 m pixels: the model sees built-up blocks, not single houses. RGB only, one date.
- Pixel-level building precision is low ({c['building']['precision']:.3f}); the find rules trade count for precision.
- Green labels come from 100 m land cover, so park edges are coarse.
- A find's outline is its blob's outer edge smoothed by one pixel (10 m); area_m2 counts the blob's pixels.
- Hazard per find comes from the tile zone share or the flood polygons, not a per-pixel hazard map; only the pick candidates are checked per polygon by read_sites, and the flood polygons and read_sites can disagree (see the dropped finds above).
- Exposure counts stay with the scorer; these are image finds, not resident counts.
"""
    (ROOT / "bonus/README.md").write_text(text.replace("{rows}", rows))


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
