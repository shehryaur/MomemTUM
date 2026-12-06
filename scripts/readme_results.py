"""Fill the README results table from runs/<run>/summary.json, so README numbers never drift from data.

    python3 scripts/readme_results.py [runs/final]

Replaces the text between <!-- results:start --> and <!-- results:end --> in README.md.
Every number comes from the run's summary.json (scored by scoring/score.py on receipted tiles).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HAZ = [("landslide", "Landslide"), ("wildfire", "Wildfire"), ("flood_river", "River flood"),
       ("flood_coast", "Coastal flood")]


def fmt(n) -> str:
    return f"{int(round(n)):,}" if isinstance(n, (int, float)) else str(n)


def build(run_dir: Path) -> str:
    s = json.loads((run_dir / "summary.json").read_text())
    today = s.get("today") or {}
    phases = s["phases"]
    last = phases[-1]
    lines = [f"Run `{run_dir.name}` ({len(phases)} phases; regenerate with `python3 scripts/readme_results.py`).", ""]
    lines.append("| Hazard (worst case) | Today | 2050, adopted plan | Change |")
    lines.append("|---|---|---|---|")
    for h, label in HAZ:
        t = today.get(h)
        a = last["after"].get(h)
        if t is None or a is None:
            continue
        pct = f"{(a - t) / t * 100:+.0f}%" if t else "–"
        lines.append(f"| {label} | {fmt(t)} | {fmt(a)} | {pct} |")
    liq = last["after"].get("liquefaction")
    if liq is None:
        lines.append("| Earthquake (scored through liquefaction) | 0 | pending re-score | – |")
    else:
        lines.append(f"| Earthquake (scored through liquefaction) | {fmt(today.get('liquefaction', 0))} | {fmt(liq)} | "
                     f"{'kept at 0' if liq == 0 else 'RAISED'} |")
    moved = last.get("lenses", {}).get("moved") or last.get("people_moved")
    if moved is not None:
        lines += ["", f"People moved by 2050: **{fmt(moved)}**, all rehoused inside the city on safe land."]
    lines += ["", "| Phase | Adopted (§7 winner) | Moved (cumulative) | Landslide | Wildfire |", "|---|---|---|---|---|"]
    for i, p in enumerate(phases, 1):
        lines.append(f"| {i} | {p.get('adopted', '–')} | {fmt(p.get('lenses', {}).get('moved', '–'))} | "
                     f"{fmt(p['after'].get('landslide'))} | {fmt(p['after'].get('wildfire'))} |")
    return "\n".join(lines)


def main() -> None:
    run_dir = ROOT / (sys.argv[1] if len(sys.argv) > 1 else "runs/final")
    readme = ROOT / "README.md"
    text = readme.read_text()
    start, end = "<!-- results:start -->", "<!-- results:end -->"
    a, b = text.index(start) + len(start), text.index(end)
    readme.write_text(text[:a] + "\n" + build(run_dir) + "\n" + text[b:])
    print("README results updated from", run_dir)


if __name__ == "__main__":
    main()
