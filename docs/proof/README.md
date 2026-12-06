# Twin proof (Playwright, no ArcGIS key)

`twin/e2e/twin.e2e.mjs` drives the real twin in Chromium: loads it with no key, clicks six projects at
their screen pixels and checks each card against `projects.json` (numbers and `data-source`), turns on all
six hazards, flies with W/Q/E, runs the ~3-minute tour to its end (worst cases on), runs Earth's turn and
checks the sidebar against `adoption.json`. Last run: 18/18 steps, 0 console errors (`e2e-run.log`).
