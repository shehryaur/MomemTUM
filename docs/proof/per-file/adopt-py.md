# scoring/adopt.py: PASS
Check: `uv run --with pytest --with ortools --with numpy --with shapely python -m pytest scoring/tests/test_adopt.py -q` -> 4 passed. Includes a full rebuild matching committed runs/final/adopted_plan.json and the recorded engineer p5 scoreboard.
Data: runs/final/adoption.json: adopted planner, all 4 sandbox agents pass the gate, cells won planner 6 / engineer 2 / gardener 2 / neighbour 0. Planner landslide people 10260 vs today 140661, below today in every cell.
Problems:
1. scoring/adopt.py:63 `or list(boards)`: if no plan passed the gate, it silently adopts one that fails the brief's fewer-in-harm gate (only main's print shows it). Not triggered now (all pass). Fix: raise ValueError("no plan passes the hazard gate") instead of falling back.
