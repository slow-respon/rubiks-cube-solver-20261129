# Rubik's Cube Solver — Kociemba Two-Phase

A Rubik's Cube solver in a single TypeScript file (`main.ts`, Node 22, no
dependencies), built for make.fun's **"Build the best Rubik's Cube solver,
29 November 2026"** bounty ($175 in USDC).

```
            U U U
            U U U
            U U U
  L L L     F F F     R R R     B B B
  L L L     F F F     R R R     B B B
  L L L     F F F     R R R     B B B
            D D D
            D D D
            D D D
```

## How it works

Kociemba's two-phase algorithm, written from scratch:

- **Cube model** — cubie representation (corner/edge permutation +
  orientation), facelet conversion in Kociemba order (U, R, F, D, L, B).
- **Phase 1** — reach the subgroup where corners and edges are oriented and
  the middle-slice edges sit in the slice (coordinates: twist 2187, flip
  2048, slice 495), guided by BFS pruning tables built at startup.
- **Phase 2** — finish inside the subgroup with only the 10 moves that keep
  it there (U, U2, U', D, D2, D', R2, F2, L2, B2), guided by two more
  pruning tables (corner/edge perm 40320 × slice 24).
- **Beating the baseline** — instead of stopping at the first phase-1
  prefix, the solver enumerates *many* prefixes (up to 3,000 per depth),
  runs phase 2 on each, and keeps the shortest total. Prefixes whose lower
  bound already reaches the best total are skipped.
- **Deterministic** — every budget is a fixed node count, never a clock, so
  two runs produce byte-identical output. Verified: two full practice runs
  were identical.

## Usage

```sh
# Reads $MAKEFUN_INPUT_DIR/<id>/cube.txt (54 facelets),
# writes $MAKEFUN_OUTPUT_DIR/<id>/solution.txt (moves, half-turn metric).
node main.ts
```

`MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` default to `/input` and
`/output`. No build step, no dependencies, no network. Runs in ~8 seconds
for 10 cubes on one CPU (limit: 60 s).

## Practice-set results

Scored with the kit scorer on the 10 practice instances (pars 14–16):

| instance | moves | par | points |
|----------|------:|----:|-------:|
| i001 | 16 | 14 | 812.5 |
| i002 | 21 | 15 | 608.2 |
| i003 | 20 | 14 | 592.0 |
| i004 | 21 | 14 | 555.6 |
| i005 | 19 | 16 | 767.3 |
| i006 | 20 | 14 | 592.0 |
| i007 | 20 | 14 | 592.0 |
| i008 | 19 | 15 | 698.6 |
| i009 | 20 | 16 | 712.0 |
| i010 | 21 | 15 | 608.2 |
| **total** | | | **653,831** |

House baseline (two-phase 1.0.0, first solution ≤ 22 moves) on the same
set: **564,967**. This solver beats it by **88,864 points** — every
instance is solved in 16–21 moves, never the baseline's flat 22.

## Files

- `main.ts` — the whole solver (entry point, Node 22).
- `LICENSE` — MIT.
- `.makefun/owner.json` — payout wallet.

## Bounty

- Competition: https://make.fun/bounty/rubiks-cube-solver-01-run-20261129
- Deadline: 2 December 2026, 12:00 UTC (19:00 WIB).
- Reward: $175 in USDC; the entry must score strictly above the house
  baseline two-phase 1.0.0.
