# Image puzzle solver

Puts a cut-up picture back together. It works from the colours along the edges of the pieces, and never sees the original.

Pieces may be tilted, may have different sizes, and the page can be any rectangle. 100 pieces take about 30 ms.

**229 of 240 benchmark puzzles are solved perfectly.** See [bench/RESULTS.md](bench/RESULTS.md).

## Run it

You need a C++17 compiler and ffmpeg.

```bash
make
./solve data/day1/test_irregular/test_irregular_rotate.png out/result --rotate --video
```

This writes `result_solved.png`, `result.json` (where every piece goes) and, with `--video`, `result.mp4`.

| Option | What it does |
|---|---|
| `--rotate` | Pieces may be tilted or turned |
| `--slide N` | Strips may be up to N pixels out of line (experimental) |
| `--threads N` | Default: up to 4, which was fastest on an M3 Pro |
| `--video` | Also save a video of the pieces flying into place |

`make compare` builds the solver a second time with OpenMP and times both ways of threading. See [bench/THREADING.md](bench/THREADING.md).

`make test` runs quick checks and `make bench` runs the full benchmark. Both need Python with numpy and opencv-python.

## How it works

1. **Cut out** every piece from the black background and straighten it. Only the piece's own pixels are mixed, so its edges stay true.
2. **Score** every pair of sides once: is the colour jump across the join normal for both pieces? (MGC, from Gallagher 2012.)
3. **Rank** the matches by how sure they are: best score / 2nd best score.
4. **Join** the surest first, skipping anything that overlaps or outgrows the page. This is Kruskal's algorithm with extra rules.
5. **Merge** the groups that are left, judging each join by everything that would touch.
6. **Close gaps** and place any leftover pieces.

The main pass is O(n² log n). Cutting, scoring and merging use threads, and scoring compares 4 or 8 pixels per instruction (SIMD).

## Limits

- The background must be black (brightness 10 or less), pieces must not touch, and none may be missing.
- Edges must be cut straight. The [website](https://unshred.chinmaykhanna.com) has a separate solver for torn edges.
- Pictures whose left and right borders look alike can come out wrapped around.
- Mostly white pages give too few clues.

## What is where

| Path | |
|---|---|
| `solver.h` | The whole solver, in one header with no global state |
| `solve.cpp` | The command line |
| `bench/` | Puzzles, benchmark and results |
| `tools/gen_puzzle.py` | Cuts a picture into a puzzle |
| `tests/` | Quick checks |
| `experiments/jigsaw/` | Solves a blank 144-piece jigsaw by shape alone |
| `legacy/` | The first version of the solver and its results |

## In the browser

`make web` compiles the same solver to WebAssembly with [Emscripten](https://emscripten.org) (`web.cpp` is the entry point). It makes `web/puzzle.js` and `web/puzzle.wasm`, which [unshred.chinmaykhanna.com](https://unshred.chinmaykhanna.com) uses for uploaded sheets of straight-cut pieces. It runs on one thread there.
