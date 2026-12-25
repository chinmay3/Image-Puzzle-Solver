// Web Worker for straight-cut pieces. The work is done by the C++ solver, compiled to WebAssembly (puzzle.wasm).
// Source: web.cpp and solver.h in the main branch. Pieces may be tilted and of different sizes; they are matched by colour.
importScripts('puzzle.js?v=7', 'solver.js?v=7');
const ready = PuzzleSolver({ locateFile: f => f + '?v=7' });
const ROUGH = 1.5, FEWEST = 4, INFO = 96;       // edges stray about 0.5 pixels from straight when cut, and 3 or more when torn
let kept = [];                                  // pieces of an uploaded sheet: size, tilt and pixels

self.onmessage = async e => {
  const m = await ready, d = e.data, numbers = (at, n) => m.HEAPF64.slice(at / 8, at / 8 + n);
  const read = (data, W, H) => { const at = m._malloc(data.length); m.HEAPU8.set(data, at); const n = m._readPieces(at, W, H); m._free(at); return n; };
  const info = n => { const a = numbers(m._pieceInfo(), INFO * n); return Array.from({ length: n }, (_, i) => a.slice(i * INFO, i * INFO + INFO)); };

  if (d.solve) { postMessage(report(m, numbers, info, kept.map((_, i) => i), kept.map(p => p.angle))); return; }                    // an uploaded sheet, as it came
  if (d.shred || d.tilts) {                     // pieces shredded or thrown on the page: lay them on black as they fell, then solve that picture like any other
    let { pieces, print, printW } = d.shred || {}, density = 2;
    if (d.tilts) {
      density = 1; printW = Math.max(...kept.map(p => p.w)); print = new Uint8ClampedArray(printW * kept.reduce((n, p) => n + p.h, 0) * 4); let y = 0;
      pieces = kept.map((p, i) => { for (let r = 0; r < p.h; r++) print.set(p.rgba.subarray(r * p.w * 4, (r + 1) * p.w * 4), (y + r) * printW * 4); y += p.h; return { x: 0, y: y - p.h, w: p.w, h: p.h, tilt: d.tilts[i] }; });
    }
    const s = tiltedSheet(pieces, print, printW, 1, density), n = read(s.data, s.W, s.H); if (n !== pieces.length) { postMessage({ order: null }); return; }
    postMessage(report(m, numbers, info, pieces.map((_, i) => i).sort((a, b) => s.first[a] - s.first[b]), pieces.map(p => p.tilt), d.tilts ? kept.map(p => p.angle) : pieces.map(() => 0))); return;
  }
  const n = read(d.data, d.W, d.H), rows = info(n), rough = rows.map(r => r[3]).sort((a, b) => a - b);
  if (n < FEWEST || rough[n >> 1] > ROUGH) { postMessage({ straight: false }); return; }
  kept = rows.map(([w, h, angle, , size], i) => { const p = m._malloc(size); m._piecePixels(i, p); const rgba = new Uint8ClampedArray(m.HEAPU8.slice(p, p + size)); m._free(p); return { w, h, angle, rgba }; });
  postMessage({ straight: true, pieces: kept });
};

// Solves, and explains. which: the page's number for each piece the solver found. tilts: how each one really lay.
// upright: colours cannot say which way is up, so when pieces were thrown, the finished picture is turned to agree best with these angles.
function report(m, numbers, info, which, tilts, upright) {
  const k = m._solvePuzzle(), N = which.length, a = numbers(m._answer(), 4 + 6 * k), rows = info(N), quarter = rows.map((r, i) => Math.round((tilts[which[i]] - r[2]) / 90));
  let W = a[0], H = a[1], spin = 0; if (!k) return { order: null };
  const raw = Array.from({ length: k }, (_, i) => a.slice(4 + 6 * i, 10 + 6 * i)), turns = new Array(N).fill(0); for (const [p, t] of raw) turns[p] = t;
  if (upright) {
    let least = 1e18; for (let s = 0; s < 4; s++) { let sum = 0; for (const [p, t] of raw) sum += Math.abs((((t + quarter[p] + s) * 90 - upright[which[p]]) % 360 + 540) % 360 - 180); if (sum < least) least = sum, spin = s; }
  }
  const order = raw.map(([p, t, x, y, w, h]) => ({ i: which[p], turn: (((t + quarter[p] + spin) % 4) + 4) % 4, x, y, w, h }));
  for (let s = 0; s < spin; s++) { for (const o of order) [o.x, o.y, o.w, o.h] = [H - o.y - o.h, o.x, o.h, o.w]; [W, H] = [H, W]; }
  const found = []; rows.forEach((r, i) => found[which[i]] = { number: i + 1, w: r[0], h: r[1], angle: r[2], pixels: r[5], box: Array.from(r.slice(6)), flat: quarter[i] * 90 });
  const side = s => s < 0 ? null : { i: which[s >> 2], number: (s >> 2) + 1, face: (s + turns[s >> 2] + spin) % 4 };   // which way that side faces in the finished picture
  const [pairs, pixels, cut, score, sort, join] = numbers(m._work(), 6), at = m._steps() / 8, F = m.HEAPF64, steps = []; let q = at + 1;
  for (let i = 0; i < F[at]; i++) {
    const [kind, sa, sb, piece, sizeA, sizeB, n, devA, devB, value, ratio, rival, list] = F.slice(q, q + 13), len = F[q + 27], rivals = [];
    for (let j = 0; j < 4; j++) if (F[q + 13 + 2 * j] >= 0) rivals.push({ ...side(F[q + 13 + 2 * j]), score: F[q + 14 + 2 * j] });
    steps.push({ kind, a: side(sa), b: side(sb), piece: piece < 0 ? null : { i: which[piece], number: piece + 1 }, sizeA, sizeB, n, devA, devB, value, ratio, rival, list: side(list), rivals,
      usual: Array.from(F.slice(q + 21, q + 24)), jump: Array.from(F.slice(q + 24, q + 27)), seam: F.slice(q + 28, q + 28 + 7 * len) });
    q += 28 + 7 * len;
  }
  return { order, width: W, height: H, complete: !!a[2], ms: a[3], times: { cut, score, sort, join }, found, pairs, pixels, table: numbers(m._pairTable(), N * N), steps };
}
