// Puzzle solver: puts a cut-up picture back together.
//
// Input: pieces with straight sides on a black background. They may be tilted, and may differ in size.
// Steps: cut out -> score every pair of sides once -> join the surest matches first -> merge leftover groups -> close gaps.
//
// Everything lives in this one header and there is no global state, so the same code can run on the command line or in a browser.
#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <climits>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <set>
#include <thread>
#include <vector>

namespace puzzle {

// How many pixels one instruction compares: 4 on Apple chips and in browsers, 8 on most Intel and AMD chips.
#ifndef LANES
#ifdef __AVX2__
#define LANES 8
#else
#define LANES 4
#endif
#endif

struct Options {
    bool rotate = false;      // pieces may be tilted or turned
    int threads = 0;          // 0: up to 4, which was fastest on an M3 Pro
    int background = 10;      // a pixel this dark or darker is background
    int slide = 0;            // also try sliding pieces this many pixels along each other, for strips that do not line up
    double sure = 0.8;        // first pass: only join when best / 2nd best is below this
    int closeGap = 8;         // gaps up to this many pixels are closed
};

struct Image {
    int w = 0, h = 0;
    std::vector<float> data;  // red, green, blue for every pixel
    Image() {}
    Image(int w_, int h_) : w(w_), h(h_), data((size_t)w_ * h_ * 3, 0.f) {}
    float* at(int y, int x) { return &data[((size_t)y * w + x) * 3]; }
    const float* at(int y, int x) const { return &data[((size_t)y * w + x) * 3]; }
};

struct Piece {
    Image turned[4];          // straightened, in each of its four quarter turns
    double cx, cy, angle;     // where it was in the input, and how far it was tilted
    int pixels = 0;           // how many pixels it covers
    std::array<float, 90> boxAt{};   // size of the box around it at each tilt from 0 to 89 degrees: the tilt is where this is smallest
    double rough = 0;         // how far its edges stray from straight, in pixels: about 0.5 when cut straight, 2 or more when torn or curved
};

struct Placed { int piece, turn, x, y, w, h; };

// One decision, kept so that the solving can be shown afterwards. Sides are numbered 4 * piece + (0 top, 1 right, 2 bottom, 3 left).
struct Step {
    enum Kind { Sure, Leftover, Hole } kind;
    int a = -1, b = -1, end = 0, shift = 0;                         // which sides were joined, and which corners were lined up
    int piece = -1;                                                 // Hole: the piece that went in
    int sizeA = 1, sizeB = 1, n = 0;                                // pieces in each group, and pixels compared
    double devA = 0, devB = 0;                                      // how unusual the colour jump is for either side. Their sum is the score
    float ratio = 0, value = 0;                                     // Sure: score / closest rival. Others: the score after weighing how much touches
};

struct Result {
    std::vector<Placed> placed;
    std::vector<Step> steps;
    int width = 0, height = 0;                                      // size of the finished picture
    bool complete = false;                                          // every piece used, no holes
    double cutMs = 0, scoreMs = 0, sortMs = 0, joinMs = 0, totalMs = 0;
};

class Solver {
public:
    std::vector<Piece> pieces;

    Solver(const Options& options) : opt(options) {
        if (opt.threads <= 0) opt.threads = std::min(4u, std::max(1u, std::thread::hardware_concurrency()));
    }

    Result solve(const Image& input) {
        auto t0 = std::chrono::steady_clock::now();
        auto ms = [&] { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); };
        Result best;
        cutOut(input);
        best.cutMs = ms();
        N = pieces.size();
        if (N == 0) return best;
        area = 0;
        for (auto& p : pieces) area += (long)p.turned[0].w * p.turned[0].h;
        scoreAll();
        double t1 = ms();
        rankLinks();
        double t2 = ms();
        std::vector<Placed> layout = tryPageShapes();
        double t3 = ms();
        finish(layout, best);
        best.steps = bestLog;
        best.scoreMs = t1 - best.cutMs; best.sortMs = t2 - t1; best.joinMs = t3 - t2; best.totalMs = ms();
        return best;
    }

    // Only finds and straightens the pieces, without solving anything.
    void read(const Image& input) { cutOut(input); }

    // ---- for showing the work

    struct Rival { int side = -1; float score = 1e9; };

    // The closest partners of every side, best first.
    std::vector<std::array<Rival, 4>> closest() const {
        std::vector<std::array<Rival, 4>> top(4 * N);
        auto note = [&](int a, int b, float s) {
            auto& t = top[a];
            Rival* slot = &t[3];                                            // replace this partner's older score, or else the worst one
            for (auto& r : t) if (r.side == b) slot = &r;
            if (s >= slot->score) return;
            *slot = {b, s};
            std::sort(t.begin(), t.end(), [](const Rival& x, const Rival& y) { return x.score < y.score; });
        };
        for (auto& row : table) for (auto& l : row) note(l.a, l.b, l.score), note(l.b, l.a, l.score);
        return top;
    }

    // Best score between any two pieces, as an N x N table.
    std::vector<float> pairTable() const {
        std::vector<float> m((size_t)N * N, 1e9);
        for (auto& row : table) for (auto& l : row) { float& v = m[(size_t)(l.a / 4) * N + l.b / 4]; v = std::min(v, l.score); m[(size_t)(l.b / 4) * N + l.a / 4] = v; }
        return m;
    }

    void workDone(double& pairs, double& pixels) const {
        pairs = pixels = 0;
        for (auto& row : table) for (auto& l : row) pairs++, pixels += std::min(sides[l.a].n, sides[l.b].n);
    }

    struct Seam { float a[3], b[3], cost; };                                // one pixel of a join: both edge colours, and how unusual the jump is

    std::vector<Seam> seam(const Step& s) const {
        std::vector<Seam> out;
        if (s.a < 0) return out;
        const Side &A = sides[s.a], &B = sides[s.b];
        int start = (s.end ? A.n - B.n : 0) + s.shift, from = std::max(0, start), to = std::min(A.n, start + B.n);
        for (int t = from; t < to; t++) {
            Seam p; float x[3], y[3];
            for (int c = 0; c < 3; c++) { p.a[c] = A.forward[c * A.stride + t]; p.b[c] = B.backward[c * B.stride + t - start]; x[c] = p.b[c] - p.a[c] - A.mean[c]; y[c] = p.a[c] - p.b[c] - B.mean[c]; }
            p.cost = 0;
            for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) p.cost += x[i] * A.inv[i][j] * x[j] + y[i] * B.inv[i][j] * y[j];
            out.push_back(p);
        }
        return out;
    }
    void deviation(const Step& s, double& devA, double& devB) const {
        const Side &A = sides[s.a], &B = sides[s.b];
        int start = (s.end ? A.n - B.n : 0) + s.shift, from = std::max(0, start), to = std::min(A.n, start + B.n);
        Sum t;
        compare(A, from, B, start + B.n - 1 - from, to - from, t);
        devA = std::sqrt(t.a / t.n); devB = std::sqrt(t.b / t.n);
    }
    const float* usualStep(int side) const { return sides[side].mean; }

    // The finished picture. Holes are white.
    Image draw(const Result& r) const {
        Image out(r.width, r.height);
        std::fill(out.data.begin(), out.data.end(), 255.f);
        for (auto& p : r.placed) {
            const Image& img = pieces[p.piece].turned[p.turn];
            for (int y = 0; y < p.h; y++) for (int x = 0; x < p.w; x++) {
                if (p.y + y >= 0 && p.y + y < out.h && p.x + x >= 0 && p.x + x < out.w) std::memcpy(out.at(p.y + y, p.x + x), img.at(y, x), 3 * sizeof(float));
            }
        }
        return out;
    }

private:
    typedef std::vector<Placed> Group;
    mutable std::vector<Step> log;             // what the current build has done so far
    std::vector<Step> bestLog;
    static constexpr int TOL = 4;              // straightened pieces can be a pixel or two off, so allow this much overlap
    static constexpr int SAME = 2;             // sides whose lengths differ by no more than this count as equal

    Options opt;
    int N = 0;
    long area = 0;
    struct Page { int w, h; bool known; } page{0, 0, true};

    // Runs f(0) ... f(n - 1). Every thread takes the next unfinished job from a shared counter.
    template <class F> void parallel(int n, F f) const {
        int count = std::min(opt.threads, n);
        if (count <= 1) { for (int i = 0; i < n; i++) f(i); return; }
#ifdef PUZZLE_OPENMP                                                        // the same idea, with the threads managed by OpenMP
        #pragma omp parallel for schedule(dynamic, 1) num_threads(count)
        for (int i = 0; i < n; i++) f(i);
#else
        std::atomic<int> next{0};
        std::vector<std::thread> pool;
        for (int t = 0; t < count; t++) pool.emplace_back([&] { for (int i; (i = next++) < n;) f(i); });
        for (auto& t : pool) t.join();
#endif
    }

    // ---------------------------------------------------------------- 1. cut out the pieces

    static Image quarterTurn(const Image& p) {
        Image q(p.h, p.w);
        for (int y = 0; y < q.h; y++) for (int x = 0; x < q.w; x++) std::memcpy(q.at(y, x), p.at(p.h - 1 - x, y), 3 * sizeof(float));
        return q;
    }

    void cutOut(const Image& img) {
        const int W = img.w, H = img.h;
        std::vector<uint8_t> isPiece((size_t)W * H);
        for (size_t i = 0; i < isPiece.size(); i++) { const float* p = &img.data[i * 3]; isPiece[i] = std::max(p[0], std::max(p[1], p[2])) > opt.background; }

        std::vector<uint8_t> seen((size_t)W * H);
        std::vector<std::vector<int>> blobs;
        for (int s = 0; s < W * H; s++) {
            if (!isPiece[s] || seen[s]) continue;
            std::vector<int> blob{s}; seen[s] = 1;
            for (size_t q = 0; q < blob.size(); q++) {
                int y = blob[q] / W, x = blob[q] % W;
                for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
                    int yy = y + dy, xx = x + dx;
                    if (yy < 0 || xx < 0 || yy >= H || xx >= W) continue;
                    int j = yy * W + xx;
                    if (isPiece[j] && !seen[j]) { seen[j] = 1; blob.push_back(j); }
                }
            }
            if (blob.size() >= 200) blobs.push_back(std::move(blob));      // anything smaller is a speck
        }
        pieces.assign(blobs.size(), Piece());
        parallel(blobs.size(), [&](int i) { pieces[i] = straighten(img, isPiece, blobs[i]); });
    }

    static Piece straighten(const Image& img, const std::vector<uint8_t>& isPiece, const std::vector<int>& blob) {
        const int W = img.w, H = img.h;
        std::vector<std::pair<double, double>> outline;
        int x0 = W, y0 = H, x1 = 0, y1 = 0;
        for (int j : blob) {
            int y = j / W, x = j % W;
            x0 = std::min(x0, x); x1 = std::max(x1, x); y0 = std::min(y0, y); y1 = std::max(y1, y);
            if (y == 0 || x == 0 || y == H - 1 || x == W - 1 || !isPiece[j - 1] || !isPiece[j + 1] || !isPiece[j - W] || !isPiece[j + W]) outline.push_back({(double)x, (double)y});
        }
        // The tilt is the one that gives the tightest box.
        double u0, u1, v0, v1;
        auto box = [&](double deg) {
            double c = std::cos(deg * M_PI / 180), s = std::sin(deg * M_PI / 180);
            u0 = v0 = 1e9; u1 = v1 = -1e9;
            for (auto& p : outline) {
                double u = p.first * c + p.second * s, v = -p.first * s + p.second * c;
                u0 = std::min(u0, u); u1 = std::max(u1, u); v0 = std::min(v0, v); v1 = std::max(v1, v);
            }
            return (u1 - u0) * (v1 - v0);
        };
        Piece p;
        p.pixels = blob.size();
        double best = 1e18, tilt = 0;
        for (double d = 0; d < 90; d += 0.5) { double a = box(d); if (d == (int)d) p.boxAt[(int)d] = a; if (a < best) best = a, tilt = d; }
        double around = tilt;
        for (double d = around - 0.5; d <= around + 0.5; d += 0.02) { double a = box(d); if (a < best) best = a, tilt = d; }
        tilt = std::fmod(tilt + 90, 90);

        box(tilt);
        p.rough = ((u1 - u0 + 1) * (v1 - v0 + 1) - blob.size()) / (2 * (u1 - u0 + v1 - v0 + 2));
        Image out;
        double off = std::min(tilt, 90 - tilt), drift = off * M_PI / 180 * std::max(x1 - x0, y1 - y0);
        if (off < 0.3 && drift < 0.5) {                                     // not tilted: copy it as it is
            out = Image(x1 - x0 + 1, y1 - y0 + 1);
            for (int y = 0; y < out.h; y++) std::memcpy(out.at(y, 0), img.at(y0 + y, x0), (size_t)out.w * 3 * sizeof(float));
            p.cx = x0 + out.w / 2.0 - 0.5; p.cy = y0 + out.h / 2.0 - 0.5; p.angle = 0;
        } else {
            box(tilt);
            double c = std::cos(tilt * M_PI / 180), s = std::sin(tilt * M_PI / 180), mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
            p.cx = mu * c - mv * s; p.cy = mu * s + mv * c; p.angle = tilt;
            out = Image((int)std::lround(u1 - u0), (int)std::lround(v1 - v0));
            for (int y = 0; y < out.h; y++) for (int x = 0; x < out.w; x++) {
                double du = x + 0.5 - out.w / 2.0, dv = y + 0.5 - out.h / 2.0;
                sample(img, isPiece, p.cx + du * c - dv * s, p.cy + du * s + dv * c, out.at(y, x));
            }
        }
        p.turned[0] = out;
        for (int k = 1; k < 4; k++) p.turned[k] = quarterTurn(p.turned[k - 1]);
        return p;
    }

    // Mixes the four pixels around a point, but only the ones that belong to the piece. Mixing in the background would darken every edge.
    static void sample(const Image& img, const std::vector<uint8_t>& isPiece, double x, double y, float* out) {
        const int W = img.w, H = img.h, ix = (int)std::floor(x), iy = (int)std::floor(y);
        double fx = x - ix, fy = y - iy, total = 0, sum[3] = {0, 0, 0};
        auto add = [&](int yy, int xx, double weight) {
            if (yy < 0 || xx < 0 || yy >= H || xx >= W || !isPiece[yy * W + xx]) return;
            total += weight;
            for (int c = 0; c < 3; c++) sum[c] += weight * img.at(yy, xx)[c];
        };
        add(iy, ix, (1 - fy) * (1 - fx)); add(iy, ix + 1, (1 - fy) * fx); add(iy + 1, ix, fy * (1 - fx)); add(iy + 1, ix + 1, fy * fx);
        if (total < 1e-6) {                                                 // just outside the piece: use its nearest pixel
            double nearest = 1e9; int by = -1, bx = -1;
            for (int a = -4; a <= 5; a++) for (int b = -4; b <= 5; b++) {
                int yy = iy + a, xx = ix + b;
                if (yy < 0 || xx < 0 || yy >= H || xx >= W || !isPiece[yy * W + xx]) continue;
                double d = (yy - y) * (yy - y) + (xx - x) * (xx - x);
                if (d < nearest) nearest = d, by = yy, bx = xx;
            }
            if (by >= 0) add(by, bx, 1);
        }
        for (int c = 0; c < 3; c++) out[c] = total > 0 ? sum[c] / total : 0;
    }

    // ---------------------------------------------------------------- 2. score every pair of sides once

    // One side of a piece. Sides are numbered clockwise: 0 top, 1 right, 2 bottom, 3 left.
    struct Side {
        int n, stride;
        std::vector<float> forward, backward;                               // edge colours as packed strips, read clockwise and the other way
        float mean[3], inv[3][3];                                           // what a normal colour step near this edge looks like
    };
    std::vector<Side> sides;

    static Side readSide(const Image& p, int s) {
        Side d;
        const int w = p.w, h = p.h;
        d.n = s % 2 ? h : w; d.stride = d.n + 16;
        d.forward.assign(3 * d.stride, 0); d.backward.assign(3 * d.stride, 0);
        std::vector<std::array<float, 3>> step(d.n);
        for (int t = 0; t < d.n; t++) {
            const float *edge, *inner;
            if (s == 0) edge = p.at(0, t), inner = p.at(1, t);
            else if (s == 1) edge = p.at(t, w - 1), inner = p.at(t, w - 2);
            else if (s == 2) edge = p.at(h - 1, w - 1 - t), inner = p.at(h - 2, w - 1 - t);
            else edge = p.at(h - 1 - t, 0), inner = p.at(h - 1 - t, 1);
            for (int c = 0; c < 3; c++) { d.forward[c * d.stride + t] = d.backward[c * d.stride + d.n - 1 - t] = edge[c]; step[t][c] = edge[c] - inner[c]; }
        }
        // Mean and inverse covariance of the steps. Nine tiny made-up steps keep flat edges from dividing by zero.
        static const float tiny[9][3] = {{0,0,0},{1,1,1},{-1,-1,-1},{0,0,1},{0,1,0},{1,0,0},{-1,0,0},{0,-1,0},{0,0,-1}};
        double sum[3] = {0, 0, 0}, centre[3], C[3][3] = {};
        const int m = d.n + 9;
        for (auto& g : step) for (int c = 0; c < 3; c++) sum[c] += g[c];
        for (int c = 0; c < 3; c++) d.mean[c] = sum[c] / d.n, centre[c] = sum[c] / m;
        auto add = [&](const float* g) { for (int a = 0; a < 3; a++) for (int b = 0; b < 3; b++) C[a][b] += (g[a] - centre[a]) * (g[b] - centre[b]); };
        for (auto& g : step) add(g.data());
        for (auto& g : tiny) add(g);
        for (int a = 0; a < 3; a++) { for (int b = 0; b < 3; b++) C[a][b] /= m - 1; C[a][a] += 1e-3; }
        double det = C[0][0] * (C[1][1] * C[2][2] - C[1][2] * C[2][1]) - C[0][1] * (C[1][0] * C[2][2] - C[1][2] * C[2][0]) + C[0][2] * (C[1][0] * C[2][1] - C[1][1] * C[2][0]);
        for (int a = 0; a < 3; a++) for (int b = 0; b < 3; b++) {
            int p1 = (b + 1) % 3, q1 = (b + 2) % 3, r1 = (a + 1) % 3, t1 = (a + 2) % 3;
            d.inv[a][b] = (C[p1][r1] * C[q1][t1] - C[p1][t1] * C[q1][r1]) / det;
        }
        return d;
    }

    struct Sum {
        double a = 0, b = 0; int n = 0;
        float value() const { return n ? std::sqrt(a / n) + std::sqrt(b / n) : 1e9; }
    };

    typedef float Vec __attribute__((vector_size(LANES * 4)));
    typedef int Mask __attribute__((vector_size(LANES * 4)));
    static Vec load(const float* p) { Vec v; std::memcpy(&v, p, sizeof v); return v; }
    static Vec unusual(Vec r, Vec g, Vec b, const float m[3][3]) {          // how far a colour step is from normal, squared
        return r * (m[0][0] * r + 2 * m[0][1] * g + 2 * m[0][2] * b) + g * (m[1][1] * g + 2 * m[1][2] * b) + b * m[2][2] * b;
    }

    // Asks "is the colour jump across this join normal for both pieces?" for n pixels.
    // It reads A forwards from ta and B backwards from tb, LANES pixels at a time.
    static void compare(const Side& A, int ta, const Side& B, int tb, int n, Sum& total) {
        const float *u = &A.forward[ta], *v = &B.backward[B.n - 1 - tb];
        const int p = A.stride, q = B.stride;
        Vec sa = Vec{}, sb = Vec{};
        Mask index;
        for (int k = 0; k < LANES; k++) index[k] = k;
        for (int i = 0; i < n; i += LANES) {
            Vec r = load(v + i) - load(u + i), g = load(v + q + i) - load(u + p + i), b = load(v + 2 * q + i) - load(u + 2 * p + i);
            Vec a1 = unusual(r - A.mean[0], g - A.mean[1], b - A.mean[2], A.inv), b1 = unusual(-r - B.mean[0], -g - B.mean[1], -b - B.mean[2], B.inv);
            if (n - i < LANES) { Mask on = index < (n - i); a1 = (Vec)((Mask)a1 & on); b1 = (Vec)((Mask)b1 & on); }   // switch off the lanes past the end
            sa += a1; sb += b1;
        }
        float ra = 0, rb = 0;
        for (int k = 0; k < LANES; k++) ra += sa[k], rb += sb[k];
        total.a += ra; total.b += rb; total.n += n;
    }

    // A possible match: side b against side a. Sides of different length line up at a's start corner (end = 0) or end corner (end = 1).
    struct Link { float ratio, score; int a, b, end, shift; };
    std::vector<std::vector<Link>> table;                                   // one row per side
    std::vector<Link> links;                                                // the useful ones, surest first

    float score(int a, int b, int end, int shift) const {
        const Side &A = sides[a], &B = sides[b];
        int start = (end ? A.n - B.n : 0) + shift, from = std::max(0, start), to = std::min(A.n, start + B.n);
        if (to - from < (shift ? std::min(A.n, B.n) * 3 / 4 : 1)) return 1e9;
        Sum s;
        compare(A, from, B, start + B.n - 1 - from, to - from, s);
        return s.value();
    }

    void scoreAll() {
        sides.assign(4 * N, Side());
        parallel(N, [&](int i) { for (int s = 0; s < 4; s++) sides[4 * i + s] = readSide(pieces[i].turned[0], s); });
        const int M = 4 * N;
        table.assign(M, {});
        parallel(M, [&](int a) {
            std::vector<Link> row;                                          // built privately: rows side by side in memory would slow the threads down
            row.reserve(2 * (M - a));
            for (int b = a + 1; b < M; b++) {
                if (a / 4 == b / 4) continue;
                if (!opt.rotate && (a + 2) % 4 != b % 4) continue;          // without turning, only opposite sides can meet
                bool equal = std::abs(sides[a].n - sides[b].n) <= SAME;
                for (int end = 0; end < (equal ? 1 : 2); end++) {
                    Link l{0, score(a, b, end, 0), a, b, end, 0};
                    for (int d = -opt.slide; d <= opt.slide; d++) if (d) { float v = score(a, b, end, d); if (v < l.score) l.score = v, l.shift = d; }
                    row.push_back(l);
                }
            }
            table[a] = std::move(row);
        });
    }

    // How sure is a match? Its score divided by the closest rival's: the best score either side has with anyone else.
    void rankLinks() {
        const int M = 4 * N;
        std::vector<float> best(M, 1e9), second(M, 1e9);
        std::vector<int> partner(M, -1);
        auto note = [&](int a, int b, float s) {
            if (s < best[a]) { if (partner[a] != b) second[a] = best[a]; best[a] = s; partner[a] = b; }
            else if (partner[a] != b && s < second[a]) second[a] = s;
        };
        for (auto& row : table) for (auto& l : row) note(l.a, l.b, l.score), note(l.b, l.a, l.score);
        links.clear();
        for (auto& row : table) for (auto& l : row) {
            float rival = std::min(partner[l.a] == l.b ? second[l.a] : best[l.a], partner[l.b] == l.a ? second[l.b] : best[l.b]);
            l.ratio = l.score / std::max(rival, 1e-6f);
            if (l.ratio <= 3) links.push_back(l);                           // worse than this is never used
        }
        std::sort(links.begin(), links.end(), [](const Link& x, const Link& y) {
            return x.ratio != y.ratio ? x.ratio < y.ratio : x.a != y.a ? x.a < y.a : x.b != y.b ? x.b < y.b : x.end < y.end;
        });
    }

    // ---------------------------------------------------------------- 3. put groups together

    Placed place(int i, int turn, int x, int y) const { const Image& p = pieces[i].turned[turn]; return {i, turn, x, y, p.w, p.h}; }

    static Group turnGroup(Group g, int quarters) {
        for (; quarters > 0; quarters--) for (auto& m : g) m = {m.piece, (m.turn + 1) % 4, -m.y - m.h, m.x, m.h, m.w};
        return g;
    }

    // Group B, turned and moved as one block so that link l holds against group A.
    static Group attach(const Group& A, const Group& B, const Link& l) {
        const Placed *p = nullptr, *q = nullptr;
        for (auto& m : A) if (m.piece == l.a / 4) p = &m;
        for (auto& m : B) if (m.piece == l.b / 4) q = &m;
        int facing = (l.a % 4 + p->turn) % 4, turn = (facing + 2 - l.b % 4 + 8) % 4;
        Group T = turnGroup(B, (turn - q->turn + 4) % 4);
        Placed z = T[q - B.data()];
        bool low = (facing < 2) == (l.end == 0);                            // line up the left/top corners, or the right/bottom ones
        int x, y;
        if (facing % 2 == 0) y = facing == 0 ? p->y - z.h : p->y + p->h, x = low ? p->x : p->x + p->w - z.w;
        else x = facing == 3 ? p->x - z.w : p->x + p->w, y = low ? p->y : p->y + p->h - z.h;
        (facing % 2 ? y : x) += facing < 2 ? l.shift : -l.shift;
        for (auto& m : T) m.x += x - z.x, m.y += y - z.y;
        return T;
    }

    static void extent(const Group& g, int& x0, int& y0, int& x1, int& y1) {
        for (auto& m : g) x0 = std::min(x0, m.x), y0 = std::min(y0, m.y), x1 = std::max(x1, m.x + m.w), y1 = std::max(y1, m.y + m.h);
    }

    // No overlaps, and not bigger than the page.
    bool fits(const Group& A, const Group& B, int slack = TOL) const {
        int x0 = INT_MAX, y0 = INT_MAX, x1 = INT_MIN, y1 = INT_MIN;
        extent(A, x0, y0, x1, y1); extent(B, x0, y0, x1, y1);
        int w = x1 - x0 - slack, h = y1 - y0 - slack;
        if (!((w <= page.w && h <= page.h) || (opt.rotate && w <= page.h && h <= page.w))) return false;
        for (auto& a : A) for (auto& b : B)
            if (std::min(a.x + a.w, b.x + b.w) - std::max(a.x, b.x) > slack && std::min(a.y + a.h, b.y + b.h) - std::max(a.y, b.y) > slack) return false;
        return true;
    }

    void touch(const Placed& a, const Placed& b, Sum& s, int slack = TOL) const {
        for (int d = 0; d < 4; d++) {
            int gap = d == 0 ? a.y - b.y - b.h : d == 1 ? b.x - a.x - a.w : d == 2 ? b.y - a.y - a.h : a.x - b.x - b.w;
            if (std::abs(gap) > slack) continue;
            int from = d % 2 ? std::max(a.y, b.y) : std::max(a.x, b.x), to = d % 2 ? std::min(a.y + a.h, b.y + b.h) : std::min(a.x + a.w, b.x + b.w);
            if (to - from < std::max(4, slack + 1)) continue;
            int ta, tb;
            if (d == 0) ta = from - a.x, tb = b.x + b.w - 1 - from;
            else if (d == 1) ta = from - a.y, tb = b.y + b.h - 1 - from;
            else if (d == 2) ta = a.x + a.w - to, tb = to - 1 - b.x;
            else ta = a.y + a.h - to, tb = to - 1 - b.y;
            compare(sides[a.piece * 4 + (d - a.turn + 4) % 4], ta, sides[b.piece * 4 + (d + 2 - b.turn + 4) % 4], tb, to - from, s);
            return;
        }
    }

    // The score of everything that touches between two groups.
    Sum contact(const Group& A, const Group& B, int slack = TOL) const { Sum s; for (auto& a : A) for (auto& b : B) touch(a, b, s, slack); return s; }

    // Corners of unequal sides can line up by accident. Slide the join a little: if another spot fits better, do not trust it.
    bool slidesAway(const Group& A, const Group& T, const Link& l) const {
        if (std::abs(sides[l.a].n - sides[l.b].n) <= SAME) return false;
        int turn = 0;
        for (auto& m : A) if (m.piece == l.a / 4) turn = m.turn;
        bool vertical = (l.a % 4 + turn) % 2;
        float here = 1e9, elsewhere = 1e9;
        for (int d = -12; d <= 12; d++) {
            Group U = T;
            for (auto& m : U) (vertical ? m.y : m.x) += d;
            Sum s = contact(A, U);
            if (s.n >= 8) { float& best = std::abs(d) <= 2 ? here : elsewhere; best = std::min(best, s.value()); }
        }
        return elsewhere < here;
    }

    // Pull every piece back until it touches the one before it (or the page edge), first sideways, then up and down. Bigger gaps are real holes.
    void closeGaps(Group& g) const {
        for (int axis = 0; axis < 2; axis++) {
            auto pos = [&](Placed& m) -> int& { return axis ? m.y : m.x; };
            auto len = [&](Placed& m) { return axis ? m.h : m.w; };
            auto across = [&](Placed& m) { return axis ? m.x : m.y; };
            auto width = [&](Placed& m) { return axis ? m.w : m.h; };
            const int n = g.size();
            int x0 = INT_MAX, y0 = INT_MAX, x1 = INT_MIN, y1 = INT_MIN;
            extent(g, x0, y0, x1, y1);
            bool sideways = std::abs(x1 - x0 - page.w) + std::abs(y1 - y0 - page.h) > std::abs(x1 - x0 - page.h) + std::abs(y1 - y0 - page.w);
            int pageLen = (axis == 1) != sideways ? page.h : page.w, low = axis ? y0 : x0, high = axis ? y1 : x1;
            bool full = page.known && !opt.slide && high - low >= pageLen - TOL;   // spans the page, so its edges are known. Strips that are out of line have no such edge
            if (full) high = low + pageLen;

            std::vector<int> order(n);
            for (int i = 0; i < n; i++) order[i] = i;
            std::sort(order.begin(), order.end(), [&](int a, int b) { return pos(g[a]) < pos(g[b]); });
            auto inTheWay = [&](int i, int j) { return std::min(across(g[i]) + width(g[i]), across(g[j]) + width(g[j])) - std::max(across(g[i]), across(g[j])) > TOL; };
            std::vector<char> held(n, 0);                                   // connected, piece by piece, to the near edge
            for (int t = 0; t < n; t++) {
                int i = order[t], stop = full ? low : INT_MIN;
                bool h = full;
                for (int u = 0; u < t; u++) { int j = order[u]; if (inTheWay(i, j) && pos(g[j]) + len(g[j]) > stop) stop = pos(g[j]) + len(g[j]), h = held[j]; }
                if (stop == INT_MIN) held[i] = 1;
                else if (std::abs(pos(g[i]) - stop) <= opt.closeGap) pos(g[i]) = stop, held[i] = h;
            }
            if (full) for (int t = n - 1; t >= 0; t--) {                    // pieces beyond a real hole belong to the far edge instead
                int i = order[t], stop = high;
                if (held[i]) continue;
                for (int u = t + 1; u < n; u++) if (inTheWay(i, order[u])) stop = std::min(stop, pos(g[order[u]]));
                if (std::abs(pos(g[i]) - (stop - len(g[i]))) <= opt.closeGap) pos(g[i]) = stop - len(g[i]);
            }
        }
    }

    struct Groups {
        std::vector<Group> list; std::vector<int> of; int left;
        void join(int A, int B, const Group& T) { list[A].insert(list[A].end(), T.begin(), T.end()); list[B].clear(); for (auto& m : T) of[m.piece] = A; left--; }
        // The smaller group is always the one that moves. When a and b swap, the corners swap too.
        Link smallerSecond(Link l) const { if (list[of[l.a / 4]].size() < list[of[l.b / 4]].size()) { std::swap(l.a, l.b); l.end ^= 1; } return l; }
    };

    // Surest first, like Kruskal's algorithm.
    Groups joinSurest() const {
        Groups G{std::vector<Group>(N), std::vector<int>(N), N};
        for (int i = 0; i < N; i++) G.list[i] = {place(i, 0, 0, 0)}, G.of[i] = i;
        for (auto& link : links) {
            if (G.left == 1 || link.ratio > opt.sure) break;
            if (G.of[link.a / 4] == G.of[link.b / 4]) continue;
            Link l = G.smallerSecond(link);
            int A = G.of[l.a / 4], B = G.of[l.b / 4];
            Group T = attach(G.list[A], G.list[B], l);
            if (!fits(G.list[A], T) || slidesAway(G.list[A], T, l)) continue;
            Step s; s.kind = Step::Sure; s.a = link.a; s.b = link.b; s.end = link.end; s.shift = link.shift; s.ratio = link.ratio; s.value = link.score;
            s.sizeA = G.list[G.of[link.a / 4]].size(); s.sizeB = G.list[G.of[link.b / 4]].size();
            log.push_back(s);
            G.join(A, B, T);
        }
        return G;
    }

    // Whatever is left is unsure, so judge a join by everything that would touch. Scores are kept until one of the two groups changes.
    void mergeLeftovers(Groups& G) const {
        for (int round = 0; round < 2 && G.left > 1; round++) {
            struct Memo { int va = -1, vb = -1; float value = 1e9; signed char away = -1; };
            std::vector<Memo> memo(links.size());
            std::vector<int> version(N);
            int clock = 0;
            for (auto& v : version) v = ++clock;
            while (G.left > 1) {
                std::vector<int> todo;
                for (size_t x = 0; x < links.size(); x++) {
                    int a = G.of[links[x].a / 4], b = G.of[links[x].b / 4];
                    if (a != b && (memo[x].va != version[a] || memo[x].vb != version[b])) memo[x] = Memo{version[a], version[b]}, todo.push_back(x);
                }
                const int BATCH = 64, batches = (todo.size() + BATCH - 1) / BATCH;
                auto each = [&](auto f) { parallel(batches, [&](int c) { for (int t = c * BATCH, e = std::min((int)todo.size(), t + BATCH); t < e; t++) f(t); }); };
                std::vector<std::array<int, 5>> pose(todo.size());          // many links put the two groups in the same position: score it once
                each([&](int t) { Link l = G.smallerSecond(links[todo[t]]); int A = G.of[l.a / 4], B = G.of[l.b / 4]; Placed m = attach(G.list[A], G.list[B], l)[0]; pose[t] = {A, B, m.turn, m.x, m.y}; });
                std::set<std::array<int, 5>> seen;
                std::vector<char> repeat(todo.size());
                for (size_t t = 0; t < todo.size(); t++) repeat[t] = !seen.insert(pose[t]).second;
                each([&](int t) {
                    if (repeat[t]) return;
                    Link l = G.smallerSecond(links[todo[t]]);
                    const Group& A = G.list[G.of[l.a / 4]];
                    Group T = attach(A, G.list[G.of[l.b / 4]], l);
                    if (!fits(A, T)) return;
                    Sum s = contact(A, T);
                    memo[todo[t]].value = s.value() * (1 + 40.f / s.n);     // long joins are better evidence than short ones
                });
                float best = 1e9;
                Link chosen{};
                for (size_t x = 0; x < links.size(); x++) {
                    if (G.of[links[x].a / 4] == G.of[links[x].b / 4] || memo[x].value >= best) continue;
                    Link l = G.smallerSecond(links[x]);
                    if (memo[x].away < 0) { const Group& A = G.list[G.of[l.a / 4]]; memo[x].away = slidesAway(A, attach(A, G.list[G.of[l.b / 4]], l), l); }
                    if (!memo[x].away) best = memo[x].value, chosen = l;
                }
                if (best > 1e8) break;
                int A = G.of[chosen.a / 4], B = G.of[chosen.b / 4];
                Group T = attach(G.list[A], G.list[B], chosen);
                Sum sum = contact(G.list[A], T);
                Step s; s.kind = Step::Leftover; s.a = chosen.a; s.b = chosen.b; s.end = chosen.end; s.shift = chosen.shift; s.value = best;
                s.sizeA = G.list[A].size(); s.sizeB = G.list[B].size(); s.n = sum.n; s.devA = std::sqrt(sum.a / sum.n); s.devB = std::sqrt(sum.b / sum.n);
                log.push_back(s);
                G.join(A, B, T);
                version[A] = ++clock;
            }
            if (G.left > 1) for (auto& g : G.list) if (g.size() > 1) closeGaps(g);   // closing gaps can make room, so try once more
        }
    }

    // Puts every remaining piece into the hole where it fits best. slack: how many pixels too small a hole may be.
    void fillHoles(Group& out, std::vector<int> rest, int slack = TOL) const {
        while (!rest.empty()) {
            const int turns = opt.rotate ? 4 : 1, jobs = rest.size() * turns;
            std::vector<std::pair<float, Placed>> found(jobs, {1e9f, Placed{}});
            parallel(jobs, [&](int q) {
                Placed base = place(rest[q / turns], q % turns, 0, 0);
                for (auto& m : out) for (int c = 0; c < 8; c++) {
                    Placed z = base;
                    if (c < 4) z.y = c & 1 ? m.y - z.h : m.y + m.h, z.x = c & 2 ? m.x : m.x + m.w - z.w;
                    else z.x = c & 1 ? m.x - z.w : m.x + m.w, z.y = c & 2 ? m.y : m.y + m.h - z.h;
                    Group T{z};
                    if (!fits(out, T, slack)) continue;
                    Sum s = contact(out, T, slack);
                    float value = s.value() * (2 - (float)s.n / (2 * (z.w + z.h)));
                    if (value < found[q].first) found[q] = {value, z};
                }
            });
            int best = 0;
            for (int q = 1; q < jobs; q++) if (found[q].first < found[best].first) best = q;
            if (found[best].first > 1e8) return;
            Step s; s.kind = Step::Hole; s.piece = found[best].second.piece;
            log.push_back(s);
            out.push_back(found[best].second);
            rest.erase(rest.begin() + best / turns);
        }
    }

    // A strip joined to the wrong side sticks out of the page. Lay a page-sized frame where it holds the most pieces, take off
    // everything outside it, and put those pieces back into the holes.
    Group trimAndRefill(const Group& g, const std::vector<Step>& steps) const {
        const int SLACK = 12;
        size_t most = 0;
        Group kept;
        for (int flip = 0; flip < (opt.rotate ? 2 : 1); flip++) {
            int w = flip ? page.h : page.w, h = flip ? page.w : page.h;
            for (auto& l : g) for (auto& t : g) {
                Group in;
                for (auto& m : g) if (m.x >= l.x - SLACK && m.x + m.w <= l.x + w + SLACK && m.y >= t.y - SLACK && m.y + m.h <= t.y + h + SLACK) in.push_back(m);
                if (in.size() > most) most = in.size(), kept = in;
            }
        }
        std::vector<char> stays(N, 0);
        for (auto& m : kept) stays[m.piece] = 1;
        std::vector<int> rest;
        for (int i = 0; i < N; i++) if (!stays[i]) rest.push_back(i);
        log.clear();
        for (auto& s : steps) if (s.kind != Step::Hole && stays[s.a / 4] && stays[s.b / 4]) log.push_back(s);
        closeGaps(kept);
        fillHoles(kept, rest);
        closeGaps(kept);
        return kept;
    }

    // Every piece the same size: move the pieces onto a cw x ch grid, and put whatever does not fit there into the empty cells, best match first.
    Group snapToGrid(const Group& g, const std::vector<Step>& steps, int cw, int ch) const {
        const int cols = std::lround((double)page.w / cw), rows = std::lround((double)page.h / ch);
        if (cols * rows != N) return g;
        int upright = 0;
        for (auto& m : g) upright += (m.w > m.h) == (cw > ch) ? 1 : -1;
        Group from = opt.rotate && upright < 0 ? turnGroup(g, 1) : g, out;
        std::vector<int> cell(cols * rows, -1), most;
        size_t kept = 0;
        for (auto& l : from) for (auto& t : from) {                         // the grid position that keeps the most pieces
            std::vector<int> c(cols * rows, -1);
            size_t n = 0;
            for (int i = 0; i < (int)from.size(); i++) {
                int x = std::lround((double)(from[i].x - l.x) / cw), y = std::lround((double)(from[i].y - t.y) / ch);
                if (x < 0 || y < 0 || x >= cols || y >= rows || c[y * cols + x] >= 0 || std::abs(from[i].w - cw) > TOL + 2 || std::abs(from[i].h - ch) > TOL + 2) continue;
                c[y * cols + x] = i; n++;
            }
            if (n > kept) kept = n, cell = c;
        }
        std::vector<char> stays(N, 0);
        std::vector<int> rest, empty;
        for (int c = 0; c < cols * rows; c++) {
            if (cell[c] < 0) { empty.push_back(c); continue; }
            Placed m = from[cell[c]];
            m.x = c % cols * cw; m.y = c / cols * ch;
            stays[m.piece] = 1; out.push_back(m);
        }
        for (int i = 0; i < N; i++) if (!stays[i]) rest.push_back(i);
        log.clear();
        for (auto& s : steps) if (s.kind != Step::Hole && stays[s.a / 4] && stays[s.b / 4]) log.push_back(s);
        while (!rest.empty()) {
            float low = 2e9; int br = 0, be = 0; Placed chosen = place(rest[0], 0, empty[0] % cols * cw, empty[0] / cols * ch);
            for (int r = 0; r < (int)rest.size(); r++) for (int e = 0; e < (int)empty.size(); e++) for (int t = 0; t < (opt.rotate ? 4 : 1); t++) {
                Placed p = place(rest[r], t, empty[e] % cols * cw, empty[e] / cols * ch);
                if (std::abs(p.w - cw) > TOL + 2 || std::abs(p.h - ch) > TOL + 2) continue;
                Sum s = contact(out, Group{p}, 8);
                float v = s.n ? s.value() * (2 - (float)s.n / (2 * (cw + ch))) : 1e9;
                if (v < low) low = v, br = r, be = e, chosen = p;
            }
            Step s; s.kind = Step::Hole; s.piece = chosen.piece; log.push_back(s);
            out.push_back(chosen);
            rest.erase(rest.begin() + br); empty.erase(empty.begin() + be);
        }
        return out;
    }

    // Last repairs, on the layout that was chosen. Pieces around a hole may have drifted by a few pixels, so that nothing fits in it any more:
    // line them up, and if that is not enough, accept a tighter hole.
    void repair(Group& out) {
        std::vector<char> used(N, 0), isFilled(N, 0);
        for (auto& m : out) used[m.piece] = 1;
        std::vector<int> rest, filled;
        for (int i = 0; i < N; i++) if (!used[i]) rest.push_back(i);
        for (auto& s : bestLog) if (s.kind == Step::Hole) isFilled[s.piece] = 1;
        int shortest = INT_MAX;
        for (auto& p : pieces) shortest = std::min(shortest, std::min(p.turned[0].w, p.turned[0].h));
        for (int slack : {TOL, 10, 20, shortest / 3}) {
            if (rest.empty() || (slack > TOL && slack > shortest / 3)) continue;
            closeGaps(out);
            size_t before = out.size();
            fillHoles(out, rest, slack);
            for (size_t i = before; i < out.size(); i++) isFilled[out[i].piece] = 1, rest.erase(std::find(rest.begin(), rest.end(), out[i].piece));
        }
        for (int i = 0; i < (int)out.size(); i++) if (isFilled[out[i].piece]) filled.push_back(i);
        if (filled.empty()) return;
        swapFilled(out, filled);
        closeGaps(out);
        bestLog.erase(std::remove_if(bestLog.begin(), bestLog.end(), [](const Step& s) { return s.kind == Step::Hole; }), bestLog.end());
        for (int at : filled) {
            Group others = out;
            others.erase(others.begin() + at);
            Sum sum = contact(others, Group{out[at]}, 10);
            Step s; s.kind = Step::Hole; s.piece = out[at].piece; s.sizeA = bestLog.size() + 1; s.n = sum.n;
            if (sum.n) s.devA = std::sqrt(sum.a / sum.n), s.devB = std::sqrt(sum.b / sum.n), s.value = s.devA + s.devB;
            bestLog.push_back(s);
        }
    }

    // Pieces that went into holes were placed one at a time, so two of them can end up in each other's spot. Swap or turn them while that helps.
    void swapFilled(Group& out, const std::vector<int>& filled) const {
        const int F = std::min<int>(filled.size(), 40), turns = opt.rotate ? 4 : 1, SLACK = 10;
        auto cost = [&](const Placed& p, int skip1, int skip2) {            // against everything but the pieces being moved
            Sum s;
            for (int i = 0; i < (int)out.size(); i++) if (i != skip1 && i != skip2) touch(out[i], p, s, SLACK);
            return s;
        };
        auto same = [](const Placed& p, const Placed& q) { return std::abs(p.w - q.w) <= TOL && std::abs(p.h - q.h) <= TOL; };
        auto best = [&](int piece, const Placed& spot, int i, int j, Placed& chosen) {   // the best way to turn this piece in that spot
            float low = 1e9;
            for (int t = 0; t < turns; t++) {
                Placed p = place(piece, t, spot.x, spot.y);
                if (!same(p, spot)) continue;
                Sum s = cost(p, i, j);
                if (s.n && s.value() < low) low = s.value(), chosen = p;
            }
            return low;
        };
        for (int round = 0; round < 60; round++) {
            float gain = 1e-3; int gi = -1, gj = -1; Placed pi{}, pj{};
            for (int x = 0; x < F; x++) for (int y = x; y < F; y++) {
                int i = filled[x], j = filled[y];
                Sum si = cost(out[i], i, j), sj = cost(out[j], i, j);
                float now = si.value() + (i == j ? 0 : sj.value());
                if (!si.n || !sj.n) continue;
                Placed a{}, b{};
                float then = best(out[j].piece, out[i], i, j, a);
                if (i != j) then += best(out[i].piece, out[j], i, j, b);
                if (now - then > gain) gain = now - then, gi = i, gj = j, pi = a, pj = b;
            }
            if (gi < 0) return;
            out[gi] = pi;
            if (gj != gi) out[gj] = pj;
        }
    }

    Group build() const {
        log.clear();
        Groups G = joinSurest();
        mergeLeftovers(G);
        int big = 0;
        for (int i = 0; i < N; i++) if (G.list[i].size() > G.list[big].size()) big = i;
        Group out = G.list[big];
        std::vector<int> rest;
        for (int i = 0; i < N; i++) if (G.of[i] != big) rest.push_back(i);
        log.erase(std::remove_if(log.begin(), log.end(), [&](const Step& s) { return G.of[s.a / 4] != big; }), log.end());   // smaller groups were taken apart again
        fillHoles(out, rest);
        closeGaps(out);
        return out;
    }

    // ---------------------------------------------------------------- 4. the page can be any rectangle

    struct Quality { bool complete; double filled; float seams; };

    Quality judge(const Group& g) const {
        int x0 = INT_MAX, y0 = INT_MAX, x1 = INT_MIN, y1 = INT_MIN;
        extent(g, x0, y0, x1, y1);
        double used = 0;
        for (auto& m : g) used += (double)m.w * m.h;
        double filled = used / ((double)(x1 - x0) * (y1 - y0));
        Sum s;
        for (size_t a = 0; a < g.size(); a++) for (size_t b = a + 1; b < g.size(); b++) touch(g[a], g[b], s);
        return {(int)g.size() == N && filled > 0.97, filled * g.size() / N, s.value()};
    }

    // The total area is known but the shape is not. Try a square, then let the pieces show the shape, and keep the best result.
    Group tryPageShapes() {
        int square = std::lround(std::sqrt((double)area));
        page = {square, square, true};
        Group best = build();
        bestLog = log;
        auto bestPage = page;
        Quality q = judge(best);
        auto consider = [&](const Group& g) {
            Quality r = judge(g);
            if (r.complete != q.complete ? r.complete : r.complete ? r.seams < q.seams * 0.98 : r.filled > q.filled + 0.01) best = g, q = r, bestLog = log, bestPage = page;
        };
        int longest = 0;
        for (auto& p : pieces) longest = std::max(longest, std::max(p.turned[0].w, p.turned[0].h));
        int limit = std::max<long>(longest, area / std::max(1, longest)) * 1.03;
        page = {limit, limit, false};
        Groups G = joinSurest();                                            // no page limit: what shape do the sure matches make?
        int big = 0;
        for (int i = 0; i < N; i++) if (G.list[i].size() > G.list[big].size()) big = i;
        int x0 = INT_MAX, y0 = INT_MAX, x1 = INT_MIN, y1 = INT_MIN;
        extent(G.list[big], x0, y0, x1, y1);
        bool clear = judge(G.list[big]).complete;                           // the sure matches alone already make a full rectangle
        auto done = [&] { page = bestPage; repair(best); return best; };
        if (q.complete && !clear) return done();                              // the square works and nothing points to another shape
        std::vector<int> tried{square};
        for (int w : {x1 - x0, (int)std::lround((double)area / (y1 - y0))}) {
            int h = std::lround((double)area / std::max(1, w));
            bool again = std::max(w, h) < longest;                          // cannot even hold the longest piece
            for (int t : tried) again |= std::abs(t - w) <= (clear ? 0 : std::max(TOL, w / 50)) || (opt.rotate && std::abs(t - h) <= (clear ? 0 : std::max(TOL, h / 50)));
            if (again) continue;
            tried.push_back(w);
            page = {w, h, true};
            consider(build());
        }
        // Still pieces missing or holes left? When all pieces are the same size, the page must be a whole number of them each way. Try those.
        std::vector<int> shorts, longs;
        for (auto& p : pieces) shorts.push_back(std::min(p.turned[0].w, p.turned[0].h)), longs.push_back(std::max(p.turned[0].w, p.turned[0].h));
        std::sort(shorts.begin(), shorts.end()); std::sort(longs.begin(), longs.end());
        if (!q.complete && shorts.back() - shorts[0] <= TOL && longs.back() - longs[0] <= TOL) {
            std::vector<std::pair<double, std::pair<int, int>>> grids;
            for (int c = 1; c <= N; c++) if (N % c == 0) for (int t = 0; t < 2; t++) {
                int w = c * (t ? longs[N / 2] : shorts[N / 2]), h = N / c * (t ? shorts[N / 2] : longs[N / 2]);
                double shape = std::max((double)w / h, (double)h / w);
                if (shape <= 3) grids.push_back({shape, {w, h}});
            }
            std::sort(grids.begin(), grids.end());
            for (auto& g : grids) {
                if (q.complete) break;
                page = {g.second.first, g.second.second, true};
                consider(build());
                if (!q.complete) { page = {g.second.first, g.second.second, true}; consider(trimAndRefill(best, bestLog)); }
            }
            if (!q.complete) {                                              // still no luck: give every piece a place on the grid
                const Group before = best;
                const std::vector<Step> steps = bestLog;
                for (size_t k = 0; k < grids.size() && k < 6; k++) {
                    page = {grids[k].second.first, grids[k].second.second, true};
                    for (int t = 0; t < 2; t++) consider(snapToGrid(before, steps, t ? longs[N / 2] : shorts[N / 2], t ? shorts[N / 2] : longs[N / 2]));
                }
            }
        }
        return done();
    }

    void finish(Group& g, Result& r) const {
        if (opt.rotate) {                                                   // turn the whole picture so that most pieces were turned as little as possible
            double least = 1e18; int turn = 0;
            for (int k = 0; k < 4; k++) {
                double total = 0;
                for (auto& m : g) total += std::fabs(std::fmod(90.0 * (m.turn + k) - pieces[m.piece].angle + 3600 + 180, 360) - 180);
                if (total < least) least = total, turn = k;
            }
            g = turnGroup(g, turn);
        }
        int x0 = INT_MAX, y0 = INT_MAX, x1 = INT_MIN, y1 = INT_MIN;
        extent(g, x0, y0, x1, y1);
        for (auto& m : g) m.x -= x0, m.y -= y0;
        r.placed = g; r.width = x1 - x0; r.height = y1 - y0; r.complete = judge(g).complete;
    }
};

}  // namespace puzzle
