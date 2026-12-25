// Command line for the puzzle solver.   ./solve pieces.png out/result [--rotate] [--threads N] [--slide N] [--video]
#include "solver.h"
#include <cstdio>
#include <cstdlib>
#include <string>
using namespace std;
using puzzle::Image;

static string quoted(const string& s) { string q = "'"; for (char c : s) q += c == '\'' ? string("'\\''") : string(1, c); return q + "'"; }
static bool endsWith(const string& s, const string& e) { return s.size() >= e.size() && s.compare(s.size() - e.size(), e.size(), e) == 0; }

// .rgb: raw 800 x 800, all red values, then green, then blue. Anything else is a picture file, read with ffmpeg.
static bool read(const string& path, Image& img) {
    vector<uint8_t> raw;
    if (endsWith(path, ".rgb")) {
        const int S = 800;
        raw.resize(S * S * 3);
        FILE* f = fopen(path.c_str(), "rb");
        if (!f) return false;
        bool ok = fread(raw.data(), 1, raw.size(), f) == raw.size();
        fclose(f);
        if (!ok) return false;
        img = Image(S, S);
        for (int c = 0; c < 3; c++) for (int i = 0; i < S * S; i++) img.data[i * 3 + c] = raw[c * S * S + i];
        return true;
    }
    FILE* f = popen(("ffmpeg -loglevel error -i " + quoted(path) + " -frames:v 1 -f image2pipe -vcodec ppm -").c_str(), "r");
    int w, h, top;
    if (!f) return false;
    if (fscanf(f, "P6 %d %d %d", &w, &h, &top) != 3 || top != 255) { pclose(f); return false; }
    fgetc(f);
    raw.resize((size_t)w * h * 3);
    bool ok = fread(raw.data(), 1, raw.size(), f) == raw.size();
    pclose(f);
    if (!ok) return false;
    img = Image(w, h);
    copy(raw.begin(), raw.end(), img.data.begin());
    return true;
}

static vector<uint8_t> bytes(const Image& img) {
    vector<uint8_t> b(img.data.size());
    for (size_t i = 0; i < b.size(); i++) b[i] = (uint8_t)min(255.f, max(0.f, img.data[i]));
    return b;
}

static void writePicture(const Image& img, const string& path) {
    FILE* f = popen(("ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s " + to_string(img.w) + "x" + to_string(img.h) + " -i - " + quoted(path)).c_str(), "w");
    vector<uint8_t> b = bytes(img);
    fwrite(b.data(), 1, b.size(), f);
    pclose(f);
}

static void writeAnswer(const puzzle::Solver& s, const puzzle::Result& r, const string& path) {
    FILE* f = fopen(path.c_str(), "w");
    if (!f) { perror(path.c_str()); exit(1); }
    fprintf(f, "{\"S\": %d, \"width\": %d, \"height\": %d, \"complete\": %s, \"solve_sec\": %.5f, \"cut_ms\": %.3f, \"score_ms\": %.3f, \"sort_ms\": %.3f, \"join_ms\": %.3f, \"placements\": [",
            r.width, r.width, r.height, r.complete ? "true" : "false", r.totalMs / 1000, r.cutMs, r.scoreMs, r.sortMs, r.joinMs);
    for (size_t j = 0; j < r.placed.size(); j++) {
        auto& m = r.placed[j];
        auto& p = s.pieces[m.piece];
        fprintf(f, "%s{\"cx\": %.2f, \"cy\": %.2f, \"ang\": %.3f, \"k\": %d, \"x\": %d, \"y\": %d, \"w\": %d, \"h\": %d}", j ? ", " : "", p.cx, p.cy, p.angle, m.turn, m.x, m.y, m.w, m.h);
    }
    fprintf(f, "]}\n");
    fclose(f);
}

// Pieces fly from where they lay to where they belong.
static void writeVideo(const puzzle::Solver& s, const puzzle::Result& r, int W, int H, const string& path) {
    W += W % 2; H += H % 2;
    struct Move { const Image* img; double x0, y0, a0, x1, y1, a1; };
    vector<Move> moves;
    for (auto& m : r.placed) {
        auto& p = s.pieces[m.piece];
        double end = p.angle + fmod(90.0 * m.turn - p.angle + 3600 + 180, 360) - 180;
        moves.push_back({&p.turned[0], p.cx, p.cy, p.angle, (W - r.width) / 2.0 + m.x + m.w / 2.0 - 0.5, (H - r.height) / 2.0 + m.y + m.h / 2.0 - 0.5, end});
    }
    FILE* f = popen(("ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s " + to_string(W) + "x" + to_string(H) + " -r 30 -i - -pix_fmt yuv420p -vcodec libx264 " + quoted(path)).c_str(), "w");
    vector<uint8_t> frame((size_t)W * H * 3);
    const int n = moves.size(), each = 20, gap = 8, last = gap * (n - 1) + each;
    for (int t = -30; t <= last + 60; t++) {
        fill(frame.begin(), frame.end(), 0);
        for (int j = 0; j < n; j++) {
            const Move& m = moves[j];
            double u = min(1.0, max(0.0, (t - j * gap) / (double)each));
            u = u * u * (3 - 2 * u);
            double cx = m.x0 + (m.x1 - m.x0) * u, cy = m.y0 + (m.y1 - m.y0) * u, a = (m.a0 + (m.a1 - m.a0) * u) * M_PI / 180, c = cos(a), q = sin(a), R = hypot(m.img->w, m.img->h) / 2 + 2;
            for (int y = max(0, (int)(cy - R)); y < min(H, (int)(cy + R) + 1); y++) for (int x = max(0, (int)(cx - R)); x < min(W, (int)(cx + R) + 1); x++) {
                int iu = lround((x - cx) * c + (y - cy) * q + m.img->w / 2.0 - 0.5), iv = lround(-(x - cx) * q + (y - cy) * c + m.img->h / 2.0 - 0.5);
                if (iu < 0 || iv < 0 || iu >= m.img->w || iv >= m.img->h) continue;
                const float* p = m.img->at(iv, iu);
                for (int k = 0; k < 3; k++) frame[((size_t)y * W + x) * 3 + k] = (uint8_t)min(255.f, max(0.f, p[k]));
            }
        }
        fwrite(frame.data(), 1, frame.size(), f);
    }
    pclose(f);
}

int main(int argc, char** argv) {
    if (argc < 3) {
        fprintf(stderr, "usage: %s pieces.png out/result [options]\n"
                        "  --rotate       pieces may be tilted or turned (also on when the file name has \"rotate\" in it)\n"
                        "  --translate    pieces are all upright\n"
                        "  --slide N      strips may be up to N pixels out of line with each other\n"
                        "  --threads N    default: up to 4\n"
                        "  --video        also save result.mp4, showing the pieces fly into place\n"
                        "  --json-only    save only result.json\n", argv[0]);
        return 1;
    }
    string in = argv[1], out = argv[2];
    puzzle::Options opt;
    opt.rotate = in.substr(in.find_last_of('/') + 1).find("rotate") != string::npos;
    bool video = false, picture = true;
    for (int i = 3; i < argc; i++) {
        string a = argv[i];
        if (a == "--rotate") opt.rotate = true;
        else if (a == "--translate") opt.rotate = false;
        else if (a == "--video") video = true;
        else if (a == "--json-only") picture = false;
        else if (a == "--slide" && i + 1 < argc) opt.slide = atoi(argv[++i]);
        else if (a == "--threads" && i + 1 < argc) opt.threads = atoi(argv[++i]);
        else { fprintf(stderr, "unknown option: %s\n", a.c_str()); return 1; }
    }
    Image img;
    if (!read(in, img)) { fprintf(stderr, "could not read %s\n", in.c_str()); return 1; }
    puzzle::Solver solver(opt);
    puzzle::Result r = solver.solve(img);
    if (r.placed.empty()) { fprintf(stderr, "no pieces found in %s: they must lie on a black background\n", in.c_str()); return 1; }
    writeAnswer(solver, r, out + ".json");
    if (picture) writePicture(solver.draw(r), out + "_solved.png");
    if (video) writeVideo(solver, r, img.w, img.h, out + ".mp4");
    printf("%s: %zu of %zu pieces, %dx%d, %s, %.1f ms (cut out %.1f, score %.1f, sort %.1f, join %.1f)\n", in.c_str(), r.placed.size(), solver.pieces.size(), r.width, r.height,
           r.complete ? "complete" : "not complete", r.totalMs, r.cutMs, r.scoreMs, r.sortMs, r.joinMs);
}
