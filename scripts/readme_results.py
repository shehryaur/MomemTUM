"""Fill the README results from the adopted plan files, so README numbers never drift from data.

    uv run --with shapely --with numpy python scripts/readme_results.py

Replaces the text between <!-- results:start --> and <!-- results:end --> in README.md.
Reads runs/final/adopted_scoreboard.json, adoption.json, adopted_plan.json, summary.json (council
history), plan_city.geojson (built by scoring/export_plan.py) and data/derived/tiles.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scoring import export_plan  # noqa: E402

EMPTY_PLAN = {"phase": 1, "mayor": "none", "vacated": [], "placed": [], "flows": []}
HAZ = [("landslide", "Landslide"), ("wildfire", "Wildfire"), ("flood_river", "River flood"),
       ("flood_coast", "Coastal flood")]


def fmt(n) -> str:
    return f"{int(round(n)):,}" if isinstance(n, (int, float)) else str(n)


def pct(a, t) -> str:
    return f"{(a - t) / t * 100:+.0f}%" if t else "-"


def load(name: str):
    return json.loads((ROOT / "runs/final" / name).read_text())


def build() -> str:
    b, plan, adoption, summary = load("adopted_scoreboard.json"), load("adopted_plan.json"), load("adoption.json"), load("summary.json")
    fc = export_plan.build()
    share = export_plan.area_share_counts(fc)
    share_today = export_plan.area_share_counts(export_plan.build(plan=EMPTY_PLAN))
    out = [f"Adopted plan: the **{adoption['adopted']}** world's step-18 plan from the step simulation "
           f"(`runs/final/adopted_plan.json`, from `runs/sim` step {adoption['step']}). "
           "Regenerate with `uv run --with shapely --with numpy python scripts/readme_results.py`.", ""]

    for title, key, share_key, today_key, unit in (
            ("People in the worst-case zone", "after", "people", "today", "people"),
            ("Building footprint in the worst-case zone", "after_built", "buildings_m2", "today_built", "m2")):
        out += [f"**{title}** ({unit})", "",
                "| Hazard | Today | Plan, repo count | Change | Today, area share | Plan, area share | Change |",
                "|---|---|---|---|---|---|---|"]
        for h, label in HAZ:
            t, a, s = b[today_key][h], b[key][h], share[h][share_key]
            st = share_today[h][share_key]
            out.append(f"| {label} | {fmt(t)} | {fmt(a)} | {pct(a, t)} | {fmt(st)} | {fmt(s)} | {pct(s, st)} |")
        out.append("")
    out += ["Earthquake (scored through liquefaction): "
            f"{fmt(b['today']['liquefaction'])} people in liquefaction zones today, {fmt(b['after']['liquefaction'])} in the plan "
            "(nothing to cut, kept at 0). Heat is city-wide, so moving people does not change it.", "",
            "*Repo count* adds the `read_sites` zone totals of each tile (`scoring/score.py`). *Area-share count* is "
            "the organisers' described method (our implementation): each saved shape's residents (or footprint) times the share of the shape inside the "
            "zone (floods from `flood.geojson`). For landslide and wildfire there are no zone polygons in the repo, so each tile's "
            "zone share is spread evenly over its shapes: that is **our assumption**, not the organisers' exact method. "
            "They differ because the shapes are cut from tiles and clipped to the boundary, so area shares are not "
            "exactly the zone populations: the area-share columns compare like with like (today's shapes against the plan's), "
            "not against the repo count.", ""]

    won, gate = adoption["cells_won"], adoption["gate"]
    out += ["**Adoption** (`scoring/adopt.py`, `runs/final/adoption.json`): " + adoption["rule"] + ".", "",
            f"| Candidate (step-18 world) | Passes gate | Cells won of {len(adoption['cells'][adoption['adopted']])} | Biomass lost (t) |", "|---|---|---|---|"]
    for m in sorted(won, key=lambda m: (-won[m], m)):
        out.append(f"| {m}{' (adopted)' if m == adoption['adopted'] else ''} | {'yes' if gate[m] else 'no'} | {won[m]} | {fmt(adoption['biomass_lost_t'][m])} |")

    out += ["", f"People still in two or more movable-hazard zones (floor): {fmt(b['floor_left']['value'])}"
            f"{' (floor met)' if b['floor_met']['value'] else ''}."]

    mz = export_plan.moved_not_in_zone(plan)
    moved, lo, hi = mz["vacated_residents"], mz["outside_all_zones_min"], mz["outside_all_zones_max"]
    out += ["", f"**People moved: {fmt(b['people_moved'])}**, all rehoused inside the city on safe land "
            f"({len(plan['placed'])} destination tiles, {len(plan['vacated'])} tiles vacated). "
            f"Why whole tiles: a tile is vacated entirely or not at all. In the vacated tiles, between {fmt(lo)} and {fmt(hi)} "
            f"of the {fmt(b['people_moved'])} people ({lo / moved:.1%} to {hi / moved:.1%}) lived outside all four zones; "
            "the range exists because tiles report zone totals, not per person, and zones can overlap.", ""]

    g, bio, p = b["green_ha"], b["biomass_t"], b
    cs = b["contracted_clean_mwh_per_year"]
    lost = sorted(adoption["biomass_lost_t"].values(), reverse=True)
    rank = lost.index(bio["lost"])
    ordinal = ["highest", "second-highest", "third-highest", "fourth-highest", "lowest"][rank]
    others = ", ".join(f"{m} {fmt(v)} t" for m, v in adoption["biomass_lost_t"].items() if m != adoption["adopted"])
    out += ["**Sustainable and power**", "",
            f"- Biomass: {fmt(bio['today'])} t today, {fmt(bio['after'])} t in the plan: **{fmt(bio['lost'])} t lost** "
            f"({bio['lost'] / bio['today']:.1%}), the {ordinal} loss of the {len(lost)} candidates ({others}). No growth is claimed.",
            f"- Green land: {fmt(g['today'])} ha today, {fmt(g['after'])} ha after: {fmt(g['lost_under_homes'])} ha lost under homes, "
            f"{fmt(g['gained_by_rewilding'])} ha gained by counting rewilded vacated hillsides as green (**assumption**).",
            f"- Clean power sized for the hottest year: demand {p['demand_mw']['value']} MW average, {p['peak_demand_mw']['value']} MW peak; "
            f"design capacity {p['clean_mw']['value']} MW ({p['clean_mw']['by_type']['rooftop_solar']} MW rooftop solar, "
            f"{p['clean_mw']['by_type']['wind']} MW wind, {p['storage']['mw']} MW / {p['storage']['mwh']} MWh storage).",
            f"- **Local clean share: {p['clean_share_local']['value']:.1%}** of demand. Reaching {p['clean_share_total']['value']:.0%} "
            f"depends on buying {fmt(cs['value'])} MWh/yr of Chile's curtailed solar and wind ({cs['share_of_curtailed']:.1%} of "
            f"{fmt(cs['citation']['value_mwh'] / 1000)} GWh curtailed in {cs['citation']['year']}, Ember) (**assumption**), on a wind capacity "
            "factor of 0.36 (IRENA 2023, **assumption**) and rooftop ratios from `data/derived/power_inputs.json` (**assumptions**).",
            f"- Shelters within 500 m of {p['shelter_coverage']['value']:.1%} of residents; tram stops within 600 m of {p['transit_coverage']['value']:.0%}. "
            f"The plan lists {len(plan['assets'])} assets, {sum(1 for a in plan['assets'] if a['type'] == 'tram_stop')} "
            "of them tram stops (added last, so not in the asset receipts).",
            f"- Whole-city export: {len(fc['features'])} shapes, {fmt(sum(f['properties']['residents'] for f in fc['features']))} residents "
            f"(`runs/final/plan_city.geojson`); {fc['meta']['left_out_pieces']} empty pieces (no people, no buildings) left out "
            f"({fc['meta']['left_out_residents']} people and {fmt(fc['meta']['left_out_built_m2'])} m2 of buildings in total; "
            "their few people are added to the new-home shapes by the rounding, never to a zone).", ""]

    phases = summary["phases"]
    out += ["**Council history** (the earlier shared-city council run, kept as history; it is not the adopted plan):", "",
            "| Phase | Council winner | Moved (cumulative) | Landslide | Wildfire |", "|---|---|---|---|---|"]
    for i, ph in enumerate(phases, 1):
        out.append(f"| {i} | {ph.get('adopted', '-')} | {fmt(ph.get('lenses', {}).get('moved', '-'))} | "
                   f"{fmt(ph['after'].get('landslide'))} | {fmt(ph['after'].get('wildfire'))} |")
    return "\n".join(out)


def main() -> None:
    readme = ROOT / "README.md"
    text = readme.read_text()
    start, end = "<!-- results:start -->", "<!-- results:end -->"
    a, b = text.index(start) + len(start), text.index(end)
    readme.write_text(text[:a] + "\n" + build() + "\n" + text[b:])
    print("README results updated")


if __name__ == "__main__":
    main()
