# Smoke test on the real tiles (not a mayor decision)

Engine check on `data/derived/tiles.json` (ali/data 93f189e) with a placeholder strategy
(`p1_smoketest_strategy.json`: all hazards weight 1, ≤44,000 moved, ≤712 ha, ≤5 km, 150 residents/ha).
These plans exist to test score.py and the pipeline. They are not shown in the twin or README as results.

| Solver | Tiles vacated | People moved | Landslide residents in vacated tiles | Wildfire residents in vacated tiles |
|---|---|---|---|---|
| greedy | 10 | 44,000 | 18,271 | 44,000 |
| cpsat (OPTIMAL) | 90 (14 of them edge tiles) | 44,000 | 33,974 | 43,867 |

Cut figures are sums of tile receipts (in_zone residents) over vacated tiles, rounded; score.py is the authority.

Regenerated after the edge-tile lock fix (A9): source tiles flagged outside_boundary can now be vacated; the boundary lock applies only where people arrive.
