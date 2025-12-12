import json, sys


def rot_rect(r, S):
    x, y, w, h = r
    return (S - y - h, x, h, w)


def angdiff(a):
    return abs((a + 180) % 360 - 180)


def evaluate(gt_path, sol_path, pos_tol=3, ang_tol=10):
    gt = json.load(open(gt_path))
    try:
        sol = json.load(open(sol_path))
    except (FileNotFoundError, json.JSONDecodeError):
        return {'direct': 0.0, 'neighbor': 0.0, 'perfect': False, 'solved': False}
    G = gt['pieces']
    S = sol['S']
    ids = {}
    for j, p in enumerate(sol['placements']):
        i = min(range(len(G)), key=lambda i: (G[i]['cx'] - p['cx']) ** 2 + (G[i]['cy'] - p['cy']) ** 2)
        if (G[i]['cx'] - p['cx']) ** 2 + (G[i]['cy'] - p['cy']) ** 2 < 36:
            ids[i] = j

    def layout(g):
        L = {}
        for i, j in ids.items():
            p = sol['placements'][j]
            r = (p['x'], p['y'], p['w'], p['h'])
            for _ in range(g):
                r = rot_rect(r, S)
            net = 90 * (p['k'] + g) - p['ang']
            L[i] = (r, angdiff(net - G[i]['angle']) <= ang_tol, net)
        return L

    pairs = []
    for a in range(len(G)):
        for b in range(len(G)):
            A, B = G[a], G[b]
            if B['x'] == A['x'] + A['w'] and min(A['y'] + A['h'], B['y'] + B['h']) > max(A['y'], B['y']):
                pairs.append((a, b))
            if B['y'] == A['y'] + A['h'] and min(A['x'] + A['w'], B['x'] + B['w']) > max(A['x'], B['x']):
                pairs.append((a, b))

    best_d = best_n = 0.0
    for g in range(4):
        L = layout(g)
        d = sum(1 for i, (r, ok, _) in L.items()
                if ok and abs(r[0] - G[i]['x']) <= pos_tol and abs(r[1] - G[i]['y']) <= pos_tol) / len(G)
        nb = 0
        for a, b in pairs:
            if a in L and b in L:
                (ra, oka, na), (rb, okb, nbv) = L[a], L[b]
                dx_t, dy_t = G[b]['x'] - G[a]['x'], G[b]['y'] - G[a]['y']
                if (oka and okb and abs((rb[0] - ra[0]) - dx_t) <= pos_tol and abs((rb[1] - ra[1]) - dy_t) <= pos_tol):
                    nb += 1
        best_d = max(best_d, d)
        best_n = max(best_n, nb / max(1, len(pairs)))
    return {'direct': best_d, 'neighbor': best_n, 'perfect': best_d == 1.0, 'solved': True}


if __name__ == '__main__':
    print(evaluate(sys.argv[1], sys.argv[2]))
