// Shredding and solving, with no drawing. A port of solve_torn.cpp to the browser.
// The solver only ever sees loose pieces (a mask and grey values each). It is never told where they came from.
let PAGE_W, PAGE_H, COLS, ROWS, CW, CH;         // page and piece sizes in pixels
function setPageSize(w, h) {                    // always 108 pieces; narrow pages get fewer, wider strips
  [COLS, ROWS] = w < 740 ? [12, 9] : [18, 6];
  CW = Math.round(w / COLS); CH = Math.round(h / ROWS); PAGE_W = CW * COLS; PAGE_H = CH * ROWS;   // pieces must be whole pixels
}
setPageSize(864, 1152);

function random(seed) {                         // small seeded generator, so a shred can be repeated
  return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function roughLine(n, layers, rnd) {            // a ragged line: smooth noise at several scales, added up
  const out = new Float32Array(n);
  for (const [step, size] of layers) {
    const k = Array.from({ length: Math.ceil(n / step) + 2 }, () => (rnd() + rnd() + rnd() - 1.5) * 2 * size), off = rnd();
    for (let i = 0; i < n; i++) { const u = i / step + off, a = Math.floor(u), f = u - a, s = f * f * (3 - 2 * f); out[i] += k[a] * (1 - s) + k[a + 1] * s; }
  }
  return out;
}
// Blade cuts run down the page, tears run across it. The outer edges of the page stay straight.
function makeCuts(seed) {
  const rnd = random(seed), v = [], t = [];
  for (let c = 0; c <= COLS; c++) v.push(c % COLS ? roughLine(PAGE_H, [[46, 1.9], [13, 1.2], [4, .7]], rnd) : new Float32Array(PAGE_H));
  for (let r = 0; r <= ROWS; r++) t.push(r % ROWS ? roughLine(PAGE_W, [[30, 3.4], [9, 2], [3, .9]], rnd) : new Float32Array(PAGE_W));
  return { v, t };
}
function cutPieces(cuts, grey) {
  const pieces = [], M = 14;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const X = Math.max(0, c * CW - M), Y = Math.max(0, r * CH - M), X2 = Math.min(PAGE_W, (c + 1) * CW + M), Y2 = Math.min(PAGE_H, (r + 1) * CH + M);
    const W = X2 - X, H = Y2 - Y, m = new Uint8Array(W * H); let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = Y; y < Y2; y++) for (let x = X; x < X2; x++)
      if (x + .5 >= c * CW + cuts.v[c][y] && x + .5 < (c + 1) * CW + cuts.v[c + 1][y] && y + .5 >= r * CH + cuts.t[r][x] && y + .5 < (r + 1) * CH + cuts.t[r + 1][x]) {
        m[(y - Y) * W + x - X] = 1; x0 = Math.min(x0, x - X); x1 = Math.max(x1, x - X); y0 = Math.min(y0, y - Y); y1 = Math.max(y1, y - Y);
      }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, mask = new Uint8Array(w * h), g = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { mask[y * w + x] = m[(y + y0) * W + x + x0]; g[y * w + x] = grey[(Y + y0 + y) * PAGE_W + X + x0 + x]; }
    pieces.push({ c, r, x: X + x0, y: Y + y0, w, h, mask, grey: g });
  }
  return pieces;
}

const LEFT = 0, RIGHT = 1, TOP = 2, BOTTOM = 3;
function side({ w, h, mask, grey }, k) {        // where the paper starts along one side, and how dark it is there
  const n = k < 2 ? h : w, m = k < 2 ? w : h, p = new Int16Array(n), g = new Uint8Array(n);
  for (let i = 0; i < n; i++) for (let t = 0; t < m; t++) {
    const q = k === LEFT || k === TOP ? t : m - 1 - t, at = k < 2 ? i * w + q : q * w + i;
    if (mask[at]) { p[i] = q; g[i] = grey[at]; break; }
  }
  // the border of the page is dead straight, so most of its rows share one position; a tear never does that
  const seen = {}; let same = 0; const a = n / 4 | 0;
  for (let i = a; i < n - a; i++) same = Math.max(same, seen[p[i]] = (seen[p[i]] || 0) + 1);
  return { n, p, g, straight: same > .95 * (n - 2 * a) };
}
const SLIDE = 20, tally = new Uint16Array(1024), gap = new Int16Array(400);
function fit(A, B, exact) {                            // slide B along A; best cost, slide, and distance apart
  let best = 1e9, bd = 0, bo = 0;
  if (A.straight || B.straight) return [best, 0, 0];   // the border of the page is not a tear
  const step = !exact && Math.max(A.n, B.n) > 100 ? 2 : 1;
  for (let d = -SLIDE; d <= SLIDE; d++) {
    const lo = Math.max(0, d), hi = Math.min(A.n, B.n + d); let n = 0;
    if (hi - lo < .6 * Math.max(A.n, B.n)) continue;
    for (let i = lo; i < hi; i += step) { const v = A.p[i] + 1 - B.p[i - d]; gap[n++] = v; tally[v + 512]++; }
    let seen = 0, off = -512; while ((seen += tally[off + 512]) <= n / 2) off++;
    let c = 0;
    for (let i = lo, j = 0; j < n; i += step, j++) { tally[gap[j] + 512] = 0; c += Math.min(Math.abs(gap[j] - off), 6) + .02 * Math.min(Math.abs(A.g[i] - B.g[i - d]), 60); }
    c /= n; if (c < best) best = c, bd = d, bo = off;
  }
  return [best, bd, bo];
}
// pause() is awaited now and then, so the page keeps drawing while this works.
async function solve(pieces, pause = async () => {}, progress = () => {}) {
  const N = pieces.length, S = pieces.map(p => [0, 1, 2, 3].map(k => side(p, k)));
  const beside = new Array(N * N), below = new Array(N * N);
  for (let a = 0; a < N; a++) {
    progress(a / N);
    for (let b = 0; b < N; b++) if (a !== b) {
      const [c, d, o] = fit(S[a][RIGHT], S[b][LEFT]); beside[a * N + b] = [c, o, d];
      const [e, f, q] = fit(S[a][BOTTOM], S[b][TOP]); below[a * N + b] = [e, f, q];
      if (b % 12 === 0) await pause();
    }
  }
  let best = null, tried = 0, finished = 0;
  for (const BEAM of [8, 32]) {                 // how many part-built pages to keep; look wider only if nothing finished
  if (best) break;
  tried = 0;
  for (let cols = 2; cols < N; cols++) {
    if (N % cols || cols > 3 * N / cols || N / cols > 3 * cols) continue;
    for (let start = 0; start < N; start++) {
      tried++;
      // Beam search: keep the best few part-built pages at every step, so one close call cannot ruin the build.
      let beam = [{ used: new Uint8Array(N), order: [{ i: start, x: 0, y: 0 }], total: 0 }]; beam[0].used[start] = 1;
      for (let s = 1; s < N && beam.length; s++) {
        const next = [];
        for (const b of beam) {
          const L = s % cols ? b.order[s - 1] : null, U = s >= cols ? b.order[s - cols] : null;
          for (let i = 0; i < N; i++) if (!b.used[i]) {
            // the left border of a page is straight all the way down, so every row must start like the first one
            if (!L && S[i][LEFT].straight !== S[start][LEFT].straight) continue;
            let c = 0, x = 0, y = 0;
            if (U) { const q = below[U.i * N + i]; c = q[0]; x = U.x + q[1]; y = U.y + q[2]; }
            if (L) { const q = beside[L.i * N + i], x2 = L.x + q[1], y2 = L.y + q[2];
              c = U ? (c + q[0]) / 2 + .25 * Math.min(Math.abs(x2 - x) + Math.abs(y2 - y), 20) : q[0]; x = x2; y = y2; }
            if (c > 1e8) continue;              // a straight border can never sit against a tear
            const total = b.total + c;
            if (next.length < BEAM || total < next[next.length - 1].total) {
              next.push({ b, i, x, y, total }); next.sort((p, q) => p.total - q.total); next.length = Math.min(next.length, BEAM);
            }
          }
        }
        beam = next.map(n => { const used = n.b.used.slice(); used[n.i] = 1; return { used, order: [...n.b.order, { i: n.i, x: n.x, y: n.y }], total: n.total }; });
        await pause();
      }
      if (beam.length) { finished++; if (!best || beam[0].total < best.total) best = { ...beam[0], cols }; }
      await pause();
    }
  }
  }
  if (best) {                                   // same pieces, exact places: re-measure each join at full resolution
    const o = best.order, cols = best.cols;
    o.forEach((q, s) => {
      const at = [];
      if (s % cols) { const L = o[s - 1], [, d, g] = fit(S[L.i][RIGHT], S[q.i][LEFT], true); at.push([L.x + g, L.y + d]); }
      if (s >= cols) { const U = o[s - cols], [, d, g] = fit(S[U.i][BOTTOM], S[q.i][TOP], true); at.push([U.x + d, U.y + g]); }
      if (at.length) { q.x = Math.round(at.reduce((n, a) => n + a[0], 0) / at.length); q.y = Math.round(at.reduce((n, a) => n + a[1], 0) / at.length); }
    });
  }
  return { order: best && best.order, tried, finished };
}
// Run as a Web Worker, this file solves on its own thread, so drawing the scene never holds it up.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = async e => {
  const t = performance.now(); let last = -1;
  const r = await solve(e.data, undefined, p => { p = Math.floor(p * 20) * 5; if (p !== last) postMessage({ progress: last = p }); });
  postMessage({ ...r, ms: performance.now() - t });
};
if (typeof module !== 'undefined') module.exports = { makeCuts, cutPieces, solve, random, setPageSize, size: () => [PAGE_W, PAGE_H] };
