# Demo script (3 minutes live, plus the 1-minute film)

Every number below is read from `runs/final/adopted_scoreboard.json` (cited as scoreboard) or
`runs/final/adoption.json` (cited as adoption). The adopted plan is the **hybrid (§7 council)** world at
step 18 of the 18-step sandbox simulation: one step is one four-year municipal term, 2026 to 2098
(adoption.json: `adopted`, `step`, `came_from`).

## Live flythrough (3:00)

### 0:00 to 0:30 - Today
Valparaíso, Chile. Click the Landslide chip, then the Wildfire chip (`hz-landslide`, `hz-wildfire`).
Today, 193,447 people sit in the wildfire zone and 140,661 in the landslide zone (scoreboard `today.wildfire`, `today.landslide`).
Coastal flood reaches 316 people and river flood 102 (scoreboard `today.flood_coast`, `today.flood_river`).

### 0:30 to 1:10 - Four sandbox worlds, one sandbox each
Four simulated worlds in different sandboxes, each run by an AI agent, each from a real governance framework (docs/PERSONAS.md). Same model, same data.
The model picks strategy only; a solver places the moves; code does every sum.
A fifth world, the hybrid council, adopts one proposal per step by the §7 rule.

### 1:10 to 1:50 - Simulation: press Run
Open the Simulation tab (`sim`) and press Run (`sim-run`). Four sandbox worlds and the hybrid each play
18 steps in their own sandbox (adoption.json: `step` = 18, five entries in `boards`). Show the Feed and Council tabs
while it steps. At step 18 the hybrid council wins 6 of 8 scoring cells (adoption.json: `cells_won.hybrid` = 6;
the others win 0, 1 and 2).

### 1:50 to 2:20 - Utopia
Switch to the Utopia view. The judges' rubric picks the adopted plan: the hybrid world (adoption.json: `winner`, `rule`).
It rehouses 192,089 people on safer ground (scoreboard `people_moved`; adoption.json `boards.hybrid.people_moved`).
Local clean power covers 40.1% of demand (scoreboard `clean_share_local`); the rest rests on an assumption
about bought curtailed power, labelled in the scoreboard (`contracted_clean_mwh_per_year.assumption`).

### 2:20 to 2:50 - Earth's turn
Press "Earth's turn" and end with every worst case on (`hz-all` lit). Wildfire exposure falls from 193,447 to 9,091 and
landslide from 140,661 to 25,295 (scoreboard `today` vs `after`). Coastal flood falls from 316 to 162 and river flood
from 102 to 48 (same keys).

### 2:50 to 3:00 - The ethics choice
We never count a quake retrofit as fewer people exposed: moving people can't lower the earthquake.
It is reported as a structural measure only (docs/PLAN.md, section 2).

## The 1-minute film (`demo/capture.mjs`)
| Time | Beat | Caption (source) |
|---|---|---|
| 0:00-0:06 | PangeAI intro | none |
| 0:06-0:14 | Today: Landslide then Wildfire chips | "Today, 193,447 people sit in the wildfire zone and 140,661 in the landslide zone." (scoreboard `today`) |
| 0:14-0:30 | Simulation: Run, 4 sandbox worlds + hybrid, to step 18 | "Four simulated worlds in different sandboxes, each run by an AI agent and a hybrid council each play 18 steps in their own sandbox." (adoption.json `step`, `boards`) |
| 0:26-0:30 | Simulation end | "At step 18 the hybrid council wins 6 of 8 scoring cells." (adoption.json `cells_won.hybrid`) |
| 0:30-0:38 | Utopia | "The adopted plan rehouses 192,089 people on safer ground." (scoreboard `people_moved`) |
| 0:38-0:48 | Earth's turn, ends with all worst cases on | "Earth strikes: wildfire exposure falls from 193,447 to 9,091; landslide from 140,661 to 25,295." (scoreboard `today` vs `after`) |
| 0:48-0:54 | Team | none |
| 0:54-1:00 | PangeAI outro | optional: "Local clean power covers 40.1% of demand." (scoreboard `clean_share_local`) |

## Rehearsal notes
1. Timing: aim for 2:45 spoken. The simulation replay runs 18 steps at 1.5 s each (about 27 s); Earth's turn runs about 11 s.
   Rehearse twice with a stopwatch; cut the clean-power line first if over time.
2. Clicks: Today chips (Landslide, Wildfire) -> Simulation -> Run -> wait for step 18/18 -> Utopia -> Earth's turn.
   Warm the tile cache before going on stage (needs internet for imagery).
