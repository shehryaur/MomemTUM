"""Event log writer (E4): one JSON line per action, every delta tagged with its source.

Deltas come from tile receipts (tiles.json, read_sites call_ids). The engine never computes
an exposure number of its own beyond summing those receipts per tile.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from engine import MOVABLE_HAZARDS
from engine.io import dumps, sha256


def _vacate_delta(tile: dict[str, Any]) -> dict[str, Any]:
    out = {}
    for h in MOVABLE_HAZARDS:
        z = tile.get("in_zone", {}).get(h, {})
        r = z.get("residents", 0) or 0
        if r:
            out[h] = {"value": -r, "source": "receipt", "call_id": tile.get("call_id"),
                      "formula": f"-in_zone.{h}.residents of {tile['id']}"}
    return out


def build_events(plan: dict[str, Any], tiles_doc: dict[str, Any], llm: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    tiles = {t["id"]: t for t in tiles_doc["tiles"]}
    phase, mayor = plan.get("phase"), plan.get("mayor")
    events: list[dict[str, Any]] = []
    state: dict[str, Any] = {"vacated": [], "placed": {}, "land_use": {}, "assets": []}

    def add(primitive: str, cause: str, **kw: Any) -> None:
        n = len(events) + 1
        ev = {
            "event_id": f"p{phase}-{mayor}-{n:04d}",
            "phase": phase,
            "mayor": mayor,
            "primitive": primitive,
            "cause": cause,
            "from": kw.get("frm"),
            "to": kw.get("to"),
            "people": kw.get("people", 0),
            "delta": kw.get("delta", {}),
            "solver": plan.get("solver"),
            "state_after_hash": sha256(state),
            "llm": llm or {},
        }
        events.append(ev)

    for tid in plan.get("vacated", []):
        state["vacated"].append(tid)
        add("vacate", "strategy", frm=tid, people=round(tiles[tid].get("residents", 0)), delta=_vacate_delta(tiles[tid]))
    for f in plan.get("flows", []):
        state["placed"][f["to"]] = state["placed"].get(f["to"], 0) + f["people"]
        add("move", "rehouse", frm=f["from"], to=f["to"], people=f["people"],
            delta={"people_km": {"value": f["people"] * f["km"], "source": "computed", "formula": "people*km"}})
    for lu in plan.get("land_use", []):
        state["land_use"][lu["tile"]] = lu["to"]
        add("land_use", "rewild", to=lu["tile"],
            delta={"land_use": {"value": lu["to"], "source": "computed", "formula": "design assumption"}})
    for a in plan.get("assets", []):
        state["assets"].append(a)
        d = {"mw": {"value": a.get("mw", 0.0), "source": "computed", "formula": "design capacity x yield"}} if a.get("mw") else {}
        add("asset", a["type"], to=a["tile"], delta=d)
    return events


def write_events(path: str | Path, events: list[dict[str, Any]]) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        for ev in events:
            fh.write(dumps(ev) + "\n")
