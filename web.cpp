// The solver for the browser. Built with "make web"; the site calls it from a Web Worker.
// One thread only: browsers allow more only when the server sends two special headers, which GitHub Pages cannot do.
#include "solver.h"
#include <emscripten.h>
#include <memory>

static puzzle::Image picture;
static std::unique_ptr<puzzle::Solver> solver;
static puzzle::Result result;
static std::vector<double> out;

static puzzle::Options options(bool rotate) { puzzle::Options o; o.threads = 1; o.rotate = rotate; return o; }
static bool tilted() { int n = 0; for (auto& p : solver->pieces) n += p.angle != 0; return n * 5 > (int)solver->pieces.size(); }

extern "C" {

// Reads a picture (red, green, blue, alpha bytes) and finds the pieces in it. Returns how many.
EMSCRIPTEN_KEEPALIVE int readPieces(const uint8_t* rgba, int w, int h) {
    picture = puzzle::Image(w, h);
    for (size_t i = 0; i < (size_t)w * h; i++) for (int c = 0; c < 3; c++) picture.data[i * 3 + c] = rgba[i * 4 + c];
    solver.reset(new puzzle::Solver(options(false)));
    solver->read(picture);
    return solver->pieces.size();
}

// Five numbers per piece: width, height, tilt in degrees, roughness, and size of the pixel data.
EMSCRIPTEN_KEEPALIVE const double* pieceInfo() {
    out.clear();
    for (auto& p : solver->pieces) { auto& i = p.turned[0]; out.insert(out.end(), {(double)i.w, (double)i.h, p.angle, p.rough, i.w * i.h * 4.0}); }
    return out.data();
}

EMSCRIPTEN_KEEPALIVE void piecePixels(int i, uint8_t* rgba) {
    const puzzle::Image& p = solver->pieces[i].turned[0];
    for (size_t k = 0; k < (size_t)p.w * p.h; k++) { for (int c = 0; c < 3; c++) rgba[k * 4 + c] = p.data[k * 3 + c] + 0.5f; rgba[k * 4 + 3] = 255; }
}

// Solves it. If every piece lies straight, first assume they are all the right way up, and only try turning them if that fails.
EMSCRIPTEN_KEEPALIVE int solvePuzzle() {
    bool turn = tilted();
    solver.reset(new puzzle::Solver(options(turn)));
    result = solver->solve(picture);
    if (!turn && !result.complete) {
        std::unique_ptr<puzzle::Solver> other(new puzzle::Solver(options(true)));
        puzzle::Result r = other->solve(picture);
        r.totalMs += result.totalMs;
        if (r.complete || r.placed.size() > result.placed.size()) result = r, solver = std::move(other);
    }
    return result.placed.size();
}

// Width, height, complete, milliseconds, then six numbers per placed piece: which, quarter turns, x, y, w, h.
EMSCRIPTEN_KEEPALIVE const double* answer() {
    out = {(double)result.width, (double)result.height, (double)result.complete, result.totalMs};
    for (auto& m : result.placed) out.insert(out.end(), {(double)m.piece, (double)m.turn, (double)m.x, (double)m.y, (double)m.w, (double)m.h});
    return out.data();
}

}
