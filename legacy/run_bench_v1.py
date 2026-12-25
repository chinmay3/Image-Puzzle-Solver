import csv, json, os, re, subprocess, sys, time
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
from evaluate import evaluate

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PZ = os.path.join(ROOT, 'bench', 'puzzles')
SOL = os.path.join(ROOT, 'bench', 'solutions')
IMAGES = {'irises': 'data/day1/test1.png', 'venice': 'data/day2/test1.png', 'sunflowers': 'data/day3/test2.png'}
NS = [16, 36, 64, 100]
CUTS = ['grid', 'strips']
MOTIONS = ['translate', 'rotate']
NCPU = os.cpu_count()


def run(cmd):
    return subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)


def solve_time(stdout):
    m = re.search(r'solve ([\d.]+)s', stdout)
    return float(m.group(1)) if m else None


def main():
    os.makedirs(PZ, exist_ok=True); os.makedirs(SOL, exist_ok=True)
    rows = []
    for img_name, img in IMAGES.items():
        for n in NS:
            for cut in CUTS:
                for motion in MOTIONS:
                    name = f'{img_name}_{cut}_{motion}_{n}'
                    pz, sol = os.path.join(PZ, name), os.path.join(SOL, name)
                    if not os.path.exists(pz + '.rgb'):
                        r = run([sys.executable, 'tools/gen_puzzle.py', '--image', img, '--out', pz, '--n', str(n),
                                 '--cut', cut, '--motion', motion, '--seed', str(n)])
                        if r.returncode:
                            print('GEN FAIL', name, r.stderr[-200:]); continue
                    r = run(['./solve', pz + '.rgb', sol, '--' + motion, '--noanim', '--threads', str(NCPU)])
                    ev = evaluate(pz + '_gt.json', sol + '.json')
                    t = solve_time(r.stdout)
                    rows.append(dict(name=name, image=img_name, n=n, cut=cut, motion=motion, sec=t, **ev))
                    print(f"{name:32s} direct {ev['direct']:.2f} neighbor {ev['neighbor']:.2f} {t}s", flush=True)

    with open(os.path.join(ROOT, 'bench', 'results.csv'), 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)

    speed = []
    for n in NS:
        pz = os.path.join(PZ, f'irises_grid_rotate_{n}')
        tb = solve_time(run(['./solve_baseline', pz + '.rgb', '/tmp/bench_base', 'rotate']).stdout) if os.path.exists('solve_baseline') or True else None
        per_t = {}
        for T in [1, 2, 4, 8, NCPU]:
            per_t[T] = min(solve_time(run(['./solve', pz + '.rgb', '/tmp/bench_opt', '--rotate', '--noanim', '--threads', str(T)]).stdout) for _ in range(2))
        speed.append((n, tb, per_t))
        print('speed', n, tb, per_t, flush=True)

    out = ['# Benchmark results', '', f'{len(rows)} generated puzzles, 3 images x {NS} pieces x {CUTS} x {MOTIONS}; '
           f'solver run with {NCPU} threads.', '',
           '## Accuracy (mean over 3 images)', '', '| pieces | cut | motion | direct | neighbor | perfect | solve s |',
           '|---|---|---|---|---|---|---|']
    g = defaultdict(list)
    for r in rows: g[(r['n'], r['cut'], r['motion'])].append(r)
    for (n, c, m), rs in sorted(g.items()):
        out.append(f"| {n} | {c} | {m} | {sum(r['direct'] for r in rs) / len(rs):.1%} | "
                   f"{sum(r['neighbor'] for r in rs) / len(rs):.1%} | {sum(r['perfect'] for r in rs)}/{len(rs)} | "
                   f"{max(r['sec'] or 0 for r in rs):.2f} max |")
    tot = len(rows)
    out += ['', f"**Overall:** perfect {sum(r['perfect'] for r in rows)}/{tot}, "
                f"mean direct {sum(r['direct'] for r in rows) / tot:.1%}, mean neighbor {sum(r['neighbor'] for r in rows) / tot:.1%}", '',
            '## Speed (irises, grid, rotate)', '', '| pieces | baseline 1T | optimized 1T | ' + ' | '.join(f'{T}T' for T in [2, 4, 8, NCPU]) + ' | total speedup |',
            '|---|---|---|' + '---|' * 4 + '---|']
    for n, tb, pt in speed:
        out.append(f"| {n} | {tb:.3f}s | {pt[1]:.3f}s | " + ' | '.join(f'{pt[T]:.3f}s' for T in [2, 4, 8, NCPU]) +
                   f" | {tb / pt[NCPU]:.1f}x |")
    open(os.path.join(ROOT, 'bench', 'RESULTS.md'), 'w').write('\n'.join(out) + '\n')
    print('\n'.join(out))


if __name__ == '__main__':
    main()
