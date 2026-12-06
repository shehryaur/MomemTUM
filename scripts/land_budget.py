"""Landslide-or-wildfire residents on the 100 m grid, and the two numbers derived from it.

Inputs (all receipted):
- export_grid 098cd9df0c2cdf13: data/raw/grids/grid_100m_ebe6f318.tif (sha256 starts with the
  reply's file ref), band names from data/raw/replies/098cd9df0c2cdf13.json.
- boundary: the polygon sent in save_shapes 2440026fe10d2f34 (reply ref b608a41a0eabef52),
  read from its line in data/ledger/calls_valparaiso_utopia.jsonl.
- check_city 533b3725f338e2f4: residents in each zone and today's population.

Steps: keep cells whose centre is inside the boundary; union = sum of population x
(1 - (1 - landslide:in_zone) x (1 - wildfire:in_zone)).
overlap = check_city landslide + check_city wildfire - union.
lower_bound = check_city landslide + check_city wildfire - check_city population.

    uv run --with rasterio --with numpy python scripts/land_budget.py   # writes data/derived/land_budget.json
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import geometry_mask

ROOT = Path(__file__).resolve().parent.parent
GRID_CALL, SHAPES_CALL, CITY_CALL = "098cd9df0c2cdf13", "2440026fe10d2f34", "533b3725f338e2f4"
GRID = ROOT / "data/raw/grids/grid_100m_ebe6f318.tif"
LEDGER = ROOT / "data/ledger/calls_valparaiso_utopia.jsonl"
OUT = ROOT / "data/derived/land_budget.json"


def _reply(call_id: str) -> dict:
    return json.loads((ROOT / f"data/raw/replies/{call_id}.json").read_text())


def _boundary() -> dict:
    for line in LEDGER.read_text().splitlines():
        entry = json.loads(line)
        if entry["call_id"] == SHAPES_CALL:
            return entry["args"]["features"][0]["geometry"]
    raise LookupError(f"{SHAPES_CALL} not in {LEDGER}")


def compute() -> dict:
    ref = _reply(GRID_CALL)["files"][0]["ref"]
    assert hashlib.sha256(GRID.read_bytes()).hexdigest().startswith(ref), "grid file is not the reply's"
    bands = [b["layer"] for b in _reply(GRID_CALL)["payload"]["bands"]]
    with rasterio.open(GRID) as src:
        a = {name: np.nan_to_num(src.read(i + 1)) for i, name in enumerate(bands)}
        inside = ~geometry_mask([_boundary()], src.shape, src.transform)
    pop = a["population"] * inside
    ls, wf = a["landslide:in_zone"], a["wildfire:in_zone"]
    union = round(float((pop * (1 - (1 - ls) * (1 - wf))).sum()))

    city = _reply(CITY_CALL)["payload"]
    zone = {h["layer"]: round(h["residents_in_zone"]) for h in city["hazards"]}
    today = round(city["population_2025"])
    return {
        "inputs": [GRID_CALL, SHAPES_CALL, CITY_CALL],
        "residents_landslide_or_wildfire": union,
        "residents_landslide_and_wildfire": zone["landslide"] + zone["wildfire"] - union,
        "residents_landslide_and_wildfire_lower_bound": zone["landslide"] + zone["wildfire"] - today,
    }


if __name__ == "__main__":
    OUT.write_text(json.dumps(compute(), indent=2) + "\n")
    print(OUT.read_text(), end="")
