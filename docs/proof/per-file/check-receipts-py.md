# data/check_receipts.py: PASS

Checks run:
- `python3 data/check_receipts.py` -> "PASS: 3340/3340 traced -> data/derived/receipts_check.md", exit 0. No number is untraced and none matches only an uncited reply.
- `uv run --with pytest pytest tests/test_receipts_check.py -q` -> 1 passed.
- Negative test, invented number: README "25,295" -> "25,296" gave "FAIL: 3339/3340 traced", exit 1, with README.md:35 25,296 listed as not traced. Restored -> PASS.
- Negative test, uncited reply: adding "474.72" to README gave "FAIL: 3340/3341 traced", exit 1 (only reply 6df423482f027302 holds it and README does not cite it). Adding that citation on the same line gave "PASS: 3342/3342 traced", exit 0. Both edits reverted.

What changed:
- `_lookup` tries only the number as written and its trailing-zero-stripped form; the source side keeps its rounded forms. A doc number must be a rounding of a source value, never the reverse, so an invented decimal can no longer match a coarser neighbour.
- A number whose only match is a reply the file does not cite now FAILS. Before, it was marked "(not cited here)" and still counted as traced. A reply match is accepted when any reply holding the value is cited.
- Receipted derived/run files are indexed before raw replies, so a number that both a JSON source and a reply contain is reported against the source that derives it, not as a reply-only match.
- The README results block is checked against `runs/final/adopted_scoreboard.json` (`scripts/readme_results.py`), including the percentage renderings of shares, so the generated block traces to the file that generates it.

Real problems: none open. The source-side rounding tolerance is intended: a doc 12.34 still matches a source 12.3456, because the doc rounded the source, not the other way round.
