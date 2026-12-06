# Rubik's Cube Solver — make.fun entry

[![make.fun bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Var266/rubiks-cube-solver-20261206-entry/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Var266/rubiks-cube-solver-20261206-entry/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Entry for the make.fun bounty [Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/c/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206).

`main.ts` is a two-phase Kociemba solver written from scratch: cubie model, phase-1/phase-2 coordinates with move tables and BFS pruning tables generated at startup, then iterative-deepening phase-1 search (solveFirst for a fast first solution, improveView2 for per-view improvement with direct phase-2 attempts at each G1 endpoint) run on the cube, its inverse, and two axis-rotation conjugates. All budgets count search nodes, never the clock, so two executions write identical bytes.

License: MIT (SPDX-License-Identifier: MIT)
