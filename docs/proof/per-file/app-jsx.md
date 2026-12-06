# twin/src/App.jsx — FAIL (minor)
Check: `cd twin && npm run build` OK (39 modules); evaluated App against public/layers/{adoption,plan,finds,projects,tiles}.json. Board numbers, sources, hook order all consistent with data.

Problems:
1. App.jsx:204-211 FindCard: `source` = PangeAI receipts for every row, incl. Confidence and Zone share. Confidence is the own model's output (computed:bonus/finds.py), so a receipt call_id on it is a false source. Fix: rows Zone/Zone share keep receipts if the reply holds them; Confidence gets data-source "computed:bonus/finds.py".
2. App.jsx:208 `find.pick ?` is never true (finds.json picks have no `pick` key; build_layers.py:223), so "Pick n:" never shows and alt reads wrong. Fix: use `find.n !== undefined` (or `find.receipts`).
3. App.jsx:152,159 HomeCard Height row: contract says height is an assumption, but data-source/chip show "computed". Fix: for that row pass source `assumption`. Also `home.storey_m ?? 3` invents a default; drop the `?? 3`.
4. App.jsx:129 / 210-211 `v ?? 0` / `?? 0` show a made-up 0 for missing data; use fmt(v) (shows –).
