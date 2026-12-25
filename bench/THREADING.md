# Our threading against OpenMP

48 puzzles, best of 7 runs each, on Linux x86_64 with 2 cores. Average time per puzzle. Same answers from both: yes.

| Threads | Ours (std::thread + atomic counter) | OpenMP (schedule(dynamic)) |
|---|---|---|
| 1 | 17.8 ms (1.00x) | 17.8 ms (1.00x) |
| 2 | 13.1 ms (1.36x) | 12.4 ms (1.43x) |
