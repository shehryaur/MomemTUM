"""Council bulletin (E4): short phrases, real place names, numbers templated from scoreboards.

No LLM writes here. Lessons are quoted from each mayor's own reply file (passed in).
"""
from __future__ import annotations

from typing import Any

HAZARD_LABEL = {
    "landslide": "Landslide",
    "wildfire": "Wildfire",
    "flood_river": "River flood",
    "flood_coast": "Coastal flood",
}


def _fmt(n: float) -> str:
    return f"{int(round(n)):,}"


def bulletin(phase: int, adopted: dict[str, Any], scoreboards: list[dict[str, Any]],
             places: dict[str, str] | None = None, lessons: dict[str, str] | None = None) -> str:
    """adopted: the hybrid scoreboard plus its plan ('plan' key) and 'sources' {tile: mayor}."""
    places = places or {}
    lines = [f"PHASE {phase}", ""]

    lines.append("CITY DID")
    plan = adopted.get("plan", {})
    by_mayor: dict[str, list[str]] = {}
    for tid in plan.get("vacated", []):
        by_mayor.setdefault(adopted.get("sources", {}).get(tid, "hybrid"), []).append(places.get(tid) or tid)
    if not by_mayor:
        lines.append("  no moves")
    for mayor, where in sorted(by_mayor.items()):
        uniq = sorted(set(where))
        shown = ", ".join(uniq[:3]) + (f" +{len(uniq) - 3}" if len(uniq) > 3 else "")
        lines.append(f"  moved out of {shown}  ({mayor})")
    if plan.get("land_use"):
        lines.append(f"  rewilded {len(plan['land_use'])} tiles")
    if plan.get("assets"):
        kinds: dict[str, int] = {}
        for a in plan["assets"]:
            kinds[a["type"]] = kinds.get(a["type"], 0) + 1
        lines.append("  built " + ", ".join(f"{n} {k}" for k, n in sorted(kinds.items())))

    lines += ["", "CHANGED"]
    today, after = adopted.get("today", {}), adopted.get("after", {})
    for h, label in HAZARD_LABEL.items():
        if h in today:
            d = after.get(h, today[h]) - today[h]
            lines.append(f"  {label:<13} {_fmt(today[h])} → {_fmt(after.get(h, today[h]))}  ({'+' if d > 0 else ''}{_fmt(d)})")
    lines.append("  Earthquake    unchanged (whole city in zone)")
    lines.append(f"  People moved  {_fmt(adopted.get('people_moved', 0))}")

    lines += ["", "SCORES"]
    for sb in sorted(scoreboards, key=lambda s: s.get("mayor", "")):
        cut = sum(sb.get("today", {}).get(h, 0) - sb.get("after", {}).get(h, 0) for h in HAZARD_LABEL)
        flag = "" if sb.get("locks_ok", True) else "  LOCK BROKEN"
        lines.append(f"  {sb.get('mayor', '?'):<10} cut {_fmt(cut)} · moved {_fmt(sb.get('people_moved', 0))}{flag}")

    if lessons:
        lines += ["", "LEARNED"]
        for mayor, text in sorted(lessons.items()):
            lines.append(f"  {mayor:<10} {text}")
    return "\n".join(lines) + "\n"
