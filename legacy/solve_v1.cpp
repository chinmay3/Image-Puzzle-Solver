#include <thread>
#include <atomic>
#include <climits>
#include <cstdio>
#include <cstdint>
#include <cmath>
#include <vector>
#include <string>
#include <algorithm>
#include <chrono>
#include <array>
using namespace std;

const int W = 800, H = 800, TOL = 3;
#ifndef SEAM_EPS
#define SEAM_EPS 30.f
#endif
#ifndef FINAL_SHARP
#define FINAL_SHARP 1
#endif
#ifndef BLUR
#define BLUR 1.5f
#endif
#ifndef SHIFT
#define SHIFT 1
#endif

struct Img {
    int w = 0, h = 0;
    vector<float> d;
    Img() {}
    Img(int w_, int h_) : w(w_), h(h_), d((size_t)w_ * h_ * 3, 0.f) {}
    float* at(int y, int x) { return &d[((size_t)y * w + x) * 3]; }
};

struct Piece {
    Img var[4];
    Img bvar[4];
    double cx, cy;
    double ang;
};

Img blur(Img& P, float sigma) {
    if (sigma <= 0) return P;
    int r = (int)ceil(2.5 * sigma);
    vector<float> k(2 * r + 1); float ks = 0;
    for (int i = -r; i <= r; i++) ks += k[i + r] = exp(-i * i / (2 * sigma * sigma));
    for (auto& v : k) v /= ks;
    Img T(P.w, P.h), O(P.w, P.h);
    for (int y = 0; y < P.h; y++) for (int x = 0; x < P.w; x++) for (int c = 0; c < 3; c++) {
        float s = 0; for (int i = -r; i <= r; i++) s += k[i + r] * P.at(y, min(max(x + i, 0), P.w - 1))[c];
        T.at(y, x)[c] = s;
    }
    for (int y = 0; y < P.h; y++) for (int x = 0; x < P.w; x++) for (int c = 0; c < 3; c++) {
        float s = 0; for (int i = -r; i <= r; i++) s += k[i + r] * T.at(min(max(y + i, 0), P.h - 1), x)[c];
        O.at(y, x)[c] = s;
    }
    return O;
}

Img rotcw(Img& P) {
    Img Q(P.h, P.w);
    for (int r = 0; r < Q.h; r++)
        for (int c = 0; c < Q.w; c++) {
            float* s = P.at(P.h - 1 - c, r); float* t = Q.at(r, c);
            t[0] = s[0]; t[1] = s[1]; t[2] = s[2];
        }
    return Q;
}

vector<Piece> extract(Img& img) {
    vector<uint8_t> m(W * H);
    for (int i = 0; i < W * H; i++) {
        float* p = &img.d[i * 3];
        m[i] = max(p[0], max(p[1], p[2])) > 10;
    }
    vector<int> lab(W * H, -1);
    vector<Piece> out;
    for (int s = 0; s < W * H; s++) {
        if (!m[s] || lab[s] >= 0) continue;
        vector<int> comp{s}; lab[s] = 1;
        for (size_t q = 0; q < comp.size(); q++) {
            int y = comp[q] / W, x = comp[q] % W;
            for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
                int yy = y + dy, xx = x + dx;
                if (yy < 0 || xx < 0 || yy >= H || xx >= W) continue;
                int j = yy * W + xx;
                if (m[j] && lab[j] < 0) { lab[j] = 1; comp.push_back(j); }
            }
        }
        if (comp.size() < 200) continue;
        vector<pair<double,double>> bp;
        int x0 = W, y0 = H, x1 = 0, y1 = 0;
        for (int j : comp) {
            int y = j / W, x = j % W;
            x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y);
            bool b = false;
            for (int k = 0; k < 4 && !b; k++) {
                int yy = y + (k == 0) - (k == 1), xx = x + (k == 2) - (k == 3);
                if (yy < 0 || xx < 0 || yy >= H || xx >= W || !m[yy * W + xx]) b = true;
            }
            if (b) bp.push_back({(double)x, (double)y});
        }
        auto box = [&](double th, double& a1, double& b1, double& a2, double& b2) {
            double c = cos(th * M_PI / 180), sn = sin(th * M_PI / 180);
            a1 = a2 = 1e9; b1 = b2 = -1e9;
            for (auto& p : bp) {
                double u = p.first * c + p.second * sn, v = -p.first * sn + p.second * c;
                a1 = min(a1, u); b1 = max(b1, u); a2 = min(a2, v); b2 = max(b2, v);
            }
            return (b1 - a1) * (b2 - a2);
        };
        double best = 1e18, bth = 0, a1, b1, a2, b2;
        for (double th = 0; th < 90; th += 0.5) { double A = box(th, a1, b1, a2, b2); if (A < best) best = A, bth = th; }
        double c0 = bth;
        for (double th = c0 - 0.5; th <= c0 + 0.5; th += 0.02) { double A = box(th, a1, b1, a2, b2); if (A < best) best = A, bth = th; }
        bth = fmod(bth + 90, 90);
        Piece P;
        Img U;
        if (bth < 0.3 || bth > 89.7) {
            U = Img(x1 - x0 + 1, y1 - y0 + 1);
            for (int y = 0; y < U.h; y++) for (int x = 0; x < U.w; x++) {
                float* s = img.at(y0 + y, x0 + x); float* t = U.at(y, x);
                t[0] = s[0]; t[1] = s[1]; t[2] = s[2];
            }
            P.cx = x0 + U.w / 2.0 - 0.5; P.cy = y0 + U.h / 2.0 - 0.5; P.ang = 0;
        } else {
            box(bth, a1, b1, a2, b2);
            double c = cos(bth * M_PI / 180), sn = sin(bth * M_PI / 180);
            int w = (int)lround(b1 - a1), h = (int)lround(b2 - a2);
            double mu = (a1 + b1) / 2, mv = (a2 + b2) / 2;
            P.cx = mu * c - mv * sn; P.cy = mu * sn + mv * c; P.ang = bth;
            U = Img(w, h);
            for (int v = 0; v < h; v++) for (int u = 0; u < w; u++) {
                double du = u + 0.5 - w / 2.0, dv = v + 0.5 - h / 2.0;
                double sx = P.cx + du * c - dv * sn, sy = P.cy + du * sn + dv * c;
                int ix = (int)floor(sx), iy = (int)floor(sy);
                double fx = sx - ix, fy = sy - iy;
                float* t = U.at(v, u);
                for (int ch = 0; ch < 3; ch++) {
                    auto g = [&](int yy, int xx) { yy = min(max(yy, 0), H - 1); xx = min(max(xx, 0), W - 1); return img.at(yy, xx)[ch]; };
                    t[ch] = (1 - fy) * ((1 - fx) * g(iy, ix) + fx * g(iy, ix + 1)) + fy * ((1 - fx) * g(iy + 1, ix) + fx * g(iy + 1, ix + 1));
                }
            }
            for (int k = 1; k >= 0; k--) {
                for (int x = 0; x < w; x++) for (int ch = 0; ch < 3; ch++) {
                    U.at(k, x)[ch] = U.at(k + 1, x)[ch]; U.at(h - 1 - k, x)[ch] = U.at(h - 2 - k, x)[ch];
                }
                for (int y = 0; y < h; y++) for (int ch = 0; ch < 3; ch++) {
                    U.at(y, k)[ch] = U.at(y, k + 1)[ch]; U.at(y, w - 1 - k)[ch] = U.at(y, w - 2 - k)[ch];
                }
            }
        }
        P.var[0] = U;
        P.bvar[0] = blur(U, BLUR);
        for (int k = 1; k < 4; k++) P.var[k] = rotcw(P.var[k - 1]), P.bvar[k] = rotcw(P.bvar[k - 1]);
        out.push_back(P);
    }
    return out;
}

struct Placed { int i, k, y, x; };

struct Board {
    int S;
    Img canvas;
    vector<uint8_t> occ;
    vector<int> id;
    vector<array<int, 4>> rects;
    int cur = 0;
    int nput = 0;
    Board(int S_) : S(S_), canvas(S_, S_), occ(S_ * S_, 0), id(S_ * S_, -1) {}
    static float pe(float* r0, float* r1, float* r2) {
        float s = 0; for (int c = 0; c < 3; c++) s += fabsf(2 * r1[c] - r0[c] - r2[c]); return s;
    }
    double ratioCost() {
        int M = nput;
        vector<double> sm(M * M, 0), in(M * M, 0); vector<int> len(M * M, 0);
        for (int y = 0; y < S; y++) for (int x = 3; x + 4 < S; x++) {
            int a = id[y * S + x], b = id[y * S + x + 1];
            if (a < 0 || b < 0 || a == b) continue;
            auto P = [&](int xx) { return canvas.at(y, xx); };
            sm[a * M + b] += (pe(P(x - 1), P(x), P(x + 1)) + pe(P(x), P(x + 1), P(x + 2))) / 2;
            in[a * M + b] += (pe(P(x - 3), P(x - 2), P(x - 1)) + pe(P(x - 2), P(x - 1), P(x)) + pe(P(x + 1), P(x + 2), P(x + 3)) + pe(P(x + 2), P(x + 3), P(x + 4))) / 4;
            len[a * M + b]++;
        }
        for (int y = 3; y + 4 < S; y++) for (int x = 0; x < S; x++) {
            int a = id[y * S + x], b = id[(y + 1) * S + x];
            if (a < 0 || b < 0 || a == b) continue;
            auto P = [&](int yy) { return canvas.at(yy, x); };
            sm[a * M + b] += (pe(P(y - 1), P(y), P(y + 1)) + pe(P(y), P(y + 1), P(y + 2))) / 2;
            in[a * M + b] += (pe(P(y - 3), P(y - 2), P(y - 1)) + pe(P(y - 2), P(y - 1), P(y)) + pe(P(y + 1), P(y + 2), P(y + 3)) + pe(P(y + 2), P(y + 3), P(y + 4))) / 4;
            len[a * M + b]++;
        }
        double tot = 0; long n = 0;
        for (int i = 0; i < M * M; i++) if (len[i] > 0) { tot += len[i] * sm[i] / (in[i] + 1e-3); n += len[i]; }
        return n ? tot / n : 1e18;
    }
    bool hits(int y0, int x0, int y1, int x1) {
        if (y1 <= y0 || x1 <= x0) return false;
        for (auto& r : rects) if (y0 < r[2] && r[0] < y1 && x0 < r[3] && r[1] < x1) return true;
        return false;
    }
    bool firstEmpty(int& ry, int& rx) {
        for (int i = cur; i < S * S; i++) {
            int y = i / S, x = i % S;
            if (occ[i] || y + 5 > S || x + 5 > S) continue;
            bool free = true;
            for (int dy = 0; dy < 5 && free; dy++) for (int dx = 0; dx < 5; dx++)
                if (occ[(y + dy) * S + x + dx]) { free = false; break; }
            if (free) { cur = i; ry = y; rx = x; return true; }
        }
        cur = S * S;
        return false;
    }
    void put(Img& Q, int y, int x) {
        int hh = min(Q.h, S - y), ww = min(Q.w, S - x);
        for (int r = 0; r < hh; r++) for (int c = 0; c < ww; c++) {
            float* s = Q.at(r, c); float* t = canvas.at(y + r, x + c);
            t[0] = s[0]; t[1] = s[1]; t[2] = s[2];
            occ[(y + r) * S + x + c] = 1;
            id[(y + r) * S + x + c] = nput;
        }
        nput++;
        rects.push_back({y, x, y + hh, x + ww});
    }
    static float seam(float* a1, float* a2, float* q1, float* q2) {
        float s = 0, g = 0;
        for (int c = 0; c < 3; c++) {
            s += fabsf(2 * a1[c] - a2[c] - q1[c]) + fabsf(2 * q1[c] - q2[c] - a1[c]);
            g += fabsf(a1[c] - a2[c]) + fabsf(q1[c] - q2[c]);
        }
        return s / (g + SEAM_EPS);
    }
    bool cost(Img& Q, int y, int x, double& out) {
        if (y + Q.h > S + TOL || x + Q.w > S + TOL) return false;
        int hh = min(Q.h, S - y), ww = min(Q.w, S - x);
        if (hits(y + TOL, x + TOL, y + hh - TOL, x + ww - TOL)) return false;
        double tot = 0; int n = 0;
        if (y >= 2) for (int c = 0; c < ww; c++)
            if (occ[(y - 1) * S + x + c] && occ[(y - 2) * S + x + c]) {
                float b_ = 1e9;
                for (int d = -SHIFT; d <= SHIFT; d++) { int xx = x + c + d;
                    if (xx >= 0 && xx < S && occ[(y - 1) * S + xx] && occ[(y - 2) * S + xx])
                        b_ = min(b_, seam(canvas.at(y - 1, xx), canvas.at(y - 2, xx), Q.at(0, c), Q.at(1, c))); }
                tot += b_; n++;
            }
        if (x >= 2) for (int r = 0; r < hh; r++)
            if (occ[(y + r) * S + x - 1] && occ[(y + r) * S + x - 2]) {
                float b_ = 1e9;
                for (int d = -SHIFT; d <= SHIFT; d++) { int yy = y + r + d;
                    if (yy >= 0 && yy < S && occ[yy * S + x - 1] && occ[yy * S + x - 2])
                        b_ = min(b_, seam(canvas.at(yy, x - 1), canvas.at(yy, x - 2), Q.at(r, 0), Q.at(r, 1))); }
                tot += b_; n++;
            }
        if (n == 0) return false;
        out = tot / n;
        return true;
    }
};

int main(int argc, char** argv) {
    if (argc < 3) { fprintf(stderr, "usage: %s input.rgb out_prefix [--rotate|--translate] [--threads N] [--noanim]\n", argv[0]); return 1; }
    string in = argv[1], outp = argv[2];
    bool allowRot = in.find("rotate") != string::npos, anim = true;
    int threads = max(1u, thread::hardware_concurrency());
    for (int a = 3; a < argc; a++) {
        string s = argv[a];
        if (s == "--rotate" || s == "rotate") allowRot = true;
        else if (s == "--translate") allowRot = false;
        else if (s == "--noanim") anim = false;
        else if (s == "--threads" && a + 1 < argc) threads = max(1, atoi(argv[++a]));
    }

    Img img(W, H);
    {
        FILE* f = fopen(in.c_str(), "rb");
        if (!f) { perror("open"); return 1; }
        vector<uint8_t> raw(W * H * 3);
        if (fread(raw.data(), 1, raw.size(), f) != raw.size()) { fprintf(stderr, "short read\n"); return 1; }
        fclose(f);
        for (int c = 0; c < 3; c++) for (int i = 0; i < W * H; i++) img.d[i * 3 + c] = raw[c * W * H + i];
    }

    auto t0 = chrono::steady_clock::now();
    vector<Piece> pcs = extract(img);
    int N = pcs.size();
    long area = 0;
    for (auto& p : pcs) area += (long)p.var[0].w * p.var[0].h;
    int S = (int)lround(sqrt((double)area));
    vector<int> rots = allowRot ? vector<int>{0, 1, 2, 3} : vector<int>{0};

    vector<pair<int, int>> jobs;
    for (int i0 = 0; i0 < N; i0++) for (int k0 : rots) jobs.push_back({i0, k0});
    struct Best { double tot = 1e18; int job = INT_MAX; vector<Placed> pl; };
    vector<Best> best(threads);
    atomic<int> next{0};
    auto worker = [&](int t) {
        for (int j; (j = next++) < (int)jobs.size();) {
            auto [i0, k0] = jobs[j];
            Board B(S);
            B.put(pcs[i0].bvar[k0], 0, 0);
            vector<Placed> pl{{i0, k0, 0, 0}};
            vector<bool> used(N, false); used[i0] = true;
            bool ok = true;
            for (int step = 1; step < N && ok; step++) {
                int y, x;
                if (!B.firstEmpty(y, x)) { ok = false; break; }
                double bc = 1e18; int bi = -1, bk = 0;
                for (int i = 0; i < N; i++) if (!used[i]) for (int k : rots) {
                    double c;
                    if (B.cost(pcs[i].bvar[k], y, x, c) && c < bc) bc = c, bi = i, bk = k;
                }
                if (bi < 0) { ok = false; break; }
                B.put(pcs[bi].bvar[bk], y, x);
                pl.push_back({bi, bk, y, x}); used[bi] = true;
            }
            int ty, tx;
            if (!ok || B.firstEmpty(ty, tx)) continue;
            double tot = FINAL_SHARP ? [&] { Board C(S); for (auto& p : pl) C.put(pcs[p.i].var[p.k], p.y, p.x); return C.ratioCost(); }() : B.ratioCost();
            if (tot < best[t].tot || (tot == best[t].tot && j < best[t].job)) best[t] = {tot, j, pl};
        }
    };
    vector<thread> pool;
    for (int t = 0; t < threads; t++) pool.emplace_back(worker, t);
    for (auto& th : pool) th.join();
    double bestTot = 1e18; int bestJob = INT_MAX; vector<Placed> bestPl; Img bestCanvas;
    for (auto& b : best)
        if (b.tot < bestTot || (b.tot == bestTot && b.job < bestJob)) bestTot = b.tot, bestJob = b.job, bestPl = b.pl;
    double solveSec = chrono::duration<double>(chrono::steady_clock::now() - t0).count();
    if (bestPl.empty()) {
        FILE* jf = fopen((outp + ".json").c_str(), "w");
        fprintf(jf, "{\"S\": %d, \"failed\": true, \"solve_sec\": %.4f, \"threads\": %d, \"placements\": []}\n", S, solveSec, threads);
        fclose(jf);
        printf("%s: FAILED (%d pieces) solve %.3fs\n", in.c_str(), N, solveSec);
        return 1;
    }
    { Board B(S); for (auto& p : bestPl) B.put(pcs[p.i].var[p.k], p.y, p.x); bestCanvas = B.canvas; }

    int bg = 0;
    if (allowRot) {
        double bs = 1e18;
        for (int g = 0; g < 4; g++) {
            double s = 0;
            for (auto& p : bestPl) { double d = fmod(90.0 * (p.k + g) - pcs[p.i].ang + 3600 + 180, 360) - 180; s += fabs(d); }
            if (s < bs) bs = s, bg = g;
        }
        for (int g = 0; g < bg; g++) {
            for (auto& p : bestPl) {
                Img& Q = pcs[p.i].var[p.k];
                int ny = p.x, nx = S - p.y - Q.h;
                p.y = ny; p.x = max(nx, 0); p.k = (p.k + 1) % 4;
            }
            bestCanvas = rotcw(bestCanvas);
        }
    }

    {
        FILE* jf = fopen((outp + ".json").c_str(), "w");
        fprintf(jf, "{\"S\": %d, \"failed\": false, \"cost\": %.5f, \"rot\": %d, \"solve_sec\": %.4f, \"threads\": %d, \"placements\": [", S, bestTot, bg, solveSec, threads);
        for (size_t j = 0; j < bestPl.size(); j++) {
            auto& p = bestPl[j]; Piece& pc = pcs[p.i]; Img& Q = pc.var[p.k];
            fprintf(jf, "%s{\"cx\": %.2f, \"cy\": %.2f, \"ang\": %.3f, \"k\": %d, \"x\": %d, \"y\": %d, \"w\": %d, \"h\": %d}",
                    j ? ", " : "", pc.cx, pc.cy, pc.ang, p.k, p.x, p.y, Q.w, Q.h);
        }
        fprintf(jf, "]}\n");
        fclose(jf);
    }

    {
        string cmd = "ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s " + to_string(S) + "x" + to_string(S) + " -i - '" + outp + "_solved.png'";
        FILE* f = popen(cmd.c_str(), "w");
        vector<uint8_t> buf(S * S * 3);
        for (size_t i = 0; i < buf.size(); i++) buf[i] = (uint8_t)min(255.f, max(0.f, bestCanvas.d[i]));
        fwrite(buf.data(), 1, buf.size(), f);
        pclose(f);
    }

    if (anim) {
        struct Tr { Img* P; double c0x, c0y, a0, c1x, c1y, a1; };
        vector<Tr> tr;
        double off = (W - S) / 2.0;
        for (auto& p : bestPl) {
            Piece& pc = pcs[p.i];
            Img& Q = pc.var[p.k];
            double a1 = 90.0 * p.k;
            a1 = pc.ang + fmod(a1 - pc.ang + 3600 + 180, 360) - 180;
            tr.push_back({&pc.var[0], pc.cx, pc.cy, pc.ang, off + p.x + Q.w / 2.0 - 0.5, off + p.y + Q.h / 2.0 - 0.5, a1});
        }
        string cmd = "ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 800x800 -r 30 -i - -pix_fmt yuv420p -vcodec libx264 '" + outp + ".mp4'";
        FILE* f = popen(cmd.c_str(), "w");
        vector<uint8_t> F(W * H * 3);
        auto frame = [&](vector<double> ts) {
            fill(F.begin(), F.end(), 0);
            for (size_t j = 0; j < tr.size(); j++) {
                double t = ts[j]; t = t * t * (3 - 2 * t);
                Tr& T = tr[j]; Img& P = *T.P;
                double cx = T.c0x + (T.c1x - T.c0x) * t, cy = T.c0y + (T.c1y - T.c0y) * t, a = (T.a0 + (T.a1 - T.a0) * t) * M_PI / 180;
                double c = cos(a), s = sin(a), R = hypot(P.w, P.h) / 2 + 2;
                for (int y = max(0, (int)(cy - R)); y < min(H, (int)(cy + R) + 1); y++)
                    for (int x = max(0, (int)(cx - R)); x < min(W, (int)(cx + R) + 1); x++) {
                        double dx = x - cx, dy = y - cy;
                        double u = dx * c + dy * s + P.w / 2.0 - 0.5, v = -dx * s + dy * c + P.h / 2.0 - 0.5;
                        int iu = (int)lround(u), iv = (int)lround(v);
                        if (iu < 0 || iv < 0 || iu >= P.w || iv >= P.h) continue;
                        float* p = P.at(iv, iu);
                        for (int ch = 0; ch < 3; ch++) F[(y * W + x) * 3 + ch] = (uint8_t)min(255.f, max(0.f, p[ch]));
                    }
            }
            fwrite(F.data(), 1, F.size(), f);
        };
        int n = tr.size(), per = 20, stagger = 8, total = stagger * (n - 1) + per;
        for (int i = 0; i < 30; i++) frame(vector<double>(n, 0));
        for (int fr = 0; fr <= total; fr++) {
            vector<double> ts(n);
            for (int j = 0; j < n; j++) ts[j] = min(1.0, max(0.0, (fr - j * stagger) / (double)per));
            frame(ts);
        }
        for (int i = 0; i < 60; i++) frame(vector<double>(n, 1));
        pclose(f);
    }
    printf("%s: %d pieces, %dx%d, cost %.2f, rot %d, solve %.3fs, threads %d\n", in.c_str(), N, S, S, bestTot, bg, solveSec, threads);
}
