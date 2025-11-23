import argparse, json, math
import numpy as np, cv2


def partition(rng, total, m, alpha, minfrac):
    mn = int(total / m * minfrac)
    w = rng.dirichlet([alpha] * m)
    parts = [mn + int(v * (total - m * mn)) for v in w]
    for i in range(total - sum(parts)):
        parts[i % m] += 1
    return parts


def cut(rng, S, n, kind):
    if kind == 'grid':
        k = int(round(math.sqrt(n)))
        p = S // k
        return k * p, [(c * p, r * p, p, p) for r in range(k) for c in range(k)]
    rows = max(2, int(round(math.sqrt(n) / 1.25)))
    counts = [n // rows + (1 if i < n % rows else 0) for i in range(rows)]
    rng.shuffle(counts)
    rects, y = [], 0
    for h, cnt in zip(partition(rng, S, rows, 8, 0.6), counts):
        x = 0
        for w in partition(rng, S, cnt, 4, 0.5):
            rects.append((x, y, w, h)); x += w
        y += h
    return S, rects


def scatter(rng, img, rects, motion, W=800, H=800, gap=3, tries=20000):
    canvas = np.zeros((H, W, 3), np.float32)
    occ = np.zeros((H, W), bool)
    poses = [None] * len(rects)
    for idx in sorted(range(len(rects)), key=lambda i: -rects[i][2] * rects[i][3]):
        x, y, w, h = rects[idx]
        P = img[y:y + h, x:x + w].astype(np.float32)
        a = float(rng.uniform(-25, 25)) if motion == 'rotate' else 0.0
        B = int(math.ceil(math.hypot(w, h))) + 2 * gap + 4
        lc = (B // 2 + (w % 2) / 2, B // 2 + (h % 2) / 2)
        M = cv2.getRotationMatrix2D((w / 2, h / 2), a, 1.0)
        M[0, 2] += lc[0] - w / 2; M[1, 2] += lc[1] - h / 2
        Lp = cv2.warpAffine(P, M, (B, B), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        La = cv2.warpAffine(np.ones((h, w), np.float32), M, (B, B), flags=cv2.INTER_LINEAR)
        mask = La > 0.5
        Lp = Lp * mask[:, :, None]
        dil = cv2.dilate(mask.astype(np.uint8), np.ones((2 * gap + 1, 2 * gap + 1), np.uint8)) > 0
        for _ in range(tries):
            ox, oy = int(rng.integers(0, W - B)), int(rng.integers(0, H - B))
            if not (occ[oy:oy + B, ox:ox + B] & dil).any():
                break
        else:
            raise RuntimeError('could not place piece')
        canvas[oy:oy + B, ox:ox + B] += Lp
        occ[oy:oy + B, ox:ox + B] |= mask
        poses[idx] = (ox + lc[0], oy + lc[1], a)
    return np.clip(canvas, 0, 255).astype(np.uint8), poses


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--image', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--n', type=int, default=16)
    ap.add_argument('--cut', choices=['grid', 'strips'], default='grid')
    ap.add_argument('--motion', choices=['translate', 'rotate'], default='translate')
    ap.add_argument('--seed', type=int, default=0)
    ap.add_argument('--S', type=int, default=400)
    a = ap.parse_args()
    rng = np.random.default_rng(a.seed)
    S, rects = cut(rng, a.S, a.n, a.cut)
    img = cv2.resize(cv2.imread(a.image), (S, S), interpolation=cv2.INTER_AREA)
    canvas, poses = scatter(rng, img, rects, a.motion)
    canvas[:, :, ::-1].transpose(2, 0, 1).tofile(a.out + '.rgb')
    cv2.imwrite(a.out + '_gt.png', img)
    json.dump({'S': S, 'n': len(rects), 'cut': a.cut, 'motion': a.motion, 'seed': a.seed, 'image': a.image,
               'pieces': [{'x': r[0], 'y': r[1], 'w': r[2], 'h': r[3], 'cx': p[0], 'cy': p[1], 'angle': p[2]}
                          for r, p in zip(rects, poses)]},
              open(a.out + '_gt.json', 'w'))


if __name__ == '__main__':
    main()
