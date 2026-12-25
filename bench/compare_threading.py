"""Times our own threading (std::thread and an atomic counter) against OpenMP on the same 48 puzzles.   make compare
Checks that both give the same answer. Every time is the best of 7 runs, averaged over the puzzles."""
import glob, json, os, platform, subprocess, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUZZLES = sorted(glob.glob(os.path.join(ROOT, 'bench/puzzles/*.rgb')))
RUNS, CORES = 7, os.cpu_count()
COUNTS = [1] + [t for t in (2, 4, 6, 8) if t <= CORES]


def run(program, puzzle, threads, out):
    subprocess.run([os.path.join(ROOT, program), puzzle, out, '--threads', str(threads), '--json-only'], check=True, capture_output=True)
    r = json.load(open(out + '.json'))
    return r['solve_sec'] * 1000, r['placements']


with tempfile.TemporaryDirectory() as tmp:
    out, rows, same = os.path.join(tmp, 'o'), [], True
    for threads in COUNTS:
        total = {'solve': 0, 'solve_openmp': 0}
        for p in PUZZLES:
            best, answers = {k: 1e9 for k in total}, []
            for _ in range(RUNS):                       # take turns, so a busy moment hits both
                for k in total:
                    ms, answer = run(k, p, threads, out)
                    best[k] = min(best[k], ms)
                    answers.append(answer)
            same &= all(a == answers[0] for a in answers)
            for k in total:
                total[k] += best[k] / len(PUZZLES)
        rows.append((threads, total['solve'], total['solve_openmp']))
        print(f"{threads} threads: ours {total['solve']:.2f} ms, OpenMP {total['solve_openmp']:.2f} ms", flush=True)

text = f"""# Our threading against OpenMP

{len(PUZZLES)} puzzles, best of {RUNS} runs each, on {platform.system()} {platform.machine()} with {CORES} cores. Average time per puzzle. Same answers from both: {'yes' if same else 'NO'}.

| Threads | Ours (std::thread + atomic counter) | OpenMP (schedule(dynamic)) |
|---|---|---|
""" + '\n'.join(f'| {t} | {a:.1f} ms ({rows[0][1] / a:.2f}x) | {b:.1f} ms ({rows[0][2] / b:.2f}x) |' for t, a, b in rows) + '\n'
open(os.path.join(ROOT, 'bench/THREADING.md'), 'w').write(text)
print(text)
