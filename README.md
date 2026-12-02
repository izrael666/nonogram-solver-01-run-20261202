# Nonogram Solver

[![Competition](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Rank](https://make.fun/badge/nonogram-solver-01-run-20261202/izrael666/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Reward](https://make.fun/badge/nonogram-solver-01-run-20261202/izrael666/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

One Node program (`main.ts`, no dependencies) that answers every nonogram in
a set: it reads each `puzzle.txt` under the input directory and writes a
`solution.txt` grid of `#` and `.` cells per instance.

## How it solves

- **Exact line deduction.** For each row and column, a boundary dynamic
  program over the clue's blocks decides which cells every completion of
  that line agrees on, and detects lines with no completion at all.
- **Propagation.** Forced cells feed the perpendicular lines until a fixed
  point is reached.
- **Search.** Cells line deduction leaves open are branched on depth-first,
  most-constrained cell first, trying the value the remaining clue totals
  lean toward, with propagation at every node.
- **Deterministic budget.** Search is capped by node count per puzzle size,
  never by the clock, so two runs on the same set write identical bytes and
  the whole set stays inside the time wall.

## Run locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
