"""Quick checks, about ten seconds.      python3 tests/test_solver.py"""
import json, math, os, subprocess, sys, tempfile
import cv2, numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(ROOT, 'bench'))
from evaluate import evaluate
TMP = tempfile.mkdtemp(); failed = 0


def solve(path, *options):
    out = os.path.join(TMP, 'answer'); subprocess.run([os.path.join(ROOT, 'solve'), path, out, '--json-only', *options], check=True, capture_output=True); return json.load(open(out + '.json')), out + '.json'


def check(name, ok):
    global failed; failed += not ok; print(('ok    ' if ok else 'FAILED'), name)


def page(width, height, cols, rows, seed):
    """Cuts a picture into equal upright pieces and lays them out, shuffled, on black."""
    img = cv2.resize(cv2.imread(os.path.join(ROOT, 'data/day1/test2.png')), (width, height), interpolation=cv2.INTER_AREA); w, h = width // cols, height // rows; n = cols * rows; per = math.ceil(math.sqrt(n * h / w))
    sheet = np.zeros(((h + 12) * math.ceil(n / per) + 12, (w + 12) * per + 12, 3), np.uint8); truth = []
    for slot, i in enumerate(np.random.default_rng(seed).permutation(n)):
        r, c = divmod(int(i), cols); x, y = 12 + (w + 12) * (slot % per), 12 + (h + 12) * (slot // per); sheet[y:y + h, x:x + w] = np.maximum(img[r * h:(r + 1) * h, c * w:(c + 1) * w], 14); truth.append((x + w / 2 - .5, y + h / 2 - .5, c * w, r * h))
    path = os.path.join(TMP, 'page.png'); cv2.imwrite(path, sheet); return path, truth


def right(answer, truth):
    return len(answer['placements']) == len(truth) and all(abs(p['x'] - t[2]) <= 3 and abs(p['y'] - t[3]) <= 3 for p in answer['placements'] for t in [min(truth, key=lambda t: abs(t[0] - p['cx']) + abs(t[1] - p['cy']))])


for name in ('irises_grid_translate_100', 'venice_grid_rotate_100', 'sunflowers_strips_translate_64', 'venice_strips_rotate_64'):
    base = os.path.join(ROOT, 'bench/puzzles', name); check(name, evaluate(base + '_gt.json', solve(base + '.rgb')[1])['perfect'])
base = os.path.join(ROOT, 'bench/puzzles/venice_strips_rotate_100.rgb'); one = solve(base, '--threads', '1')[0]['placements']
check('any number of threads gives the same answer', all(solve(base, '--threads', str(t))[0]['placements'] == one for t in (2, 4, 8)))
for w, h, c, r in ((900, 600, 9, 6), (600, 900, 4, 9), (1012, 1000, 22, 1), (900, 900, 15, 15)):
    path, truth = page(w, h, c, r, 1); check(f'{w} x {h} page in {c * r} pieces', right(solve(path)[0], truth))
blank = os.path.join(TMP, 'blank.png'); cv2.imwrite(blank, np.zeros((50, 50, 3), np.uint8))
check('an empty picture is an error, not a crash', subprocess.run([os.path.join(ROOT, 'solve'), blank, os.path.join(TMP, 'x')], capture_output=True).returncode == 1)
print('all passed' if not failed else f'{failed} failed'); sys.exit(failed > 0)
