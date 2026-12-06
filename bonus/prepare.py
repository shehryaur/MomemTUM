"""A6 step 1: the image and its labels on one 10 m grid.

Image: Sentinel-2 L2A true-colour (TCI) of 2026-05-02, read as a window over the Valparaíso
boundary from the public COG named in find_scenes 0e0b075afe2c3603. It stays on its native
EPSG:32719 10 m grid; labels are put onto that grid, the image is never resampled.

Labels (targets only; the model sees RGB alone):
- building: fraction of each 10 m pixel covered by Overture footprints (export_features 7524f3d5d05c0fcc)
- green: tree + shrub + grass fraction from the land_cover bands of export_grid 098cd9df0c2cdf13
  (100 m, upsampled: coarse, labelled as such)
- inside: pixel lies in the mainland boundary (save_shapes b608a41a0eabef52)

    uv run --with rasterio --with shapely --with numpy python bonus/prepare.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.warp import Resampling, reproject, transform_bounds, transform_geom
from rasterio.windows import from_bounds

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "bonus/work"
SCENE = json.loads((ROOT / "data/raw/scenes/S2C_19HBD_20260502_0_L2A.json").read_text())
# ~2019 scene of the same tile 19HBD (find_scenes d27175b1b24068e4): same grid, for building sites
OLD_CALL = "d27175b1b24068e4"
OLD_HREF = ("https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/19/H/BD/2019/12/"
            "S2B_19HBD_20191220_1_L2A/TCI.tif")
GRID = ROOT / "data/raw/grid_solar_wind_landcover_terrain_green_biomass_cdd_pop.tif"
BOUNDARY = ROOT / "data/boundary/valparaiso_mainland.geojson"
BUILDINGS = ROOT / "data/derived/buildings.geojson"
GREEN_BANDS = ("land_cover:tree cover", "land_cover:shrubland", "land_cover:grassland")
SUPER = 4  # building fraction: rasterize at 2.5 m, then average 4x4


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    boundary = json.loads(BOUNDARY.read_text())
    geoms = [f["geometry"] for f in boundary["features"]] if "features" in boundary else [boundary]
    with rasterio.open(SCENE["href"]) as src:
        crs = src.crs
        utm = [transform_geom("EPSG:4326", crs, g) for g in geoms]
        xs = [c[0] for g in utm for ring in _rings(g) for c in ring]
        ys = [c[1] for g in utm for ring in _rings(g) for c in ring]
        win = from_bounds(min(xs), min(ys), max(xs), max(ys), src.transform).round_offsets().round_lengths()
        rgb = src.read(window=win)  # (3, H, W) uint8
        transform = src.window_transform(win)
    with rasterio.open(OLD_HREF) as old:
        assert old.crs == crs and old.transform == src.transform, "2019 scene is not on the same grid"
        rgb_old = old.read(window=win)
    _, h, w = rgb.shape

    inside = rasterize([(g, 1) for g in utm], out_shape=(h, w), transform=transform, dtype="uint8")

    feats = json.loads(BUILDINGS.read_text())["features"]
    fine = rasterize(((transform_geom("EPSG:4326", crs, f["geometry"]), 1) for f in feats),
                     out_shape=(h * SUPER, w * SUPER),
                     transform=transform * rasterio.Affine.scale(1 / SUPER), dtype="uint8")
    building = fine.reshape(h, SUPER, w, SUPER).mean(axis=(1, 3)).astype("float32")

    with rasterio.open(GRID) as g:
        idx = [g.descriptions.index(b) + 1 for b in GREEN_BANDS]
        coarse = g.read(idx).astype("float32").sum(axis=0)
        green = np.zeros((h, w), "float32")
        reproject(coarse, green, src_transform=g.transform, src_crs=g.crs,
                  dst_transform=transform, dst_crs=crs, resampling=Resampling.bilinear)
    if green.max() > 1.5:  # bands given in percent
        green /= 100.0

    green = np.nan_to_num(green, nan=0.0)
    np.savez_compressed(OUT / "scene.npz", rgb=rgb, rgb_old=rgb_old, building=building, green=np.clip(green, 0, 1),
                        inside=inside)
    meta = {"crs": crs.to_string(), "transform": list(transform)[:6], "shape": [h, w],
            "scene": SCENE["scene_id"], "scene_call_id": SCENE["source_call_id"],
            "old_scene": "S2B_19HBD_20191220_1_L2A", "old_scene_call_id": OLD_CALL,
            "buildings_call_id": "7524f3d5d05c0fcc", "grid_call_id": "098cd9df0c2cdf13",
            "boundary_ref": "b608a41a0eabef52",
            "bbox_lonlat": transform_bounds(crs, "EPSG:4326", min(xs), min(ys), max(xs), max(ys))}
    (OUT / "scene_meta.json").write_text(json.dumps(meta, indent=1))
    print(f"{h}x{w} px; inside {inside.sum():,}; building>0.3 {(building > 0.3).sum():,}; "
          f"green>0.6 {(green > 0.6).sum():,}")


def _rings(g: dict):
    if g["type"] == "Polygon":
        yield from g["coordinates"]
    else:
        for poly in g["coordinates"]:
            yield from poly


if __name__ == "__main__":
    main()
