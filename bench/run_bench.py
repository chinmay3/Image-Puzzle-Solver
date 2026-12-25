"""Runs the solver on 240 puzzles and writes bench/RESULTS.md and bench/results.csv.      python3 bench/run_bench.py

original: the first 48 puzzles in bench/puzzles (3 pictures). The solver was developed on these. Gap closing was added after looking at the misses in set a.
set a, b: 96 puzzles each, from all 6 pictures in data/. They are generated the same way every time, from fixed seeds.
"""
import csv, json, os, platform, subprocess, sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); GEN = os.path.join(HERE, 'generated')
sys.path.insert(0, HERE)
from evaluate import evaluate

PICTURES = {'irises': 'day1/test1', 'venice': 'day2/test1', 'sunflowers': 'day3/test2', 'portrait': 'day1/test2', 'bench': 'day2/test2', 'bedroom': 'day3/test1'}
SIZES, CUTS, MOTIONS = (16, 36, 64, 100), ('grid', 'strips'), ('translate', 'rotate')
NAMES = {('grid', 'translate'): 'Equal, straight', ('strips', 'translate'): 'Uneven, straight', ('grid', 'rotate'): 'Equal, tilted', ('strips', 'rotate'): 'Uneven, tilted'}


def puzzles():
    for p in ('irises', 'venice', 'sunflowers'):
        for n in SIZES:
            for c in CUTS:
                for m in MOTIONS: yield 'original', p, c, m, n, os.path.join(HERE, 'puzzles', f'{p}_{c}_{m}_{n}')
    for name, seed in (('set a', 5000), ('set b', 9000)):
        folder = os.path.join(GEN, name.replace(' ', '_')); os.makedirs(folder, exist_ok=True)
        for p, image in PICTURES.items():
            for n in SIZES:
                for c in CUTS:
                    for m in MOTIONS:
                        seed += 1; out = os.path.join(folder, f'{p}_{c}_{m}_{n}')
                        if not os.path.exists(out + '_gt.json'):
                            subprocess.run([sys.executable, os.path.join(ROOT, 'tools/gen_puzzle.py'), '--image', os.path.join(ROOT, 'data', image + '.png'), '--out', out,
                                            '--n', str(n), '--cut', c, '--motion', m, '--seed', str(seed)], check=True)
                        yield name, p, c, m, n, out


def main():
    rows = []; os.makedirs(GEN, exist_ok=True); answer = os.path.join(GEN, 'answer')
    for which, p, c, m, n, path in puzzles():
        best = None
        for _ in range(3):                                  # the fastest of three runs, so other programs do not get in the way
            subprocess.run([os.path.join(ROOT, 'solve'), path + '.rgb', answer, '--' + m, '--json-only'], check=True, capture_output=True)
            a = json.load(open(answer + '.json')); best = a['solve_sec'] if best is None else min(best, a['solve_sec'])
        e = evaluate(path + '_gt.json', answer + '.json')
        rows.append(dict(set=which, picture=p, cut=c, motion=m, pieces=n, perfect=int(e['perfect']), neighbours=round(e['neighbor'], 4), ms=round(best * 1000, 2)))
        print(f"\r{len(rows):3d} of 240   {which:8s} {p:10s} {NAMES[c, m]:16s} {n:3d} pieces   {best * 1000:6.1f} ms   {'solved' if e['perfect'] else 'missed'}   ", end='', flush=True)
    print()
    with open(os.path.join(HERE, 'results.csv'), 'w', newline='') as f:
        w = csv.DictWriter(f, rows[0].keys()); w.writeheader(); w.writerows(rows)
    sets = ('original', 'set a', 'set b')
    def count(rs): return f"{sum(r['perfect'] for r in rs)} of {len(rs)}"
    out = ['# Benchmark', '', f"**{count(rows)} puzzles solved perfectly.** {100 * sum(r['neighbours'] for r in rows) / len(rows):.1f}% of neighbouring pieces are correct. "
           f"Average time: {sum(r['ms'] for r in rows) / len(rows):.1f} ms ({platform.system()} {platform.machine()}, {os.cpu_count()} cores).", '',
           'Perfect means that every piece is within 3 pixels of its true place. The solver was developed on the original 48. Gap closing was added after looking at the misses in set a. Set b was cut afterwards.', '',
           '| Type | ' + ' | '.join(s.capitalize() for s in sets) + ' | Total | Average time |', '|---|' + '---|' * 5]
    for k, name in NAMES.items():
        rs = [r for r in rows if (r['cut'], r['motion']) == k]
        out.append(f"| {name} | " + ' | '.join(count([r for r in rs if r['set'] == s]) for s in sets) + f" | {count(rs)} | {sum(r['ms'] for r in rs) / len(rs):.1f} ms |")
    out += ['', '| Pieces | Solved | Average time | Slowest |', '|---|---|---|---|']
    for n in SIZES: rs = [r for r in rows if r['pieces'] == n]; out.append(f"| {n} | {count(rs)} | {sum(r['ms'] for r in rs) / len(rs):.1f} ms | {max(r['ms'] for r in rs):.0f} ms |")
    out += ['', '## Missed', '', '| Set | Picture | Type | Pieces | Correct neighbours |', '|---|---|---|---|---|']
    out += [f"| {r['set']} | {r['picture']} | {NAMES[r['cut'], r['motion']]} | {r['pieces']} | {100 * r['neighbours']:.0f}% |" for r in rows if not r['perfect']]
    open(os.path.join(HERE, 'RESULTS.md'), 'w').write('\n'.join(out) + '\n'); print('\n'.join(out))


if __name__ == '__main__':
    main()
