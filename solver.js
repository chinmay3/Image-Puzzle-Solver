// Shredding and solving, with no drawing. A port of solve_torn.cpp to the browser.
// The solver only ever sees loose pieces (a mask and grey values each). It is never told where they came from.
let PAGE_W, PAGE_H, COLS, ROWS, CW, CH;         // page and piece sizes in pixels
function setPageSize(w, h, straight) {          // always 108 pieces: near-square ones for photos, strips for pages; narrow pages get fewer, wider strips
  [COLS, ROWS] = straight ? w < h ? [9, 12] : [12, 9] : w < 740 ? [12, 9] : [18, 6];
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
function makeCuts(seed, straight) {
  if (straight) return { v: Array.from({ length: COLS + 1 }, () => new Float32Array(PAGE_H)), t: Array.from({ length: ROWS + 1 }, () => new Float32Array(PAGE_W)) };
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
const tally = new Uint16Array(1024), gap = new Int16Array(400);
function fit(A, B, SLIDE, exact) {                            // slide B along A; best cost, slide, and distance apart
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
async function solve(pieces, pause = async () => {}, progress = () => {}, SLIDE = 20) {
  const N = pieces.length, S = pieces.map(p => [0, 1, 2, 3].map(k => side(p, k)));
  const beside = new Array(N * N), below = new Array(N * N);
  for (let a = 0; a < N; a++) {
    progress(a / N);
    for (let b = 0; b < N; b++) if (a !== b) {
      const [c, d, o] = fit(S[a][RIGHT], S[b][LEFT], SLIDE); beside[a * N + b] = [c, o, d];
      const [e, f, q] = fit(S[a][BOTTOM], S[b][TOP], SLIDE); below[a * N + b] = [e, f, q];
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
      if (s % cols) { const L = o[s - 1], [, d, g] = fit(S[L.i][RIGHT], S[q.i][LEFT], SLIDE, true); at.push([L.x + g, L.y + d]); }
      if (s >= cols) { const U = o[s - cols], [, d, g] = fit(S[U.i][BOTTOM], S[q.i][TOP], SLIDE, true); at.push([U.x + d, U.y + g]); }
      if (at.length) { q.x = Math.round(at.reduce((n, a) => n + a[0], 0) / at.length); q.y = Math.round(at.reduce((n, a) => n + a[1], 0) / at.length); }
    });
  }
  return { order: best && best.order, tried, finished };
}
// ---------- a sheet of loose pieces on black: made here for download, and read back from an upload
const DARK = 14, INK = 30;                      // background is below DARK; printed black is lifted to INK so it never vanishes into it
function sheetOf(pieces, big, bigW) {           // big: grey values of the page at twice the size. Pieces go down in the order given.
  const cw = Math.max(...pieces.map(p => p.w)) + 14, ch = Math.max(...pieces.map(p => p.h)) + 14, cols = Math.round(Math.sqrt(pieces.length * ch / cw)), rows = Math.ceil(pieces.length / cols);
  const W = (cols * cw + 14) * 2, H = (rows * ch + 14) * 2, out = new Uint8ClampedArray(W * H * 4); for (let i = 3; i < out.length; i += 4) out[i] = 255;
  pieces.forEach((p, i) => {
    const X = 14 + (i % cols) * cw + (cw - 14 - p.w >> 1), Y = 14 + (i / cols | 0) * ch + (ch - 14 - p.h >> 1);
    for (let y = 0; y < p.h * 2; y++) for (let x = 0; x < p.w * 2; x++) if (p.mask[(y >> 1) * p.w + (x >> 1)]) {
      const o = ((Y * 2 + y) * W + X * 2 + x) * 4; out[o] = out[o + 1] = out[o + 2] = Math.max(INK, big[(p.y * 2 + y) * bigW + p.x * 2 + x]);
    }
  });
  return { W, H, data: out };
}
// The same for straight-cut pieces in colour, each lying at its own tilt. print: rgba values, at density times the size of the pieces. at: sheet pixels per page pixel.
// Edges are left hard: a soft edge would mix in the black background, and the solver matches by edge colour.
function tiltedSheet(pieces, print, printW, at, density = 2) {
  const cell = Math.ceil(Math.max(...pieces.map(p => { const t = p.tilt * Math.PI / 180; const c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t)); return Math.max(p.w * c + p.h * s, p.h * c + p.w * s); })) * at) + 10;
  const cols = Math.ceil(Math.sqrt(pieces.length)), W = cols * cell, H = Math.ceil(pieces.length / cols) * cell, out = new Uint8ClampedArray(W * H * 4), first = []; for (let i = 3; i < out.length; i += 4) out[i] = 255;
  pieces.forEach((p, i) => {
    const X = (i % cols) * cell, Y = (i / cols | 0) * cell, c = Math.cos(p.tilt * Math.PI / 180), s = Math.sin(p.tilt * Math.PI / 180), k = density / at, x0 = p.x * density, y0 = p.y * density, w = p.w * density, h = p.h * density;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const dx = (x + .5 - cell / 2) * k, dy = (y + .5 - cell / 2) * k, u = dx * c + dy * s + w / 2, v = -dx * s + dy * c + h / 2; if (u < 0 || v < 0 || u >= w || v >= h) continue;
      const a = Math.min(w - 1.001, Math.max(0, u - .5)), b = Math.min(h - 1.001, Math.max(0, v - .5)), ix = a | 0, iy = b | 0, fx = a - ix, fy = b - iy, q = ((y0 + iy) * printW + x0 + ix) * 4, o = ((Y + y) * W + X + x) * 4;
      first[i] ??= o; for (let j = 0; j < 3; j++) out[o + j] = Math.max(16, (print[q + j] * (1 - fx) + print[q + 4 + j] * fx) * (1 - fy) + (print[q + printW * 4 + j] * (1 - fx) + print[q + printW * 4 + 4 + j] * fx) * fy);
    }
  });
  return { W, H, data: out, first };            // first: where each piece's first pixel is, which is the order the solver finds them in
}
// Finds the pieces in a picture. Returns null when it is not a sheet of pieces, so it can be treated as a photo.
function readSheet(rgba, W, H) {
  const n = W * H, lum = new Uint8Array(n); for (let i = 0; i < n; i++) lum[i] = rgba[i * 4] * .299 + rgba[i * 4 + 1] * .587 + rgba[i * 4 + 2] * .114 + .5;
  const on = i => Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) > DARK;
  let edge = 0, lit = 0; const look = i => { edge++; if (on(i)) lit++; };
  for (let x = 0; x < W; x++) { look(x); look(n - 1 - x); } for (let y = 0; y < H; y++) { look(y * W); look(y * W + W - 1); }
  if (lit > edge * .03) return null;            // a sheet is black all the way round
  const lab = new Int32Array(n), queue = new Int32Array(n); let found = [];
  for (let s = 0, id = 0; s < n; s++) if (!lab[s] && on(s)) {
    let a = 0, b = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; lab[s] = ++id; queue[b++] = s;
    while (a < b) {
      const i = queue[a++], x = i % W, y = (i - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) { const j = Y * W + X; if (!lab[j] && on(j)) { lab[j] = id; queue[b++] = j; } } }
    }
    if (b > 60) found.push({ id, x0, y0, W: x1 - x0 + 1, H: y1 - y0 + 1, area: b });
  }
  if (found.length < 6) return null;
  const mid = found.map(f => f.area).sort((a, b) => a - b)[found.length >> 1]; found = found.filter(f => f.area > mid * .12);
  const like = found.filter(f => f.area < mid * 4 && f.area > mid * .25 && f.area > .45 * f.W * f.H).length;
  if (mid < 400 || like < .9 * found.length) return null;                            // stars or lamps in a night photo, say
  for (const f of found) {                      // dark spots inside a piece are print, not holes: only what the outside can reach is background
    const { W: w, H: h } = f, out = new Uint8Array(w * h), st = []; const go = (x, y) => { const i = y * w + x; if (x >= 0 && y >= 0 && x < w && y < h && !out[i] && lab[(f.y0 + y) * W + f.x0 + x] !== f.id) { out[i] = 1; st.push(i); } };
    for (let x = 0; x < w; x++) { go(x, 0); go(x, h - 1); } for (let y = 0; y < h; y++) { go(0, y); go(w - 1, y); }
    while (st.length) { const i = st.pop(), x = i % w, y = (i - x) / w; go(x + 1, y); go(x - 1, y); go(x, y + 1); go(x, y - 1); }
    f.full = out.map(v => 1 - v);
  }
  // Sheets saved here are at exactly twice the solver's size, so every 2 x 2 block agrees. Others are brought to a size it is tuned for.
  const twice = found.every(f => { if (f.W % 2 || f.H % 2 || f.x0 % 2 || f.y0 % 2) return false; for (let y = 0; y < f.H; y += 2) for (let x = 0; x < f.W; x += 2) { const i = y * f.W + x, v = f.full[i]; if (f.full[i + 1] !== v || f.full[i + f.W] !== v || f.full[i + f.W + 1] !== v) return false; } return true; });
  if (!twice) for (const f of found) {          // a resized picture has soft edges: a rim pixel under half as bright as the paper just inside it is mostly background
    const { W: w, H: h, full } = f, L = (x, y) => lum[(f.y0 + y) * W + f.x0 + x], gone = [], is = (x, y) => x >= 0 && y >= 0 && x < w && y < h && full[y * w + x];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (full[y * w + x]) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!is(x - a, y - b) && is(x + a, y + b) && L(x, y) < .5 * L(x + a, y + b)) { gone.push(y * w + x); break; }
    gone.forEach(i => full[i] = 0);
  }
  const scale = twice ? 2 : Math.max(1, Math.sqrt(mid) / 100);
  const pieces = found.map(f => {
    const w = Math.max(1, Math.round(f.W / scale)), h = Math.max(1, Math.round(f.H / scale)), mask = new Uint8Array(w * h), grey = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.min(f.W - 1, (x + (twice ? 0 : .5)) * scale | 0), Y = Math.min(f.H - 1, (y + (twice ? 0 : .5)) * scale | 0); mask[y * w + x] = f.full[Y * f.W + X]; grey[y * w + x] = lum[(f.y0 + Y) * W + f.x0 + X]; }
    return { w, h, mask, grey, from: f };
  });
  return { pieces, scale, twice, lum };
}

// Run as a Web Worker, this file solves on its own thread, so drawing the scene never holds it up.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = async e => {
  const t = performance.now(); let last = -1;
  const r = await solve(e.data.pieces, undefined, p => { p = Math.floor(p * 20) * 5; if (p !== last) postMessage({ progress: last = p }); }, e.data.slide);
  postMessage({ ...r, ms: performance.now() - t });
};
if (typeof module !== 'undefined') module.exports = { makeCuts, cutPieces, solve, random, setPageSize, sheetOf, tiltedSheet, readSheet, size: () => [PAGE_W, PAGE_H] };
