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

// Per piece: width, height, tilt in degrees, roughness, size of the pixel data, pixels covered, and the box size at each of 90 tilts.
EMSCRIPTEN_KEEPALIVE const double* pieceInfo() {
    out.clear();
    for (auto& p : solver->pieces) { auto& i = p.turned[0]; out.insert(out.end(), {(double)i.w, (double)i.h, p.angle, p.rough, i.w * i.h * 4.0, (double)p.pixels}); out.insert(out.end(), p.boxAt.begin(), p.boxAt.end()); }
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

// How much was compared: pairs of sides, pixels, then the milliseconds spent on cutting out, scoring, sorting and joining.
EMSCRIPTEN_KEEPALIVE const double* work() {
    double pairs, pixels;
    solver->workDone(pairs, pixels);
    out = {pairs, pixels, result.cutMs, result.scoreMs, result.sortMs, result.joinMs};
    return out.data();
}

// The best score between every two pieces, as one N x N table.
EMSCRIPTEN_KEEPALIVE const double* pairTable() { auto m = solver->pairTable(); out.assign(m.begin(), m.end()); return out.data(); }

// Every join in the order it was made. First how many, then for each one 28 numbers (the last is the length of its seam) and the seam itself, seven numbers per pixel.
EMSCRIPTEN_KEEPALIVE const double* steps() {
    auto top = solver->closest();
    out = {(double)result.steps.size()};
    for (auto& s : result.steps) {
        auto pixels = solver->seam(s);
        double jump[3] = {0, 0, 0}, devA = s.devA, devB = s.devB;
        for (auto& p : pixels) for (int c = 0; c < 3; c++) jump[c] += (p.b[c] - p.a[c]) / pixels.size();
        int n = s.n, list = -1;
        double rival = 0;
        if (s.kind == puzzle::Step::Sure) {                         // these are the solver's own numbers for this one join
            n = pixels.size();
            solver->deviation(s, devA, devB);
            auto other = [&](int side, int partner) { for (auto& r : top[side]) if (r.side != partner) return r.score; return 1e9f; };
            float ra = other(s.a, s.b), rb = other(s.b, s.a);
            list = ra <= rb ? s.a : s.b; rival = std::min(ra, rb);
        }
        out.insert(out.end(), {(double)s.kind, (double)s.a, (double)s.b, (double)s.piece, (double)s.sizeA, (double)s.sizeB, (double)n, devA, devB, s.value, s.ratio, rival, (double)list});
        for (int k = 0; k < 4; k++) { puzzle::Solver::Rival r; if (list >= 0) r = top[list][k]; out.push_back(r.side); out.push_back(r.score); }
        for (int c = 0; c < 3; c++) out.push_back(s.a < 0 ? 0 : solver->usualStep(s.a)[c]);
        for (int c = 0; c < 3; c++) out.push_back(jump[c]);
        out.push_back(pixels.size());
        for (auto& p : pixels) { for (float v : p.a) out.push_back(v); for (float v : p.b) out.push_back(v); out.push_back(p.cost); }
    }
    return out.data();
}

}
