// Web Worker for sheets of straight-cut pieces. The work is done by the C++ solver, compiled to WebAssembly (puzzle.wasm).
// Source: web.cpp and solver.h in the main branch. Pieces may be tilted and of different sizes; they are matched by colour.
importScripts('puzzle.js?v=4');
const ready = PuzzleSolver({ locateFile: f => f + '?v=4' });
const ROUGH = 1.5, FEWEST = 4;                  // edges stray about 0.5 pixels from straight when cut, and 3 or more when torn

self.onmessage = async e => {
  const m = await ready, numbers = (at, n) => m.HEAPF64.slice(at / 8, at / 8 + n);
  if (e.data.solve) {
    const n = m._solvePuzzle(), a = numbers(m._answer(), 4 + 6 * n), order = [];
    for (let i = 0; i < n; i++) { const [piece, turn, x, y, w, h] = a.slice(4 + 6 * i, 10 + 6 * i); order.push({ i: piece, turn, x, y, w, h }); }
    postMessage({ order: n ? order : null, width: a[0], height: a[1], complete: !!a[2], ms: a[3] }); return;
  }
  const { data, W, H } = e.data, at = m._malloc(data.length); m.HEAPU8.set(data, at);
  const n = m._readPieces(at, W, H); m._free(at);
  const info = numbers(m._pieceInfo(), 5 * n), row = i => info.slice(5 * i, 5 * i + 5), rough = Array.from({ length: n }, (_, i) => row(i)[3]).sort((a, b) => a - b);
  if (n < FEWEST || rough[n >> 1] > ROUGH) { postMessage({ straight: false }); return; }
  const pieces = Array.from({ length: n }, (_, i) => {
    const [w, h, , , size] = row(i), p = m._malloc(size); m._piecePixels(i, p); const rgba = new Uint8ClampedArray(m.HEAPU8.slice(p, p + size)); m._free(p); return { w, h, rgba };
  });
  postMessage({ straight: true, pieces });
};
