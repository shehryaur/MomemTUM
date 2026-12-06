"""Build the twin's compact layers from committed, receipted data (T1). No synthetic data.

    python3 twin/scripts/build_layers.py

Inputs (all receipted, see data/derived/*manifest*.json and data/ledger/):
  data/derived/tiles.json        624 tiles (sources and destinations), in_zone per hazard (read_sites)
  data/derived/buildings.geojson 117,235 Overture footprints (export_features 7524f3d5d05c0fcc)
  data/derived/heights.json      GHSL 100 m cell-mean height per footprint (b16d0be7390a5ecb)
  data/derived/flood.geojson     363 water surfaces, surface_m on EGM2008
  data/boundary/valparaiso_mainland_osm.geojson

Outputs (twin/public/layers/):
  buildings.json  {"origin": [lon, lat], "scale": 1e5, "min_height_m": 3, "h": [...], "rings": [[dx, dy, ...]]}
                  coordinates as integer offsets from origin (1e-5 deg ≈ 1 m); outer ring only.
  tiles.json      tile polygons + residents + in_zone (people and hazard shares; source tiles only for people)
  people.json     one dot per DOT_RESIDENTS residents of each source tile, placed on a seeded jitter
                  inside the tile (visual only; counts come from the tile receipt)
  flood.json      flood polygons with surface_m and hazard
  projects.json   one entry per measure, asset and land-use item of the adopted plan, each number with its source
  adoption.json   adopted plan's board: today vs after, people moved, biomass, green, power summary
  sim.json        step simulation (mayors/sim.py): four sandbox worlds and the hybrid, step by step
  meta.json       receipts and captions for every layer
"""
from __future__ import annotations

import json
import math
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "twin" / "public" / "layers"
DOT_RESIDENTS = 50
MIN_HEIGHT_M = 3.0
SCALE = 1e5
RING_M = 40.0
TRAM_WALK_M = 600.0  # scoring/adopt.py place_transit(walk_m=600)
CHECK_CITY = "533b3725f338e2f4"
RING_SLOTS = 6
GOLDEN_DEG = 137.508
M_PER_DEG = 111320.0

ASSET_LABELS = {"shelter": "Shelter", "wind": "Wind turbine", "rooftop_solar": "Rooftop solar",
                "tram_stop": "Tram stop", "storage": "Battery storage"}
ASSET_WHAT = {"shelter": "shelter on safe ground, placed so people after the move live within walking reach",
              "wind": "wind turbine on a safe destination tile",
              "rooftop_solar": "solar panels on the roofs of homes that stay or are built",
              "tram_stop": "tram stop where people live after the move",
              "storage": "battery that covers the evening peak the wind cannot"}
LAND_LABELS = {"native_forest": "Native forest"}
LAND_WHAT = {"native_forest": "vacated tile given back to native forest (design assumption: every vacated tile is rewilded)"}
HAZARD_ZONES = ("flood_coast", "flood_river", "landslide", "wildfire")
HAZARD_TITLES = {"flood_coast": "coastal flood", "flood_river": "river flood", "landslide": "landslide", "wildfire": "wildfire"}


def load(p: str):
    return json.loads((ROOT / p).read_text(encoding="utf-8"))


def outer_ring(geom: dict) -> list:
    if geom["type"] == "Polygon":
        return geom["coordinates"][0]
    if geom["type"] == "MultiPolygon":
        return max((poly[0] for poly in geom["coordinates"]), key=len)
    return []


def point_in_ring(x: float, y: float, ring: list) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def build_buildings(meta: dict) -> None:
    b = load("data/derived/buildings.geojson")
    hdoc = load("data/derived/heights.json")
    heights = hdoc["heights_m"]
    feats = b["features"]
    lons = [c[0] for f in feats for c in outer_ring(f["geometry"])]
    lats = [c[1] for f in feats for c in outer_ring(f["geometry"])]
    origin = [round(min(lons), 5), round(min(lats), 5)]
    hs, rings = [], []
    for i, f in enumerate(feats):
        ring = outer_ring(f["geometry"])
        if len(ring) < 4:
            continue
        fid = f["properties"].get("id")
        h = heights.get(fid) if isinstance(heights, dict) else heights[i]
        hs.append(round(max(MIN_HEIGHT_M, float(h or 0)), 1))
        flat = []
        for lon, lat in ring[:-1]:
            flat += [round((lon - origin[0]) * SCALE), round((lat - origin[1]) * SCALE)]
        rings.append(flat)
    (OUT / "buildings.json").write_text(json.dumps(
        {"origin": origin, "scale": SCALE, "min_height_m": MIN_HEIGHT_M, "h": hs, "rings": rings},
        separators=(",", ":")), encoding="utf-8")
    meta["buildings"] = {
        "count": len(rings),
        "receipts": ["7524f3d5d05c0fcc", hdoc["receipt"]["call_id"]],
        "caption": f"Overture footprints; height = GHSL 100 m cell mean at the footprint (measured, not per building); "
                   f"{MIN_HEIGHT_M:g} m minimum shown for cells reading 0",
    }


def build_tiles_and_people(meta: dict) -> None:
    t = load("data/derived/tiles.json")
    rng = random.Random(0)
    tiles_out, people = [], []
    total = 0
    for tile in t["tiles"]:
        ring = outer_ring(tile["geometry"])
        if not ring:
            continue
        entry = {
            "id": tile["id"], "kind": tile["kind"], "ring": [[round(x, 6), round(y, 6)] for x, y in ring],
            "residents": round(tile.get("residents", 0)),
            "in_zone": {h: {"residents": round(z.get("residents", 0) or 0), "share": round(z.get("zone_share", 0) or 0, 3)}
                        for h, z in tile.get("in_zone", {}).items()},
            "neighbourhood": (tile.get("neighbourhood") or {}).get("name") if isinstance(tile.get("neighbourhood"), dict)
            else tile.get("neighbourhood"),
            "call_id": tile.get("call_id"),
        }
        tiles_out.append(entry)
        if tile["kind"] != "source":
            continue  # destination residents are already inside source tiles: never draw them twice
        n = round(tile.get("residents", 0) / DOT_RESIDENTS)
        total += round(tile.get("residents", 0))
        xs, ys = [c[0] for c in ring], [c[1] for c in ring]
        placed, tries = 0, 0
        while placed < n and tries < n * 50:
            tries += 1
            x, y = rng.uniform(min(xs), max(xs)), rng.uniform(min(ys), max(ys))
            if point_in_ring(x, y, ring):
                people.append([round(x, 5), round(y, 5), tile["id"]])
                placed += 1
    (OUT / "tiles.json").write_text(json.dumps({"tiles": tiles_out}, separators=(",", ":")), encoding="utf-8")
    (OUT / "people.json").write_text(json.dumps({"dot_residents": DOT_RESIDENTS, "dots": people},
                                                separators=(",", ":")), encoding="utf-8")
    meta["tiles"] = {"count": len(tiles_out), "receipt": "per-tile read_sites call_id", "boundary_ref": t.get("boundary_ref")}
    meta["people"] = {"dots": len(people), "residents": total, "dot_residents": DOT_RESIDENTS,
                      "caption": f"1 dot ≈ {DOT_RESIDENTS} residents of its tile (PangeAI 2025 population, tile receipt); "
                                 "dot position inside the tile is visual only"}


def build_flood(meta: dict) -> None:
    f = load("data/derived/flood.geojson")
    out = [{"ring": [[round(x, 6), round(y, 6)] for x, y in outer_ring(x["geometry"])],
            "hazard": x["properties"].get("hazard"), "surface_m": x["properties"].get("surface_m")}
           for x in f["features"]]
    (OUT / "flood.json").write_text(json.dumps({"datum": f.get("datum"), "polygons": out}, separators=(",", ":")),
                                    encoding="utf-8")
    meta["flood"] = {"count": len(out), "receipts": f.get("receipts"),
                     "caption": "Worst-case water surface: river 1-in-500 depth; coast 1-in-1000 storm tide on 2100 sea level "
                                "(upper bound, no defences)"}


def build_runs(meta: dict) -> None:
    """Pack every recorded run (runs/<run>/p<k>_<mayor>_{plan,scoreboard,strategy}.json) into one file.
    Smoke tests are excluded: only mayor runs are shown."""
    runs: dict = {}
    for d in sorted((ROOT / "runs").glob("*")):
        if not d.is_dir() or d.name == "smoke":
            continue
        for sb_path in sorted(d.glob("p*_*_scoreboard.json")):
            stem = sb_path.name[: -len("_scoreboard.json")]
            phase_s, mayor = stem.split("_", 1)
            phase = int(phase_s[1:])
            sb = json.loads(sb_path.read_text())
            plan_p, strat_p = d / f"{stem}_plan.json", d / f"{stem}_strategy.json"
            plan = json.loads(plan_p.read_text()) if plan_p.exists() else {}
            strat = json.loads(strat_p.read_text()) if strat_p.exists() else {}
            runs.setdefault(d.name, {}).setdefault(str(phase), {})[mayor] = {
                "scoreboard": sb,
                "vacated": plan.get("vacated", []),
                "flows": [[f["from"], f["to"], f["people"]] for f in plan.get("flows", [])],
                "assets": [[a["type"], a["tile"]] for a in plan.get("assets", [])],
                "land_use": [[x["tile"], x["to"]] for x in plan.get("land_use", [])],
                "ideas": strat.get("ideas", []),
                "reasons": strat.get("reasons", {}),
                "weights": strat.get("weights", {}),
                "caps": {k: strat.get(k) for k in ("relocation_cap", "distance_cap_km", "density_cap", "land_cap_ha")},
            }
        for eth in sorted(d.glob("p*_hybrid_ethics.json")):
            k = eth.name.split("_")[0][1:]
            runs.setdefault(d.name, {}).setdefault("ethics", {})[k] = json.loads(eth.read_text())
        fr = d / "frontier.json"
        if fr.exists():
            runs.setdefault(d.name, {})["frontier"] = json.loads(fr.read_text())
        for extra in ("bulletin_p*.md",):
            for b in sorted(d.glob(extra)):
                runs.setdefault(d.name, {}).setdefault("bulletins", {})[b.stem.split("_p")[-1]] = b.read_text()
    (OUT / "runs.json").write_text(json.dumps(runs, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    meta["runs"] = {k: sorted(x for x in v if x not in ("bulletins", "ethics", "frontier")) for k, v in runs.items()}



def build_finds(meta: dict) -> None:
    """Bonus model (+10): what the model sees in hazard zones, from bonus/finds*.geojson (copied as-is)."""
    import shutil
    src, top = ROOT / "bonus" / "finds.geojson", ROOT / "bonus" / "finds_top10.geojson"
    if not src.exists():
        return
    feats = []
    for f in json.loads(src.read_text())["features"]:
        pr = f["properties"]
        feats.append({"ring": [[round(x, 6), round(y, 6)] for x, y in outer_ring(f["geometry"])],
                      "class": pr.get("class"), "confidence": pr.get("confidence"), "hazard": pr.get("hazard"),
                      "zone_share": pr.get("zone_share"), "area_m2": pr.get("area_m2")})
    picks = []
    if top.exists():
        for i, f in enumerate(json.loads(top.read_text())["features"]):
            pr = f["properties"]
            chip = pr.get("chip")
            if chip and (ROOT / chip).exists():
                (OUT / "chips").mkdir(exist_ok=True)
                shutil.copy(ROOT / chip, OUT / "chips" / Path(chip).name)
            picks.append({"ring": [[round(x, 6), round(y, 6)] for x, y in outer_ring(f["geometry"])],
                          "n": i + 1, "class": pr.get("class"), "confidence": pr.get("confidence"),
                          "hazard": pr.get("hazard"), "zone_share": pr.get("zone_share"),
                          "chip": f"chips/{Path(chip).name}" if chip else None, "receipts": pr.get("receipts", [])})
    (OUT / "finds.json").write_text(json.dumps({"finds": feats, "picks": picks}, separators=(",", ":")), encoding="utf-8")
    m = ROOT / "bonus" / "metrics.json"
    meta["finds"] = {"count": len(feats), "picks": len(picks),
                     "metrics": json.loads(m.read_text()) if m.exists() else None,
                     "caption": "Bonus model: Sentinel-2 RGB only (2026 scene) → buildings and parks in worst-case zones"}


def tile_field(tile: dict, key: str, name: str, unit: str) -> list:
    f = tile.get(key)
    if not isinstance(f, dict) or f.get("value") is None or not f.get("call_id"):
        return []
    return [{"name": name, "value": f["value"], "unit": unit, "source": f["call_id"]}]


def tile_zone_numbers(tile: dict, hazards: list) -> list:
    out = []
    for h in hazards:
        z = tile.get("in_zone", {}).get(h)
        if z and tile.get("call_id"):
            out.append({"name": f"Residents of this tile in the {HAZARD_TITLES[h]} zone today",
                        "value": round(z.get("residents", 0) or 0), "unit": "people", "source": tile["call_id"]})
    return out


def tile_residents(tile: dict, name: str) -> list:
    if tile.get("residents") is None or not tile.get("call_id"):
        return []
    return [{"name": name, "value": round(tile["residents"]), "unit": "people", "source": tile["call_id"]}]


def item_number(item: dict, key: str, name: str, unit: str, computed_by: str) -> list:
    """Plan item field: always computed by the named engine step (the item's call_id only receipts the site)."""
    if item.get(key) is None:
        return []
    return [{"name": name, "value": item[key], "unit": unit, "source": f"computed:{computed_by}"}]


def site_check(item: dict) -> list:
    return [{"name": "Site safety check", "value": None, "unit": "", "source": item["call_id"]}] if item.get("call_id") else []


def spread(lon: float, lat: float, k: int) -> tuple:
    """Deterministic spot on a ring around the tile centroid (k-th project on the tile)."""
    r = RING_M * (1 + k // RING_SLOTS)
    a = math.radians(k * GOLDEN_DEG)
    return (round(lon + r * math.cos(a) / (M_PER_DEG * math.cos(math.radians(lat))), 6),
            round(lat + r * math.sin(a) / M_PER_DEG, 6))


def asset_numbers(a: dict, tile: dict, walk_m: dict) -> list:
    t = a["type"]
    if t == "wind":
        return (item_number(a, "mw", "Power", "MW", "engine/solver.py")
                + tile_field(tile, "wind_power_100m", "Wind power at 100 m", "W/m2")
                + tile_field(tile, "slope_mean_deg", "Mean slope", "deg") + site_check(a))
    if t == "rooftop_solar":
        pv = tile.get("solar_pvout") or {}
        own_pv = [{"name": "Solar output", "value": a["pvout"], "unit": "kWh/kWp/day", "source": pv["call_id"]}] \
            if pv.get("value") == a.get("pvout") and pv.get("call_id") else []
        return (item_number(a, "mw", "Power", "MW", "engine/solver.py")
                + item_number(a, "mwh_per_year", "Energy per year", "MWh", "engine/solver.py") + own_pv)
    if t == "shelter":
        return item_number(a, "within_reach", f"Residents newly covered within {walk_m['shelter']:g} m", "people",
                           "engine/solver.py") + tile_field(tile, "slope_mean_deg", "Mean slope", "deg") + site_check(a)
    if t == "tram_stop":
        return item_number(a, "capacity", f"Residents newly covered within {walk_m['tram_stop']:g} m", "people",
                           "engine/solver.py")
    if t == "storage":
        return (item_number(a, "mw", "Power", "MW", "engine/power.py")
                + item_number(a, "mwh", "Energy", "MWh", "engine/power.py") + site_check(a))
    return []


# Coastal worst case (storm tide + 2100 sea level) from the check_city reply; a defence is argued, not re-run.
COAST_LEVEL_M = json.loads((ROOT / "data/raw/replies" / f"{CHECK_CITY}.json").read_text())["payload"]["coastal"]["level_m"]
MEASURE_NOTE = {
    "cool_city": " (assumption: placed on every populated kept tile; heat is city-wide, so no per-tile heat number places it)",
    "living_shoreline": " (argued defence, not in the re-run)",
}


def measure_numbers(m: dict, tile: dict, hazards: list, walk_m: dict) -> list:
    out = item_number(m, "within_reach", f"Residents newly covered within {walk_m['shelter']:g} m", "people",
                      "engine/solver.py")
    out += tile_residents(tile, "Residents of this tile today")
    out += tile_zone_numbers(tile, [h for h in hazards if h in HAZARD_ZONES])
    if m["type"] in ("slope_stabilisation", "landslide_monitoring", "quebrada_drainage"):
        out += tile_field(tile, "slope_mean_deg", "Mean slope", "deg")
    if m["type"] in ("native_fire_belt", "cool_city"):
        out += tile_field(tile, "green_ha", "Green area today", "ha")
    if m["type"] == "living_shoreline":
        out += [{"name": "Worst-case water level to hold out", "value": COAST_LEVEL_M, "unit": "m",
                 "source": CHECK_CITY}]
    return out


def land_numbers(tile: dict) -> list:
    return (tile_residents(tile, "Residents who live here today")
            + tile_field(tile, "biomass_t", "Biomass carbon today", "t C") + tile_field(tile, "green_ha", "Green area today", "ha"))


def build_projects(meta: dict) -> None:
    plan = load("runs/final/adopted_plan.json")
    infra = load("mayors/infra.json")["measures"]
    tiles = {t["id"]: t for t in load("data/derived/tiles.json")["tiles"]}
    walk_m = {"shelter": load("runs/final/p5_planner_strategy.json")["assets"]["shelter_max_walk_m"],
              "tram_stop": TRAM_WALK_M}
    seen: dict = {}
    projects = []

    def add(kind: str, typ: str, idx: int, label: str, hazards: list, tile_id: str, what: str, rule, numbers: list) -> None:
        c = val_centroid(tiles[tile_id])
        k = seen.get(tile_id, 0)
        seen[tile_id] = k + 1
        lon, lat = spread(c[0], c[1], k)
        projects.append({"id": f"{kind}-{typ}-{idx}", "kind": kind, "type": typ, "label": label, "hazards": hazards,
                         "tile": tile_id, "lon": lon, "lat": lat, "what": what, "rule": rule, "numbers": numbers})

    for i, m in enumerate(plan["measures"]):
        spec = infra[m["type"]]
        add("measure", m["type"], i, m["type"].replace("_", " ").capitalize(), spec["hazards"], m["tile"],
            spec["what"] + MEASURE_NOTE.get(m["type"], ""),
            ", ".join(spec.get("rules", [])) or m.get("rule"), measure_numbers(m, tiles[m["tile"]], spec["hazards"], walk_m))
    for i, a in enumerate(plan["assets"]):
        add("asset", a["type"], i, ASSET_LABELS[a["type"]], [], a["tile"], ASSET_WHAT[a["type"]], None,
            asset_numbers(a, tiles[a["tile"]], walk_m))
    for i, u in enumerate(plan["land_use"]):
        add("land_use", u["to"], i, LAND_LABELS[u["to"]], [], u["tile"], LAND_WHAT[u["to"]], None, land_numbers(tiles[u["tile"]]))
    adoption = load("runs/final/adoption.json")
    (OUT / "projects.json").write_text(json.dumps(
        {"plan": "runs/final/adopted_plan.json", "adopted_from": adoption.get("adopted") or plan["mayor"],
         "projects": projects},
        separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    meta["projects"] = {"count": len(projects), "plan": "runs/final/adopted_plan.json"}


def val_centroid(tile: dict) -> list:
    c = tile["centroid"]
    return c["value"] if isinstance(c, dict) else c


POWER_KEYS = ("clean_mw", "clean_mwh_per_year", "clean_share_local", "clean_share_of_demand", "clean_share_total",
              "demand_mw", "demand_mwh_per_year", "peak_demand_mw", "peak_covered", "peak_covered_by", "peak_covered_assumption", "storage",
              "cooling_mwh_per_year", "contracted_clean_mwh_per_year", "shelter_coverage", "transit_coverage")


def build_adoption(meta: dict) -> None:
    adoption = load("runs/final/adoption.json")
    sb = load("runs/final/adopted_scoreboard.json")
    check = {h["layer"]: h for h in load(f"data/raw/replies/{CHECK_CITY}.json")["payload"]["hazards"]}
    liq = check["liquefaction"]
    out = dict(adoption)
    out.update({k: sb[k] for k in ("today", "today_built", "after", "after_built", "people_moved", "biomass_t", "green_ha")})
    out["today"] = {**out["today"], "liquefaction": round(liq["residents_in_zone"])}
    out["today_built"] = {**out["today_built"], "liquefaction": round(liq["built_m2_in_zone"])}
    tiles = {t["id"]: t for t in load("data/derived/tiles.json")["tiles"]}
    plan = load("runs/final/adopted_plan.json")
    if any((tiles[p["tile"]].get("liquefaction") or {}).get("zone_share", 0) > 0 for p in plan["placed"]):
        raise ValueError("a placed tile sits in the liquefaction zone")
    # no home is placed in the zone (checked above) and moving people out can only lower the count,
    # so buildings in the zone after cannot exceed today's
    out["after_built"] = {**out["after_built"], "liquefaction": out["today_built"]["liquefaction"]}
    out["sources"] = {"today": CHECK_CITY, "today_built": CHECK_CITY, "after": "computed:scoring/adopt.py",
                      "after_built": "computed:scoring/adopt.py", "people_moved": "computed:scoring/adopt.py",
                      "power": "computed:mayors/power.py",
                      "liquefaction_after": f"computed:twin/scripts/build_layers.py = today's {CHECK_CITY} count, an upper bound "
                                          "because scoring/score.py refuses homes in the zone"}
    out["power"] = {k: sb[k] for k in POWER_KEYS if k in sb}
    (OUT / "adoption.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    meta["adoption"] = {"adopted": adoption["adopted"], "people_moved": sb["people_moved"]}


STOREY_M = 3.0  # assumption: storey height for drawing new homes


def build_sim(meta: dict) -> None:
    """Step-simulation layer (mayors/sim.py): four sandbox worlds plus the hybrid, step by step.
    Absent until runs/sim/run.json exists; the contract is in docs/SIM-STEPS.md."""
    p = ROOT / "runs/sim/run.json"
    if not p.exists():
        meta["sim"] = {"present": False}
        return
    doc = json.loads(p.read_text(encoding="utf-8"))
    out = {k: doc[k] for k in ("meta", "today", "worlds", "winner_by_step", "tiles_ref") if k in doc}
    out["source"] = "runs/sim/run.json (mayors/sim.py; recorded claude -p replies, replayable)"
    text = json.dumps(out, separators=(",", ":"), ensure_ascii=False)
    (OUT / "sim.json").write_text(text, encoding="utf-8")
    meta["sim"] = {"present": True, "worlds": sorted(out["worlds"]),
                   "steps": len(out["worlds"]["hybrid"]), "bytes": len(text.encode())}


def build_plan(meta: dict) -> None:
    """The adopted plan for the Utopia view: vacated tiles, new homes (floors from the export), moves."""
    plan = load("runs/final/adopted_plan.json")
    homes = {f["properties"]["source_tile"]: f["properties"] for f in load("runs/final/plan_city.geojson")["features"]
             if f["properties"].get("new_homes")}
    placed = []
    for p in plan["placed"]:
        h = homes.get(p["tile"], {})
        floors = h.get("floors")
        placed.append({"tile": p["tile"], "residents": p["residents"], "floors": floors,
                       "footprint_m2": h.get("new_footprint_m2"), "height_m": floors * STOREY_M if floors else None,
                       "storey_m": STOREY_M, "source": "computed:scoring/export_plan.py"})
    out = {"plan": "runs/final/adopted_plan.json", "vacated": plan["vacated"], "placed": placed,
           "flows": [{"from": f["from"], "to": f["to"], "people": f["people"]} for f in plan["flows"]]}
    (OUT / "plan.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    meta["plan"] = {"vacated": len(out["vacated"]), "placed": len(placed), "flows": len(out["flows"])}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    meta: dict = {}
    build_buildings(meta)
    build_tiles_and_people(meta)
    build_flood(meta)
    build_runs(meta)
    build_finds(meta)
    build_projects(meta)
    build_adoption(meta)
    build_sim(meta)
    build_plan(meta)
    b = load("data/boundary/valparaiso_mainland_osm.geojson")
    (OUT / "boundary.json").write_text(json.dumps(b, separators=(",", ":")), encoding="utf-8")
    meta["boundary"] = {"source": "OSM relation 110808, islands dropped"}
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False), encoding="utf-8")
    for p in sorted(OUT.iterdir()):
        print(f"{p.name:16} {p.stat().st_size / 1e6:6.2f} MB")
    print(json.dumps({k: {kk: vv for kk, vv in v.items() if kk in ('count', 'dots', 'residents')} for k, v in meta.items()}))


if __name__ == "__main__":
    main()
