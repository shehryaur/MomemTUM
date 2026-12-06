"""State brief builder (E1): what one mayor sees before deciding a phase.

Inputs: brief_inputs.json (A8), last phase's adopted scoreboard, and that mayor's OWN lessons.
Never another mayor's plan (isolation; the leak-guard test checks this).
Numbers are copied from the inputs, never computed or rounded differently.
"""
from __future__ import annotations

from typing import Any


def _fmt(v: Any) -> str:
    if isinstance(v, dict) and "value" in v:
        v = v["value"]
    if isinstance(v, (int, float)):
        return f"{int(round(v)):,}" if float(v).is_integer() or abs(v) >= 100 else f"{v:g}"
    return str(v)


def build_brief(phase: int, mayor: str, brief_inputs: dict[str, Any],
                last_scoreboard: dict[str, Any] | None, own_lessons: list[str],
                budget: dict[str, Any]) -> str:
    out = [f"# Phase {phase} brief for the {mayor.title()}", ""]
    out.append("## City now")
    city = brief_inputs.get("city", {})
    for k in ("residents", "safe_land_ha", "green_ha", "biomass_t"):
        if k in city:
            out.append(f"- {k.replace('_', ' ')}: {_fmt(city[k])}")
    out.append("")
    out.append("## People in harm's way (worst case)")
    src = (last_scoreboard or {}).get("after") or brief_inputs.get("exposure", {})
    for h, v in src.items():
        out.append(f"- {h}: {_fmt(v)}")
    quake = brief_inputs.get("quake")
    out.append(f"- quake: {quake}" if isinstance(quake, str) and quake else
               "- quake: scored through liquefaction; keep new homes and assets out of liquefaction zones")
    out.append("")
    hoods = brief_inputs.get("neighbourhoods", [])
    if hoods:
        out.append("## Most exposed neighbourhoods")
        for n in hoods[:12]:
            parts = ", ".join(f"{h} {_fmt(x)}" for h, x in n.get("exposure", {}).items())
            out.append(f"- {n.get('name')}: {parts}")
        out.append("")
    out.append("## This phase's budget")
    for k, v in budget.items():
        out.append(f"- {k.replace('_', ' ')}: {_fmt(v)}")
    out.append("")
    out.append("## Your lessons so far")
    out += [f"- {l}" for l in own_lessons] or ["- none yet"]
    out.append("")
    out.append("Reply with strategy.json only: weights, caps, reserved_green, protect_in_place, assets, ideas with reasons.")
    return "\n".join(out) + "\n"
