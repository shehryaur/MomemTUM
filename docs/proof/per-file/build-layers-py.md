# build_layers.py: FAIL (1 real problem)
Check: ran an OUT-redirected copy of the script into a temp dir; compared with twin/public/layers. All 11 json files byte-identical (deterministic, reproducible). Counts: 117235 buildings, 624 tiles, 5276 dots, 880 projects.

Problems
1. build_layers.py (build_adoption, `out["after_built"] = {**..., "liquefaction": 0}`): hard-coded 0, and out["sources"]["after_built"] says "computed:scoring/adopt.py", but scoring/ never computes liquefaction (grep finds nothing). The 0 is only today's 0 carried forward, so the source tag is false. Fix: take it from sb["after_built"] if present; otherwise drop the key, or tag it "assumption: today is 0 (check_city 533b3725f338e2f4) and no home is placed in a liquefaction zone", and show that tag.
Not blocking: the docstring says 445+180 tiles, the data has 624 (line 5), and lists no runs/finds/plan/boundary outputs.
Mitigation note: scoring/score.py:43 raises LockError if a placed tile is in the liquefaction zone, so the 0 holds; only the source tag is wrong. Cheapest fix: tag it "computed:scoring/score.py (LockError guard)".
