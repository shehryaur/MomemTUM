import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin

from engine.heights import sample_heights


def _feat(fid, x, y):
    d = 0.0001
    ring = [[x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d], [x - d, y - d]]
    return {"properties": {"id": fid}, "geometry": {"type": "Polygon", "coordinates": [ring]}}


def test_sample_heights(tmp_path):
    tif = tmp_path / "h.tif"
    data = np.array([[5.0, 12.0], [-1.0, 30.0]], dtype="float32")
    with rasterio.open(tif, "w", driver="GTiff", width=2, height=2, count=1, dtype="float32",
                       crs="EPSG:4326", transform=from_origin(0, 2, 1, 1), nodata=-1.0) as d:
        d.write(data, 1)
    feats = [_feat("a", 0.5, 1.5), _feat("b", 1.5, 0.5), _feat("c", 0.5, 0.5), _feat("x", 9, 9)]
    assert sample_heights(feats, tif) == {"a": 5.0, "b": 30.0}


def test_committed_heights_have_receipt():
    p = Path("data/derived/heights.json")
    h = json.loads(p.read_text())
    assert h["receipt"]["call_id"] == "b16d0be7390a5ecb"
    assert Path(f"data/raw/replies/{h['receipt']['call_id']}.json").exists()
    assert len(h["heights_m"]) > 100000
