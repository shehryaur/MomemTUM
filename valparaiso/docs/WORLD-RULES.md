# World rules (plain words)

1. **Everyone stays.** The plan houses all residents counted by `check_city` on our boundary (`params.json: residents_2025`). Nobody leaves the commune; people may move to new homes inside it.
2. **Worst case only.** Each hazard is judged at the worst the toolkit holds (`list_layers`, call `e4ed8844b6adfe00`): 1-in-500 river flood, 1-in-1000 storm tide on 2100 sea level (SSP5-8.5), 475-year quake shaking, the landslide and liquefaction maps, wildland-urban interface plus burns 2017–2024, 2041–60 hot days (p90).
3. **In the zone** means the toolkit's rule, not ours (e.g. landslide class moderate or above; wildfire = WUI class or any recent burn).
4. **Safe ground** (our design choice, `safe_cell_min_share`): a 100 m cell with at most 1% of its area in any of landslide, wildfire, river or coastal flood zones.
5. **Buildable** (our design choice, `buildable_max_slope_deg`): safe ground under 15° slope.
6. **Hazard-proof score** = residents and built m2 in each zone under our plan vs today, hazard by hazard (`scripts/score.py`). Quake covers the whole commune, so it is answered with structure and shelters, not by counting fewer people.
7. **Every number has a receipt.** It resolves from `ledger/calls.jsonl` (PangeAI call_id) or from a committed script whose inputs are ledger files. A number with neither is not allowed in the README or the twin.
8. **Moved out = placed, on one yardstick.** The total residents placed in new blocks equals the residents in the vacated areas as `read_sites` counts them, not as the 100 m grid counts them. So everyone stays by construction, and plan exposure is computed as in `docs/decisions.md` (F1).
