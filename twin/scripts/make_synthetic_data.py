#!/usr/bin/env python3
"""Generate SYNTHETIC demo data for the twin.

Every feature and number is fake: it exists so the twin can be built and
demoed before the data side pushes the real PangeAI-receipted files. Real
data replaces twin/data/** wholesale; nothing here should be quoted.

Outputs (matching docs/TWIN-SCHEMA.md):
  twin/data/blocks.geojson
  twin/data/today.json
  twin/data/zones/{landslide,wildfire,flood_river,flood_coast}.png
  twin/data/zones/zones.json
"""
import json
import math
import random
import struct
import zlib
from pathlib import Path

random.seed(7)

HERE = Path(__file__).resolve().parent.parent
DATA = HERE / "data"
ZONES = DATA / "zones"

RECEIPT = "SYNTHETIC-DEMO"

# PNG tile bounds [west, south, east, north] covering the city area.
BOUNDS = [-71.70, -33.18, -71.50, -33.00]
W = H = 256


def rect(lon, lat, dx, dy):
    return [[
        [lon - dx, lat - dy],
        [lon + dx, lat - dy],
        [lon + dx, lat + dy],
        [lon - dx, lat + dy],
        [lon - dx, lat - dy],
    ]]


def feature(fid, kind, name, lon, lat, dx, dy, residents, built, height, hazards,
            numbers=None):
    h = {k: False for k in (
        "landslide", "wildfire", "flood_river", "flood_coast",
        "liquefaction", "quake_pga", "hot_days")}
    h["quake_pga"] = True  # shaking covers the whole commune
    h.update(hazards)
    return {
        "type": "Feature",
        "id": fid,
        "geometry": {"type": "Polygon", "coordinates": rect(lon, lat, dx, dy)},
        "properties": {
            "kind": kind,
            "name": name,
            "residents": residents,
            "built_m2": built,
            "height_m": height,
            "hazards": h,
            "numbers": numbers or {},
            "receipts": [RECEIPT],
            "synthetic": True,
        },
    }


def main():
    ZONES.mkdir(parents=True, exist_ok=True)
    feats = []
    n = 0

    def add(*args, **kw):
        nonlocal n
        n += 1
        feats.append(feature(f"synth-{n:03d}", *args, **kw))

    # --- homes: Placilla / Curauma / Plan, all outside hazard zones --------
    home_sites = [
        ("Placilla", -71.568, -33.112, 26),
        ("Curauma", -71.548, -33.132, 22),
        ("Plan", -71.630, -33.038, 16),
    ]
    total_homes = sum(site[3] for site in home_sites)
    residents_pool = [round(219848 / total_homes)] * total_homes
    idx = 0
    for site, cx, cy, count in home_sites:
        for i in range(count):
            lon = cx + random.uniform(-0.012, 0.012)
            lat = cy + random.uniform(-0.010, 0.010)
            res = residents_pool[idx]
            idx += 1
            add("homes", f"{site} terraces {i + 1}", lon, lat,
                random.uniform(0.0016, 0.0032), random.uniform(0.0014, 0.0028),
                res, round(res * random.uniform(3.6, 4.6)),
                random.choice([15, 18, 21, 24, 27, 30]), {},
                {"solar_pvout_mean": 4.59}
                if i % 3 == 0 else {})

    # --- parks: rewilded hills, some inside hazard zones -------------------
    for i in range(14):
        lon = -71.606 + random.uniform(-0.020, 0.020)
        lat = -33.056 + random.uniform(-0.014, 0.014)
        add("park", f"Hill park {i + 1}", lon, lat,
            random.uniform(0.004, 0.008), random.uniform(0.004, 0.008),
            0, 0, 1,
            {"landslide": i % 2 == 0, "wildfire": True})

    # --- firebreak belt ----------------------------------------------------
    for i in range(8):
        lon = -71.590 + random.uniform(-0.010, 0.010)
        lat = -33.070 + random.uniform(-0.012, 0.012)
        add("firebreak", f"Fire-break orchard {i + 1}", lon, lat,
            0.0035, 0.0035, 0, 0, 2, {"wildfire": True})

    # --- shelters ----------------------------------------------------------
    for i in range(8):
        site = home_sites[i % 3]
        lon = site[1] + random.uniform(-0.006, 0.006)
        lat = site[2] + random.uniform(-0.006, 0.006)
        add("shelter", f"Quake shelter {i + 1}", lon, lat,
            0.0012, 0.0012, 0, 900, 12,
            {"flood_river": i == 0} if i == 0 else {})

    # --- solar / wind ------------------------------------------------------
    for i in range(8):
        site = home_sites[i % 3]
        lon = site[1] + random.uniform(-0.004, 0.004)
        lat = site[2] + random.uniform(-0.004, 0.004)
        add("solar", f"Rooftop solar {i + 1}", lon, lat,
            0.0009, 0.0009, 0, 850, 4,
            {}, {"solar_pvout_mean": 4.59})
    for i in range(4):
        lon = -71.598 + random.uniform(-0.008, 0.008)
        lat = -33.076 + random.uniform(-0.008, 0.008)
        add("wind", f"Ridge turbine {i + 1}", lon, lat,
            0.0006, 0.0006, 0, 0, 60,
            {"landslide": i == 0},
            {"wind_speed_100m_mean": 5.86})

    # --- tram along the Placilla -> Plan corridor --------------------------
    waypoints = [(-71.568, -33.112), (-71.590, -33.090), (-71.612, -33.062),
                 (-71.628, -33.045)]
    for i, (lon, lat) in enumerate(waypoints):
        add("transit", f"Tram stop {i + 1}", lon, lat, 0.0012, 0.0008,
            0, 0, 2, {"flood_river": i == 1})

    blocks = {"type": "FeatureCollection",
              "properties": {"synthetic": True, "note": "SYNTHETIC demo blocks; replace with receipted data"},
              "features": feats}
    (DATA / "blocks.geojson").write_text(json.dumps(blocks, indent=2))

    # --- today.json --------------------------------------------------------
    today = {
        "synthetic": True,
        "note": "SYNTHETIC baseline. Numbers are illustrative only and carry no PangeAI receipt.",
        "city": {"name": "Valparaíso (mainland)", "residents_2025": 264210,
                 "boundary_ref": RECEIPT, "call_id": RECEIPT},
        "hazards": {
            "landslide": {"today": {"residents_in_zone": 140661, "built_m2_in_zone": 0, "call_id": RECEIPT},
                          "plan": {"residents_in_zone": 0, "built_m2_in_zone": 0, "call_id": RECEIPT}},
            "wildfire": {"today": {"residents_in_zone": 193447, "built_m2_in_zone": 0, "call_id": RECEIPT},
                         "plan": {"residents_in_zone": 0, "built_m2_in_zone": 0, "call_id": RECEIPT}},
            "quake_pga": {"today": {"residents_in_zone": 264210, "built_m2_in_zone": 0, "call_id": RECEIPT},
                          "plan": {"residents_in_zone": 264210, "built_m2_in_zone": 0, "call_id": RECEIPT},
                          "note": "structural: seismic code + base isolation, not relocation"},
            "liquefaction": {"today": {"residents_in_zone": 0, "built_m2_in_zone": 0, "call_id": RECEIPT},
                             "plan": {"residents_in_zone": 0, "built_m2_in_zone": 0, "call_id": RECEIPT}},
            "flood_coast": {"today": {"residents_in_zone": 316, "built_m2_in_zone": 0, "call_id": RECEIPT},
                            "plan": {"residents_in_zone": 0, "built_m2_in_zone": 0, "call_id": RECEIPT}},
            "flood_river": {"today": {"residents_in_zone": 102, "built_m2_in_zone": 0, "call_id": RECEIPT},
                            "plan": {"residents_in_zone": 0, "built_m2_in_zone": 0, "call_id": RECEIPT}},
            "hot_days": {"today": {"residents_in_zone": 0, "built_m2_in_zone": 0, "call_id": RECEIPT},
                         "plan": {"residents_in_zone": 0, "built_m2_in_zone": 0, "call_id": RECEIPT}},
        },
    }
    (DATA / "today.json").write_text(json.dumps(today, indent=2))

    # --- hazard overlay PNGs (transparent, in-zone alpha) -------------------
    def write_png(path, pixels):
        raw = b"".join(b"\x00" + bytes(pixels[y * W * 4:(y + 1) * W * 4]) for y in range(H))

        def chunk(tag, data):
            return (struct.pack(">I", len(data)) + tag + data
                    + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

        png = (b"\x89PNG\r\n\x1a\n"
               + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0))
               + chunk(b"IDAT", zlib.compress(raw, 9))
               + chunk(b"IEND", b""))
        path.write_bytes(png)

    def render(blobs, color):
        pix = bytearray(W * H * 4)
        for y in range(H):
            lat = BOUNDS[3] - (y + 0.5) / H * (BOUNDS[3] - BOUNDS[1])
            for x in range(W):
                lon = BOUNDS[0] + (x + 0.5) / W * (BOUNDS[2] - BOUNDS[0])
                a = 0.0
                for cx, cy, sx, sy, amp in blobs:
                    d = ((lon - cx) / sx) ** 2 + ((lat - cy) / sy) ** 2
                    a += amp * math.exp(-d)
                a = max(0.0, min(1.0, a))
                i = (y * W + x) * 4
                pix[i:i + 4] = bytes((*color, int(a * 170)))
        return pix

    hazards = {
        "landslide": ([( -71.604, -33.055, 0.030, 0.020, 0.9),
                       (-71.622, -33.043, 0.018, 0.014, 0.6)], (161, 98, 7)),
        "wildfire": ([( -71.606, -33.062, 0.034, 0.026, 0.9),
                      (-71.586, -33.048, 0.022, 0.020, 0.6)], (239, 68, 68)),
        "flood_river": ([( -71.622, -33.042, 0.010, 0.004, 0.9),
                         (-71.612, -33.050, 0.012, 0.004, 0.8),
                         (-71.600, -33.036, 0.008, 0.003, 0.7)], (59, 130, 246)),
        "flood_coast": ([( -71.660, -33.034, 0.010, 0.030, 0.9)], (6, 182, 212)),
    }
    zones = {}
    for name, (blobs, color) in hazards.items():
        write_png(ZONES / f"{name}.png", render(blobs, color))
        zones[name] = {"bounds": BOUNDS, "note": "SYNTHETIC overlay"}
    (ZONES / "zones.json").write_text(json.dumps(zones, indent=2))

    print(f"synthetic twin data written: {len(feats)} blocks, "
          f"{sum(f['properties']['residents'] for f in feats)} residents placed")


if __name__ == "__main__":
    main()
