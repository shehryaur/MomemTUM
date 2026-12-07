# engine/ (machine S)

| File | CONTRIBUTING item | What it does |
|---|---|---|
| `solver.py` | E2 | `solve_greedy(strategy, tiles)` → plan.json; `place_shelters`, `place_solar` for the minimum-utopia assets |
| `cpsat.py` | E2 | `solve_cpsat(strategy, tiles)`: same interface, OR-Tools CP-SAT, fixed seed, one worker |
| `locks.py` | E3 | `check(plan, tiles)` raises `LockViolation` (everyone rehoused, inside the boundary, safe destinations, whole tiles, worst-case hazards only) |
| `events.py` | E4 | `build_events` / `write_events`: one line per action, each delta tagged receipt / computed / local-grid |
| `bulletin.py` | E4 | council bulletin in short phrases, numbers templated from scoreboards |
| `brief.py` | E1 | state brief for one agent; never contains another agent's plan |
| `io.py` | — | canonical JSON (sorted keys, rounded), sha256, haversine |

Run the tests: `uv run --with pytest --with ortools python -m pytest -q engine/tests`

The fixture in `engine/tests/` is a hand-made tile set for tests only. Real plans read `data/derived/tiles.json` (A1).
