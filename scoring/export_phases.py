"""Export the per-phase data for the twin's phase timeline and mayors panel.

Phases 1-4 are the council's hybrid plan (the section 7 ethics winner of each phase,
cumulative). Phase 5 is the final adopted plan (plan.json), picked by the Hazard-proof rubric
in scoring/adopt.py. New homes for phases 1-4 use the same formula as scoring/export_plan.py.

    uv run --with shapely --with numpy python -m scoring.export_phases
    # writes twin/public/layers/phases.json
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from shapely.geometry import shape
from shapely.ops import unary_union

from engine import BUILT_M2_PER_RESIDENT
from scoring.export_plan import BOUNDARY, MAX_COVER, MIN_FLOORS, STOREY_M, _zones, storeys_today

ROOT = Path(__file__).resolve().parent.parent
LAYERS = ROOT / "twin/public/layers"
OUT = LAYERS / "phases.json"
MAYORS = ("engineer", "gardener", "neighbour", "planner")
YEARS = {1: "2026–2030", 2: "2031–2035", 3: "2036–2040", 4: "2041–2045", 5: "2046–2050"}


def _load(name: str) -> dict:
    return json.loads((LAYERS / name).read_text())


class Placer:
    """New homes per destination tile, by export_plan.build()'s formula for a given vacated set."""

    def __init__(self) -> None:
        self.tiles = json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]
        self.by_id = {t["id"]: t for t in self.tiles}
        self.sources = [t for t in self.tiles if t["kind"] == "source"]
        self.src_geoms = {t["id"]: shape(t["geometry"]) for t in self.sources}
        self.boundary = unary_union(
            [shape(f["geometry"]) for f in json.loads(BOUNDARY.read_text())["features"]]).buffer(0)
        self.flood = unary_union(_zones("flood_coast") + _zones("flood_river")).buffer(0)
        self.per_res_floor = BUILT_M2_PER_RESIDENT * storeys_today()
        self._overlaps: dict[str, set[str]] = {}

    def _sources_over(self, tid: str) -> set[str]:
        if tid not in self._overlaps:
            g = shape(self.by_id[tid]["geometry"]).buffer(0).intersection(self.boundary).difference(self.flood)
            self._overlaps[tid] = {s for s, sg in self.src_geoms.items() if sg.intersection(g).area > 0}
        return self._overlaps[tid]

    def placed(self, vacated: set[str], flows: list[dict]) -> list[dict]:
        people: dict[str, int] = {}
        for f in flows:
            people[f["to"]] = people.get(f["to"], 0) + f["people"]
        out = []
        for tid, residents in people.items():
            d = self.by_id[tid]
            src_vacated = self._sources_over(tid) <= vacated
            today_built = 0.0 if src_vacated else float(d["built_m2"])
            floor_space = residents * self.per_res_floor
            free = d["area_ha"] * 10_000 - today_built
            floors = max(MIN_FLOORS, math.ceil(floor_space / (MAX_COVER * free))) if free > 0 else MIN_FLOORS
            out.append({"tile": tid, "residents": residents, "floors": floors,
                        "footprint_m2": round(floor_space / floors), "height_m": floors * STOREY_M,
                        "storey_m": STOREY_M, "source": "computed:scoring/export_plan.py"})
        return out


def _flows(rows: list) -> list[dict]:
    return [{"from": a, "to": b, "people": n} for a, b, n in rows]


def build() -> dict:
    runs, plan, adoption = _load("runs.json")["final"], _load("plan.json"), _load("adoption.json")
    ethics = runs["ethics"]
    placer = Placer()
    phases = [{"k": 0, "label": "Today", "vacated": [], "placed": [], "flows": [],
               "after": adoption["today"], "after_built": adoption["today_built"], "people_moved": 0,
               "floor_left": None}]
    for k in range(1, 5):
        h = runs[str(k)]["hybrid"]
        sb, flows = h["scoreboard"], _flows(h["flows"])
        phases.append({
            "k": k, "label": f"Phase {k}", "years": YEARS[k], "pick": ethics[str(k)]["adopted"],
            "pick_source": "council §7 winner (runs/final ethics)", "vacated": h["vacated"],
            "placed": placer.placed(set(h["vacated"]), flows), "flows": flows,
            "after": sb["after"], "after_built": sb["after_built"], "people_moved": sb["people_moved"],
            "floor_left": sb["floor_left"], "receipts": sb["receipts"]})
    sb = runs["5"]["planner"]["scoreboard"]
    phases.append({
        "k": 5, "label": "Phase 5 · Utopia", "years": YEARS[5], "pick": adoption["adopted"],
        "pick_source": "final pick by the Hazard-proof rubric (scoring/adopt.py); the council's §7 pick for "
                       f"phase 5 was {ethics['5']['adopted']}",
        "vacated": plan["vacated"], "placed": plan["placed"], "flows": plan["flows"],
        "after": adoption["after"], "after_built": adoption["after_built"],
        "people_moved": adoption["people_moved"], "floor_left": sb["floor_left"], "receipts": sb["receipts"]})
    mayors = {}
    for k in range(1, 6):
        cands = ethics[str(k)]["candidates"]
        mayors[str(k)] = {m: {
            "new_vacated": runs[str(k)][m]["vacated"], "flows": runs[str(k)][m]["flows"],
            "people_moved": runs[str(k)][m]["scoreboard"]["people_moved"],
            "after": runs[str(k)][m]["scoreboard"]["after"], "floor_left": runs[str(k)][m]["scoreboard"]["floor_left"],
            "cut": cands[m]["cut"], "worst_off_name": cands[m]["worst_off_name"],
            "won": ethics[str(k)]["adopted"] == m} for m in MAYORS}
    return {"source": "computed:scoring/export_phases.py (runs/final council + adopted plan)",
            "years_source": "assumption: 5 phases x 5 years, 2026-2050 (PLAN.md design assumption)",
            "phases": phases, "mayors": mayors}


def main() -> None:
    out = build()
    OUT.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
