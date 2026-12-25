# Benchmark

**229 of 240 puzzles solved perfectly.** 99.1% of neighbouring pieces are correct. Average time: 16.8 ms (Linux x86_64, 2 cores).

Perfect means that every piece is within 3 pixels of its true place. The solver was developed on the original 48. Gap closing was added after looking at the misses in set a. Set b was cut afterwards.

| Type | Original | Set a | Set b | Total | Average time |
|---|---|---|---|---|---|
| Equal, straight | 12 of 12 | 23 of 24 | 23 of 24 | 58 of 60 | 10.2 ms |
| Uneven, straight | 12 of 12 | 23 of 24 | 22 of 24 | 57 of 60 | 13.0 ms |
| Equal, tilted | 12 of 12 | 23 of 24 | 23 of 24 | 58 of 60 | 14.2 ms |
| Uneven, tilted | 12 of 12 | 21 of 24 | 23 of 24 | 56 of 60 | 29.8 ms |

| Pieces | Solved | Average time | Slowest |
|---|---|---|---|
| 16 | 60 of 60 | 8.9 ms | 12 ms |
| 36 | 58 of 60 | 10.3 ms | 16 ms |
| 64 | 58 of 60 | 15.5 ms | 97 ms |
| 100 | 53 of 60 | 32.6 ms | 282 ms |

## Missed

| Set | Picture | Type | Pieces | Correct neighbours |
|---|---|---|---|---|
| set a | venice | Uneven, tilted | 100 | 70% |
| set a | bench | Uneven, straight | 36 | 74% |
| set a | bench | Uneven, tilted | 64 | 87% |
| set a | bench | Equal, straight | 100 | 89% |
| set a | bench | Equal, tilted | 100 | 91% |
| set a | bench | Uneven, tilted | 100 | 76% |
| set b | venice | Uneven, straight | 36 | 85% |
| set b | bench | Uneven, tilted | 64 | 58% |
| set b | bench | Equal, straight | 100 | 89% |
| set b | bench | Equal, tilted | 100 | 85% |
| set b | bench | Uneven, straight | 100 | 76% |
