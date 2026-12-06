"""A9 receipts check: every number and every call_id judges can read traces to a logged PangeAI call.

A reply counts only when its call_id has a line in data/ledger/*.jsonl with "verified": true and
the file's sha256 equals that line's raw_sha256. Unverified lines name the verified replies that
corroborate them ("corroborated_by"). A number passes when (allow-list first):
- the same value (as written, or rounded to 0-2 decimals) is in such a reply, or
- it is in a derived, run or twin JSON object whose own or enclosing call_id/receipts name such a
  call (the step that made it is a committed script on that call), or
- it is in data/receipts_allow.json with a reason: "computed: <existing script> ..." whose
  16-hex ids are all logged calls, "assumption: ...", or "not a data claim: ...".
- it is made by a committed script from receipted files (computed()): bulletin numbers from the
  phase's scoreboards (engine/bulletin.py, called by mayors/council.py), bonus/README.md numbers
  from bonus/finds_top10.geojson picks and bonus/metrics.json find rules (bonus/finds.py).
The council's own computed JSON is re-traced: each ethics candidate and frontier archive entry must
equal the cut, people moved and floor left of the receipted scoreboard it summarises.
A number found only in a reply its file never cites FAILS: a reply counts only when the file cites
its call_id. A number that also sits in a receipted derived/run file passes on that source (it does
not trace only to a reply), and a reply match counts when any reply holding the value is cited.
Every 16-hex id written in the scanned files must be a logged call_id or a ref one returned or used.
twin/public/layers/projects.json: each number's source must be a logged call_id (and the value
must be in that reply when the reply reads sites or a city; for an unverified call, in one of its
corroborating replies) or "computed:<existing file>".

    python3 data/check_receipts.py          # writes data/derived/receipts_check.md, exit 1 on fail
"""

from __future__ import annotations

import glob
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data/derived/receipts_check.md"
ALLOW = ROOT / "data/receipts_allow.json"
LEDGERS = "data/ledger/*.jsonl"
REPLIES = ROOT / "data/raw/replies"
DOCS = ["README.md", "docs/*.md", "bonus/*.md", "demo/*.md", "runs/final/bulletin_*.md"]
TWIN_CODE = "twin/src/**/*.jsx"
PROJECTS = ROOT / "twin/public/layers/projects.json"
SOURCES = ["data/derived/*.json", "runs/final*/*.json", "runs/r1/*.json", "twin/public/layers/*.json"]
VALUE_TOOLS = {"read_sites", "check_city"}
ALLOW_KINDS = ("computed:", "assumption:", "not a data claim:")
END = r"(?![0-9A-Za-z_])"
LEAD = r"(?:(?<![\w.#/,-])|(?<=[\s(]-))"  # no match inside 1,234 or T10-r040; "(-43,974)" reads 43,974
NUM = re.compile(LEAD + r"\d{1,3}(?:,\d{3})+(?:\.\d+)?" + END +
                 r"|" + LEAD + r"\d+\.\d+" + END + r"|" + LEAD + r"\d{3,}" + END)
SCORED = ("landslide", "wildfire", "flood_river", "flood_coast")  # engine/bulletin.py, mayors/frontier.py
HEX = re.compile(r"(?<![0-9A-Za-z])[0-9a-f]{16}(?![0-9A-Za-z])")
FILE = re.compile(r"[\w./-]+\.(?:py|jsx?)(?![\w])")


def _forms(x: float) -> set[str]:
    out = {repr(x), str(int(x)) if x == int(x) else repr(x)}
    for d in (0, 1, 2):
        r = round(x, d)
        out.add(str(int(r)) if d == 0 else f"{r:.{d}f}".rstrip("0").rstrip("."))
    return out


def _numbers_in(v, acc: set[str]) -> None:
    if isinstance(v, bool):
        return
    if isinstance(v, (int, float)):
        acc |= _forms(float(v))
    elif isinstance(v, dict):
        for x in v.values():
            _numbers_in(x, acc)
    elif isinstance(v, list):
        for x in v:
            _numbers_in(x, acc)
    elif isinstance(v, str):
        for m in NUM.findall(v):
            acc |= _forms(float(m.replace(",", "")))


def ledger() -> dict[str, dict]:
    """call_id -> ledger line, for lines whose reply file exists and matches the logged sha256."""
    out = {}
    for f in sorted(glob.glob(str(ROOT / LEDGERS))):
        for line in Path(f).read_text().splitlines():
            e = json.loads(line)
            p = REPLIES / f"{e['call_id']}.json"
            if p.exists() and hashlib.sha256(p.read_bytes()).hexdigest() == e.get("raw_sha256"):
                out[e["call_id"]] = e
    return out


def known_refs(calls: dict[str, dict]) -> set[str]:
    """Refs a logged call returned (save_shapes ref, file refs) or was given (any 16-hex arg)."""
    refs: set[str] = set()
    for c, e in calls.items():
        reply = json.loads((REPLIES / f"{c}.json").read_text())
        payload = reply.get("payload") or {}
        if isinstance(payload, dict) and isinstance(payload.get("ref"), str):
            refs.add(payload["ref"])
        refs |= {f["ref"] for f in reply.get("files") or [] if isinstance(f, dict) and f.get("ref")}
        for k, v in (e.get("args") or {}).items():
            if k != "features":
                refs |= set(HEX.findall(json.dumps(v)))
    return refs


def _hexes(d: dict) -> set[str]:
    out = set()
    for v in d.values():
        if isinstance(v, str):
            out |= set(HEX.findall(v))
        elif isinstance(v, list):
            out |= {x for x in v if isinstance(x, str) and HEX.fullmatch(x)}
        elif isinstance(v, dict) and set(v) <= {"call_id", "layer", "dataset", "kind", "path", "round", "note"}:
            out |= _hexes(v)
    return out


def _walk_receipted(v, ctx: set[str], calls: dict, acc: dict[str, str]) -> None:
    """Numbers in objects whose own or enclosing ids include a logged call: form -> that call."""
    if isinstance(v, dict):
        ctx = ctx | {h for h in _hexes(v) if h in calls}
        for x in v.values():
            _walk_receipted(x, ctx, calls, acc)
    elif isinstance(v, list):
        for x in v:
            _walk_receipted(x, ctx, calls, acc)
    elif ctx and not isinstance(v, bool) and isinstance(v, (int, float, str)):
        forms: set[str] = set()
        _numbers_in(v, forms)
        via = min(ctx)
        for k in forms:
            acc.setdefault(k, via)


def index(calls: dict[str, dict]) -> dict[str, str]:
    """value form -> '<file> via <id>' or 'reply <id>'. A receipted derived/run file wins over a
    reply, so a number in both is reported by the source that actually derives it."""
    seen: dict[str, str] = {}
    for pat in SOURCES:
        for f in sorted(glob.glob(str(ROOT / pat))):
            acc2: dict[str, str] = {}
            _walk_receipted(json.loads(Path(f).read_text()), set(), calls, acc2)
            rel = str(Path(f).relative_to(ROOT))
            for k, via in acc2.items():
                seen.setdefault(k, f"{rel} via {via}")
    for c in sorted(calls):
        acc: set[str] = set()
        _numbers_in(json.loads((REPLIES / f"{c}.json").read_text()), acc)
        for k in acc:
            seen.setdefault(k, f"reply {c}")
    return seen


def reply_hits(calls: dict[str, dict]) -> dict[str, list[str]]:
    """value form -> every verified reply holding it, so a cited one can satisfy a match."""
    out: dict[str, list[str]] = {}
    for c in sorted(calls):
        acc: set[str] = set()
        _numbers_in(json.loads((REPLIES / f"{c}.json").read_text()), acc)
        for k in acc:
            out.setdefault(k, []).append(c)
    return out


def allow_ok(reason: str, calls: dict) -> bool:
    if not reason.startswith(ALLOW_KINDS):
        return False
    if reason.startswith("computed:"):
        files = [m for m in FILE.findall(reason) if "/" in m]
        return bool(files) and all((ROOT / m).exists() for m in files) and \
            all(h in calls for h in HEX.findall(reason))
    return True


def numbers(path: Path) -> list[tuple[int, str]]:
    """Docs: every number. Twin code: only data-sized values (>= 1,000); smaller literals there
    are layout, colours and timings, not claims."""
    code = path.suffix in (".jsx", ".js")
    out = []
    for i, line in enumerate(path.read_text().splitlines(), 1):
        if line.lstrip().startswith(("http", "uv run", "python", "npm", "git ")):
            continue
        for m in NUM.findall(line):
            v = float(m.replace(",", ""))
            if 1900 <= v <= 2100 and "," not in m and "." not in m:
                continue  # a year
            if code and (v < 1000 or "rgb" in line):
                continue
            out.append((i, m))
    return out


def _files() -> list[Path]:
    out = []
    for pat in DOCS:
        out += [Path(p) for p in sorted(glob.glob(str(ROOT / pat)))]
    return out + [Path(p) for p in sorted(glob.glob(str(ROOT / TWIN_CODE), recursive=True))]


def _in_reply(call_id: str, v: float) -> bool:
    acc: set[str] = set()
    _numbers_in(json.loads((REPLIES / f"{call_id}.json").read_text()), acc)
    return bool(_forms(v) & acc)


def _has_site(call_id: str, project: dict) -> bool:
    payload = json.loads((REPLIES / f"{call_id}.json").read_text()).get("payload") or {}
    ids = {str(x.get("id")) for x in payload.get("sites", [])} if isinstance(payload, dict) else set()
    return bool(ids & {str(project.get("tile")), f"{project.get('type')}:{project.get('tile')}"})


_TILES: dict | None = None


def _tile_has_value(tile_id, call_id: str, value) -> bool:
    """True when tiles.json carries this value for this tile under this call_id."""
    global _TILES
    if _TILES is None:
        _TILES = {t["id"]: t for t in json.loads((ROOT / "data/derived/tiles.json").read_text())["tiles"]}
    t = _TILES.get(str(tile_id))
    if t is None or not isinstance(value, (int, float)):
        return False
    return any(isinstance(f, dict) and f.get("call_id") == call_id and f.get("value") == value for f in t.values())


def _project_rows(calls: dict, weak: dict) -> list[dict]:
    rows = []
    if not PROJECTS.exists():
        return rows
    rel = str(PROJECTS.relative_to(ROOT))
    for p in json.loads(PROJECTS.read_text())["projects"]:
        for n in p.get("numbers", []):
            src, v = str(n.get("source")), n.get("value")
            ok = None
            if src.startswith("computed:"):
                f = src.split(":", 1)[1].strip()
                ok = f"computed: {f}" if (ROOT / f).exists() else None
            elif src in calls:
                if calls[src]["tool"] in VALUE_TOOLS and isinstance(v, (int, float)):
                    ok = f"reply {src}" if _in_reply(src, float(v)) else None
                elif calls[src]["tool"] == "read_sites":  # a site check: the reply must hold this tile
                    ok = f"reply {src} has site {p.get('tile')}" if _has_site(src, p) else None
                else:  # a grid download: the value must equal a field of this tile in tiles.json
                    ok = (f"reply {src} (grid value = tiles.json {p.get('tile')})"
                          if _tile_has_value(p.get("tile"), src, v) else None)
            elif src in weak and isinstance(v, (int, float)):
                hit = [c for c in weak[src].get("corroborated_by", []) if c in calls and _in_reply(c, float(v))]
                ok = f"unverified {src}, value in verified reply {hit[0]}" if hit else None
            rows.append({"file": rel, "line": p["id"], "number": f"{n.get('name')}={v} [{src}]",
                         "source": ok})
    return rows


def _receipted(path: str, calls: dict) -> dict | None:
    """A JSON file whose text names at least one verified logged call, else None."""
    f = ROOT / path
    if not f.exists():
        return None
    text = f.read_text()
    return json.loads(text) if set(HEX.findall(text)) & set(calls) else None


def _cut(b: dict) -> float:
    return sum(b["today"][h] - b["after"][h] for h in SCORED if h in b["today"])


def _board_forms(path: str, b: dict, script: str) -> dict[str, str]:
    """Forms a summary of scoreboard b can show, each labelled with how it is computed."""
    ids = sorted(set(HEX.findall(json.dumps(b))))
    tag = f"computed: {script} from {path} (receipts {ids[0]}..)"
    vals = {"cut = sum(today - after)": _cut(b), "people_moved": b.get("people_moved", 0)}
    for h in SCORED:
        if h in b.get("today", {}):
            vals[f"today.{h}"] = b["today"][h]
            vals[f"after.{h}"] = b["after"].get(h, b["today"][h])
            vals[f"after - today {h}"] = abs(vals[f"after.{h}"] - b["today"][h])
    out: dict[str, str] = {}
    for what, v in vals.items():
        for k in _forms(float(v)):
            out.setdefault(k, f"{tag}: {what}")
    return out


def computed(calls: dict) -> tuple[dict[str, dict], list[dict]]:
    """Numbers made by committed scripts from receipted files, per doc, and trace checks on the
    computed JSON the council writes (ethics, frontier) against the scoreboards they summarise."""
    per_doc: dict[str, dict] = {}  # doc -> {line or None: {form: label}}
    rows: list[dict] = []
    script = "engine/bulletin.py (called by mayors/council.py)"
    for md in sorted(glob.glob(str(ROOT / "runs/final/bulletin_p*.md"))):
        k = re.search(r"bulletin_p(\d+)", md).group(1)
        boards = {}
        for sb in sorted(glob.glob(str(ROOT / f"runs/final/p{k}_*_scoreboard.json"))):
            rel = str(Path(sb).relative_to(ROOT))
            b = _receipted(rel, calls)
            if b:
                boards[re.search(r"p\d+_(\w+)_scoreboard", rel).group(1)] = _board_forms(rel, b, script)
        did = dict(boards.get("hybrid", {}))
        plan_rel = f"runs/final/p{k}_hybrid_plan.json"
        # the plan itself carries call_ids only after power_up (phase 5); before that it is anchored
        # by the receipted hybrid scoreboard the same council step wrote beside it
        plan = _receipted(plan_rel, calls) or (json.loads((ROOT / plan_rel).read_text())
                                               if boards.get("hybrid") and (ROOT / plan_rel).exists() else None)
        if plan:  # CITY DID: counts of the hybrid plan's rewilded tiles and built assets
            kinds: dict[str, int] = {}
            for a in plan.get("assets", []):
                kinds[a["type"]] = kinds.get(a["type"], 0) + 1
            counts = {"land_use tiles": len(plan.get("land_use", [])),
                      **{f"{t} assets": n for t, n in kinds.items()}}
            for what, n in counts.items():
                for f in _forms(float(n)):
                    did.setdefault(f, f"computed: {script} from {plan_rel}: count of {what}")
        by_line: dict = {None: did}  # CITY DID / CHANGED: the adopted hybrid
        for n, line in enumerate(Path(md).read_text().splitlines(), 1):
            who = line.split()[0] if line.startswith("  ") and line.split() else None
            if who in boards and who != "hybrid":
                by_line[n] = boards[who]  # a SCORES line: that mayor's own scoreboard
        per_doc[str(Path(md).relative_to(ROOT))] = by_line
    for eth in sorted(glob.glob(str(ROOT / "runs/final*/p*_hybrid_ethics.json"))):
        rel = str(Path(eth).relative_to(ROOT))
        k = re.search(r"/p(\d+)_", rel).group(1)
        for mayor, c in json.loads(Path(eth).read_text()).get("candidates", {}).items():
            sb = str(Path(rel).parent / f"p{k}_{mayor}_scoreboard.json")
            b = _receipted(sb, calls)
            for name, want in (("cut", b and _cut(b)), ("moved", b and b.get("people_moved")),
                               ("floor_left", b and b.get("floor_left"))):
                ok = b is not None and c.get(name) == want
                rows.append({"file": rel, "line": mayor, "number": f"{name}={c.get(name)}",
                             "source": f"computed: mayors/council.py from {sb}" if ok else None})
    for fr in sorted(glob.glob(str(ROOT / "runs/final*/frontier.json"))):
        rel = str(Path(fr).relative_to(ROOT))
        for i, c in enumerate(json.loads(Path(fr).read_text()).get("archive", [])):
            b = _receipted(c["scoreboard"], calls)
            for name, want in (("cut", b and _cut(b)), ("people_moved", b and b.get("people_moved")),
                               ("floor_left", b and b.get("floor_left"))):
                ok = b is not None and c.get(name) == want
                rows.append({"file": rel, "line": f"archive[{i}]", "number": f"{name}={c.get(name)}",
                             "source": f"computed: mayors/frontier.py from {c['scoreboard']}" if ok else None})
    top = _receipted("bonus/finds_top10.geojson", calls)
    met = _receipted("bonus/metrics.json", calls)
    forms = {}
    if met:  # the find rules first, so a threshold is labelled as a rule, not as a pick's value
        px = met.get("pixel_m", 10) ** 2
        for key, v in met.get("find_rules", {}).items():
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                vals = {f"find_rules.{key}": v}
                if key.endswith("_min_px"):
                    vals[f"find_rules.{key} {v} px x {px} m2 per pixel"] = v * px
                for what, x in vals.items():
                    for f in _forms(float(x)):
                        forms.setdefault(f, f"computed: bonus/finds.py, {what} in bonus/metrics.json")
    for feat in (top or {}).get("features", []):
        pr = feat["properties"]
        good = [r for r in pr.get("receipts", []) if r in calls]
        if not good:
            continue
        for key in ("area_m2", "confidence", "overture_overlap", "zone_share"):
            for f in _forms(float(pr[key])):
                forms.setdefault(f, f"computed: bonus/finds.py, pick {pr['id']} {key} in "
                                    f"bonus/finds_top10.geojson (receipts {good[0]}..)")
    if met:  # every other metric finds.py writes into metrics.json
        acc: set[str] = set()
        _numbers_in(met, acc)
        for f in acc:
            forms.setdefault(f, "computed: bonus/finds.py, value in bonus/metrics.json")
    per_doc["bonus/README.md"] = {None: forms}
    sb = _receipted("runs/final/adopted_scoreboard.json", calls)
    if sb:  # the README results block is generated from this scoreboard by scripts/readme_results.py
        tag = "computed: scripts/readme_results.py from runs/final/adopted_scoreboard.json"
        forms = {}
        for v in _leaves(sb):
            for f in _forms(v):
                forms.setdefault(f, tag)
            if 0 <= v <= 1:  # a share, printed as a percentage
                for f in _forms(round(v * 100, 1)):
                    forms.setdefault(f, tag + " (percent)")
        text = (ROOT / "README.md").read_text().splitlines()
        try:
            start = next(i for i, line in enumerate(text) if "<!-- results:start -->" in line)
            end = next(i for i, line in enumerate(text) if "<!-- results:end -->" in line)
            per_doc.setdefault("README.md", {})
            for n in range(start + 1, end + 1):
                per_doc["README.md"][n + 1] = forms
        except StopIteration:
            pass
    return per_doc, rows


def _leaves(v):
    """Every numeric leaf, for percent renderings of shares."""
    if isinstance(v, dict):
        for x in v.values():
            yield from _leaves(x)
    elif isinstance(v, list):
        for x in v:
            yield from _leaves(x)
    elif isinstance(v, (int, float)) and not isinstance(v, bool):
        yield float(v)


def _lookup(raw: str, seen: dict[str, str]) -> tuple[str, str] | None:
    # Only the number as written (and without trailing zeros): rounding happens on the reply side, never here,
    # so an invented decimal cannot match a rounded neighbour.
    v = raw.replace(",", "")
    stripped = v.rstrip("0").rstrip(".") if "." in v else v
    for k in (v, stripped):
        if k in seen:
            return seen[k], k
    return None


def check() -> tuple[list[dict], list[dict]]:
    lines = ledger()
    calls = {c: e for c, e in lines.items() if e.get("verified")}
    weak = {c: e for c, e in lines.items() if not e.get("verified")}
    refs = known_refs(lines)
    seen = index(calls)
    hits = reply_hits(calls)
    made, made_rows = computed(calls)
    allow = json.loads(ALLOW.read_text()) if ALLOW.exists() else {}
    rows = []
    for f in _files():
        rel = str(f.relative_to(ROOT))
        text = f.read_text()
        cited = set(HEX.findall(text))
        for line, raw in numbers(f):
            reason = allow.get(raw) or allow.get(raw.replace(",", ""))
            if reason:
                src = f"allowed: {reason}" if allow_ok(reason, calls) else None
            else:
                mine = made.get(rel, {})
                hit = _lookup(raw, mine.get(line, mine.get(None, {})))
                if not hit and not rel.startswith("runs/final/bulletin_"):  # bulletins: own boards only
                    hit = _lookup(raw, seen)
                src = hit[0] if hit else None
                if src and src.startswith("reply "):
                    # a reply counts only when the file cites it; any reply holding the value will do
                    ids = hits.get(hit[1], [])
                    good = [c for c in ids if c in cited]
                    src = f"reply {good[0]}" if good else None
            rows.append({"file": rel, "line": line, "number": raw, "source": src})
        for i, line in enumerate(text.splitlines(), 1):
            for h in HEX.findall(line):
                src = f"call {h}" if h in calls else (f"ref {h}" if h in refs else None)
                rows.append({"file": rel, "line": i, "number": f"id {h}", "source": src})
    rows += _project_rows(calls, weak) + made_rows
    return rows, [r for r in rows if not r["source"]]


def main() -> int:
    rows, fails = check()
    lines = ["# A9 receipts check", "",
             f"**{'PASS' if not fails else 'FAIL'}**: {len(rows) - len(fails)} of {len(rows)} numbers and ids traced; "
             f"{sum('(not cited here)' in (r['source'] or '') for r in rows)} only to a reply the file does not cite.",
             "", "Generated by `python3 data/check_receipts.py`.", ""]
    if fails:
        lines += ["## Not traced", "", "| file | line | number |", "|---|---|---|"]
        lines += [f"| {r['file']} | {r['line']} | {r['number']} |" for r in fails]
        lines.append("")
    lines += ["## Traced", "", "| file | line | number | source |", "|---|---|---|---|"]
    lines += [f"| {r['file']} | {r['line']} | {r['number']} | {r['source']} |" for r in rows if r["source"]]
    OUT.write_text("\n".join(lines) + "\n")
    print(f"{'PASS' if not fails else 'FAIL'}: {len(rows) - len(fails)}/{len(rows)} traced -> {OUT.relative_to(ROOT)}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
