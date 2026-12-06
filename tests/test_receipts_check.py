"""A9: every number in README, DATA-LIMITS and the twin's code traces to a receipt (data/check_receipts.py)."""

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("check_receipts", ROOT / "data/check_receipts.py")
cr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cr)


def test_every_number_traces_to_a_receipt():
    _, fails = cr.check()
    assert fails == [], "untraced: " + ", ".join(f"{f['file']}:{f['line']} {f['number']}" for f in fails)
