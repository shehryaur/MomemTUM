# data/check_receipts.py: FAIL (one real problem; the script runs and fails correctly on bad input)

Checks run:
- `python3 data/check_receipts.py` -> "PASS: 3323/3323 traced", exit 0. The output file was identical to HEAD; `git checkout data/derived/receipts_check.md` run anyway.
- Negative test in a temp copy: README 193,447 -> 193,448 gave "FAIL 3321/3323", exit 1, both lines listed. Changing id 533b3725f338e2f4 to ...f5 gave "FAIL 3319/3323", exit 1. Temp copy deleted.
- Probe of `_lookup` with invented decimals: 12.34, 7.77, 0.97, 3.7, 45.6 and 99.9 all trace to some reply or derived JSON.

Real problems:
1. check_receipts.py:`_lookup` (used in `check()`, the `seen` lookup) tries `_forms(doc_number)`, which includes the doc number rounded to 0, 1 and 2 decimals. Rounding is applied to both sides, so a made-up 12.34 passes because some reply holds 12. Of 6,000+ replies' 17,437 forms, nearly any decimal collides. This breaks the "no made-up numbers" rule and the docstring ("same value as written, or rounded"). Fix: look up only the doc number as written, plus its trailing-zero-stripped form. Keep `_forms` on the reply side only. Probe: all 121 decimals in the current docs still trace, 0 break.
