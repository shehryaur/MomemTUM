# Additivity test (a): 131 disjoint 20-cell tiles vs check_city

Tiles: save_shapes f93d30f5ce3d5de4 (ref e52310648b24a87d, 310.90 km2). read_sites: 90f20c44343dc677, bb87ca13ba66593b, 0629aa4aa6753154, 55ac92677cbc1106, ee00c85e1c3e56a1, 6c32c23d65b06e17, d9191d7572c58e32, 6df423482f027302, b9233c79c9c1c827, 1a674e06fd9d488e, ab56096e5d40bd1e, 4c90f35af2b873e3, 55de88448e5a7408.

| | Sum of tiles | check_city 533b3725f338e2f4 |
|---|---|---|
| Residents | 264,209 | 264,210 |
| Landslide | 140,660 | 140,661 |
| Wildfire | 193,447 | 193,447 |
| Coastal flood | 316 | 316 |
| River flood | 102 | 102 |

PASS (differences are rounding). 70 of 131 clipped tiles come back outside_boundary against ref b608a41a0eabef52; destination tiles must be shrunk until the flag is false.
