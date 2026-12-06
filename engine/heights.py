"""Sample GHSL building height (100 m cell mean) at each Overture footprint centroid."""

import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from shapely.geometry import shape

CALL_ID = "b16d0be7390a5ecb"
RECEIPT = {
    "call_id": CALL_ID,
    "layer": "building_height_100m",
    "dataset": "JRC/GHSL/P2023A/GHS_BUILT_H",
    "kind": "measured: 100 m cell mean, not per building",
}


def sample_heights(features, tif_path):
    out = {}
    with rasterio.open(tif_path) as src:
        band = src.read(1)
        nodata = src.nodata
        for f in features:
            c = shape(f["geometry"]).centroid
            row, col = src.index(c.x, c.y)
            if not (0 <= row < band.shape[0] and 0 <= col < band.shape[1]):
                continue
            v = float(band[row, col])
            if (nodata is not None and v == nodata) or np.isnan(v):
                continue
            out[f["properties"]["id"]] = round(v, 2)
    return out


def main(buildings, tif, dest):
    feats = json.loads(Path(buildings).read_text())["features"]
    heights = sample_heights(feats, tif)
    Path(dest).write_text(json.dumps({"receipt": RECEIPT, "heights_m": heights}))
    print(f"{len(heights)} of {len(feats)} footprints sampled")


if __name__ == "__main__":
    main(*sys.argv[1:4])
