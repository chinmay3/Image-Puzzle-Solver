# Benchmark results

48 generated puzzles, 3 images x [16, 36, 64, 100] pieces x ['grid', 'strips'] x ['translate', 'rotate']; solver run with 11 threads.

## Accuracy (mean over 3 images)

| pieces | cut | motion | direct | neighbor | perfect | solve s |
|---|---|---|---|---|---|---|
| 16 | grid | rotate | 66.7% | 94.4% | 2/3 | 0.03 max |
| 16 | grid | translate | 100.0% | 100.0% | 3/3 | 0.04 max |
| 16 | strips | rotate | 100.0% | 100.0% | 3/3 | 0.01 max |
| 16 | strips | translate | 100.0% | 100.0% | 3/3 | 0.01 max |
| 36 | grid | rotate | 22.2% | 55.6% | 0/3 | 0.09 max |
| 36 | grid | translate | 98.1% | 97.8% | 2/3 | 0.02 max |
| 36 | strips | rotate | 33.3% | 33.3% | 1/3 | 0.03 max |
| 36 | strips | translate | 100.0% | 100.0% | 3/3 | 0.01 max |
| 64 | grid | rotate | 10.4% | 23.2% | 0/3 | 0.30 max |
| 64 | grid | translate | 100.0% | 100.0% | 3/3 | 0.04 max |
| 64 | strips | rotate | 0.0% | 0.0% | 0/3 | 0.05 max |
| 64 | strips | translate | 100.0% | 100.0% | 3/3 | 0.03 max |
| 100 | grid | rotate | 16.3% | 19.8% | 0/3 | 0.89 max |
| 100 | grid | translate | 62.7% | 93.3% | 1/3 | 0.08 max |
| 100 | strips | rotate | 0.0% | 0.0% | 0/3 | 0.11 max |
| 100 | strips | translate | 33.3% | 62.8% | 1/3 | 0.03 max |

**Overall:** perfect 25/48, mean direct 58.9%, mean neighbor 67.5%

## Speed (irises, grid, rotate)

| pieces | baseline 1T | optimized 1T | 2T | 4T | 8T | 11T | total speedup |
|---|---|---|---|---|---|---|---|
| 16 | 0.885s | 0.103s | 0.057s | 0.037s | 0.028s | 0.027s | 32.8x |
| 36 | 4.280s | 0.467s | 0.239s | 0.133s | 0.096s | 0.088s | 48.6x |
| 64 | 13.969s | 1.889s | 0.929s | 0.536s | 0.418s | 0.362s | 38.6x |
| 100 | 32.711s | 5.719s | 2.894s | 1.520s | 1.211s | 0.969s | 33.8x |
