import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
/* global makeCuts, cutPieces, solve, setPageSize, COLS, ROWS, CW, CH, PAGE_W, PAGE_H, PAGE_IMAGE */

const $ = id => document.getElementById(id), status = t => { if ($('status').textContent !== t) $('status').textContent = t; };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const N = 108, M = 12, K = .9 / 864;                            // K: metres per page pixel, so a full page is 0.9 x 1.2 m
let SHEET_W, SHEET_H;                                           // size of the current page in metres
const TOP = 1.13, EXIT = .87, CUT = 1.0;  // heights of the shredder's slot, outlet and blades
const REST_Y = TOP + .2, DESK_Z = 1.95;                         // page hangs here at first; it is rebuilt here, on the floor
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const ease = t => { t = clamp(t); return t * t * t * (t * (6 * t - 15) + 10); };
const out = t => 1 - (1 - clamp(t)) ** 3;
const V = (x, y, z) => new THREE.Vector3(x, y, z), Q = (x, y, z, o = 'YXZ') => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, o));

start().catch(e => { console.error(e); status('This scene needs WebGL, which this browser has turned off.'); });

async function start() {
  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.localClippingEnabled = true;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, .1, 40);
  { // studio backdrop: one soft pool of light, no horizon
    const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 }), g = c.getContext('2d'), d = g.createRadialGradient(256, 195, 0, 256, 195, 420);
    [[0, '#dadada'], [.4, '#c8c8c8'], [1, '#9a9a9a']].forEach(a => d.addColorStop(...a)); g.fillStyle = d; g.fillRect(0, 0, 512, 512);
    scene.background = new THREE.CanvasTexture(c); scene.background.colorSpace = THREE.SRGBColorSpace;
  }
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .03).texture; scene.environmentIntensity = .42;

  // The page on show: the built-in report, or a photo the visitor picks. A photo is only ever drawn here, in the browser.
  let grey; const page = { value: null };
  const load = async src => { const i = new Image(); i.src = src; await i.decode(); return i; };
  function readPage(img, isPhoto) {
    const w0 = img.naturalWidth, h0 = img.naturalHeight, ratio = isPhoto ? clamp(w0 / h0, .5, 2) : .75;
    const w1 = Math.min(864, 1152 * ratio); setPageSize(w1, w1 / ratio); const w = PAGE_W, h = PAGE_H; SHEET_W = w * K; SHEET_H = h * K;
    const draw = scale => {
      const c = Object.assign(document.createElement('canvas'), { width: w * scale, height: h * scale }), g = c.getContext('2d', { willReadFrequently: scale === 1 }), m = isPhoto ? 26 * scale : 0;
      const f = Math.min((c.width - 2 * m) / w0, (c.height - 2 * m) / h0), dw = w0 * f, dh = h0 * f;
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data;                 // print it in black and white
      for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = p[i] * .299 + p[i + 1] * .587 + p[i + 2] * .114;
      g.putImageData(d, 0, 0); return [c, p];
    };
    const small = draw(1)[1]; grey = new Uint8Array(w * h).map((_, i) => small[i * 4]);
    page.value?.dispose(); page.value = new THREE.CanvasTexture(draw(2)[0]);
    Object.assign(page.value, { colorSpace: THREE.SRGBColorSpace, anisotropy: renderer.capabilities.getMaxAnisotropy(), flipY: false });
  }
  readPage(await load(PAGE_IMAGE), false);

  // ---------- light and floor
  const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(-1.9, 3.9, 4.7); sun.target.position.set(0, .3, .8); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -2.6, right: 2.6, top: 2.8, bottom: -2.2, near: 1, far: 11 });
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 6; sun.shadow.bias = -.0008; sun.shadow.normalBias = .012;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xffffff, 0xb0b0b0, .98));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: .3 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  // ---------- shredder
  const black = new THREE.MeshStandardMaterial({ color: 0x131313, roughness: .42, metalness: .25 }), matte = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: .75 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9c9c9, roughness: .28, metalness: .95 }), hole = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const lamp = new THREE.MeshBasicMaterial({ color: 0x555555 });
  const machine = new THREE.Group(); scene.add(machine);
  const box = (w, h, d, x, y, z, mat, r = .008) => { const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; machine.add(m); return m; };
  box(1.2, .25, .32, 0, 1.0, 0, black, .022);                                        // housing
  for (const s of [-1, 1]) {
    box(.012, .252, .322, s * .545, 1.0, 0, matte, .003);                            // seam of the end cap
    box(1.0, .014, .016, 0, 1.128, s * .02, steel, .006);                            // lips of the slot
    box(.05, .9, .05, s * .57, .45, -.02, black, .006);                              // legs and feet
    box(.05, .03, .62, s * .57, .015, .02, black, .008);
  }
  box(.95, .004, .026, 0, 1.1255, 0, hole, .001).castShadow = false;                 // slot
  box(1.1, .035, .035, 0, .16, -.02, black, .006);                                   // brace
  box(.93, .02, .2, 0, .874, 0, hole, .002).castShadow = false;                      // outlet
  const plate = box(.13, .05, .006, .43, 1.0, .16, matte, .002); plate.castShadow = false;
  const led = new THREE.Mesh(new THREE.CircleGeometry(.0065, 24), lamp); led.position.set(.468, 1.0, .1642); machine.add(led);
  const key = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, .008, 32), steel); key.rotation.x = Math.PI / 2; key.position.set(.41, 1.0, .165); machine.add(key);

  // ---------- paper
  const paper = o => new THREE.MeshStandardMaterial({ roughness: .92, metalness: 0, side: THREE.DoubleSide, envMap: scene.environment, envMapIntensity: .07, ...o });
  // whole page, clipped at the blades
  let sheetGeo, flat;
  function makeSheet() {
    sheetGeo?.dispose(); sheetGeo = new THREE.PlaneGeometry(SHEET_W, SHEET_H, 1, 40); flat = sheetGeo.attributes.position.array.slice();
    const uv = sheetGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  }
  makeSheet();
  const blade = new THREE.Plane(V(0, 1, 0), -CUT);
  const sheet = new THREE.Mesh(sheetGeo, paper({ map: page.value, clippingPlanes: [blade], clipShadows: true })); sheet.castShadow = sheet.receiveShadow = true; scene.add(sheet);

  // The pieces: one instanced quad. The shader bends each one and trims it along the same ragged lines the solver sees.
  const lines = (w, h) => { const t = new THREE.DataTexture(new Uint16Array(w * h), w, h, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; return t; };
  const uniforms = { uPage: page, uV: { value: null }, uT: { value: null }, uSize: { value: new THREE.Vector2() }, uGrid: { value: new THREE.Vector2() } };
  const geo = new THREE.PlaneGeometry(1, 1, 2, 16), cell = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2), curl = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2);
  curl.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aCell', cell); geo.setAttribute('aCurl', curl);
  function fitPieces() {                                                             // match the shader to the size of the page
    uniforms.uV.value?.dispose(); uniforms.uT.value?.dispose(); uniforms.uV.value = lines(PAGE_H, COLS + 1); uniforms.uT.value = lines(PAGE_W, ROWS + 1);
    uniforms.uSize.value.set(PAGE_W, PAGE_H); uniforms.uGrid.value.set(COLS, ROWS);
    for (let i = 0; i < N; i++) cell.setXY(i, i % COLS, i / COLS | 0); cell.needsUpdate = true;
  }
  fitPieces();
  const patch = shadow => s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform vec2 uSize, uGrid; attribute vec2 aCell; attribute vec2 aCurl; varying vec2 vPx; flat varying vec2 vCell;
      void bendPaper(out vec3 p, out vec3 n) {
        vec2 cellPx = uSize / uGrid, px = position.xy * (cellPx + ${(2 * M).toFixed(1)});
        vCell = aCell; vPx = (aCell + .5) * cellPx + vec2(px.x, -px.y);
        vec2 q = px * ${K.toFixed(8)}; float k = aCurl.x, a = k * q.y, f = aCurl.y * q.y;
        p = vec3(q.x, abs(k) < .01 ? q.y : sin(a) / k, abs(k) < .01 ? 0. : (1. - cos(a)) / k); n = vec3(0., -sin(a), cos(a));
        mat2 r = mat2(cos(f), -sin(f), sin(f), cos(f)); p.xz = r * p.xz; n.xz = r * n.xz;
      }`).replace('#include <beginnormal_vertex>', 'vec3 bp, bn; bendPaper(bp, bn); vec3 objectNormal = bn;')
      .replace('#include <begin_vertex>', shadow ? 'vec3 bp, bn; bendPaper(bp, bn); vec3 transformed = bp;' : 'vec3 transformed = bp;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uPage, uV, uT; uniform vec2 uSize, uGrid; varying vec2 vPx; flat varying vec2 vCell;
      float lineV(float c) { return c * uSize.x / uGrid.x + texture2D(uV, vec2(vPx.y / uSize.y, (c + .5) / (uGrid.x + 1.))).r; }
      float lineT(float r) { return r * uSize.y / uGrid.y + texture2D(uT, vec2(vPx.x / uSize.x, (r + .5) / (uGrid.y + 1.))).r; }`)
      .replace('#include <map_fragment>', `
        float edge = min(min(vPx.x - lineV(vCell.x), lineV(vCell.x + 1.) - vPx.x), min(vPx.y - lineT(vCell.y), lineT(vCell.y + 1.) - vPx.y));
        ${shadow ? 'if (edge < 0.) discard;' : `
        diffuseColor.a = clamp(edge / max(length(vec2(dFdx(edge), dFdy(edge))), 1e-4) + .5, 0., 1.);
        if (diffuseColor.a < .02) discard;
        if (gl_FrontFacing) diffuseColor.rgb = texture2D(uPage, vPx / uSize).rgb;`}`);
  };
  const below = new THREE.Plane(V(0, -1, 0), CUT);                                    // a cut only shows once it is past the blades
  const bits = new THREE.InstancedMesh(geo, paper({ alphaToCoverage: true, clippingPlanes: [below], clipShadows: true }), N); bits.material.onBeforeCompile = patch(false);
  bits.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }); bits.customDepthMaterial.onBeforeCompile = patch(true);
  bits.castShadow = bits.receiveShadow = true; bits.frustumCulled = false; bits.visible = false; scene.add(bits);
  const mat = new THREE.Matrix4(), one = V(1, 1, 1);
  const setBit = (i, p, q, bend = 0, twist = 0) => { bits.setMatrixAt(i, mat.compose(p, q, one)); curl.setXY(i, bend, twist); };

  // ---------- camera: each view is a centre, an angle, and the width and height that must fit
  // t and b keep that many pixels clear at the top and bottom for the words and the button
  const tall = () => innerWidth / innerHeight < .9, narrow = () => innerWidth < 1000 || tall(), foot = () => innerWidth <= 600 ? 150 : 96;
  const crowded = (w, h) => narrow() || (innerWidth - w * (innerHeight - 100) / h) / 2 < 345;   // no room beside the subject for words and buttons
  function grid() {                                                                 // two blocks of loose pieces, either side of the page
    const long = tall(), cols = long ? COLS : COLS / 2, rows = Math.ceil(N / 2 / cols), sx = CW * K + .028, sy = CH * K + .036;
    const off = long ? SHEET_H / 2 + .05 + rows * sy / 2 : SHEET_W / 2 + .06 + cols * sx / 2;
    return { long, cols, rows, sx, sy, off, w: long ? Math.max(cols * sx, SHEET_W) + .1 : 2 * off + cols * sx + .1, h: long ? 2 * off + rows * sy : Math.max(rows * sy, SHEET_H) + .06 };
  }
  const views = {
    start: () => ({ c: V(0, (REST_Y + SHEET_H + .05) / 2, 0), up: 7, w: 1.6, h: REST_Y + SHEET_H + .19, ...(crowded(1.3, REST_Y + SHEET_H + .19) ? { t: 118, b: foot() } : { t: 30, b: 30 }) }),
    shred: () => ({ c: V(0, .78, .15), up: 10, w: 1.7, h: 1.95, t: 20, b: narrow() ? foot() : 50 }),
    pile: () => ({ c: V(0, .06, .6), up: 40, w: 1.8, h: 1.35, t: 20, b: foot() }),
    desk: () => ({ c: V(0, 0, DESK_Z), up: 89.4, w: grid().w, h: grid().h, t: 24, b: foot() }),
    done: () => ({ c: V(0, 0, DESK_Z), up: 89.4, w: SHEET_W + .1, h: SHEET_H + .04, ...(crowded(SHEET_W, SHEET_H + .04) ? { t: 122, b: foot() + 14 } : { t: 54, b: 54 }) }),
  };
  let cam = views.start(), from = cam, to = 'start', camT = 1, camD = 1;
  const move = (name, d) => { from = cam; to = name; camT = 0; camD = calm ? .01 : d; };
  function aim(dt) {
    camT = Math.min(1, camT + dt / camD); const e = ease(camT), b = views[to]();
    cam = { c: from.c.clone().lerp(b.c, e), up: lerp(from.up, b.up, e), w: lerp(from.w, b.w, e), h: lerp(from.h, b.h, e), t: lerp(from.t, b.t, e), b: lerp(from.b, b.b, e) };
    const half = Math.tan(camera.fov * Math.PI / 360), d = Math.max(cam.h / 2 / half * innerHeight / (innerHeight - cam.t - cam.b), cam.w / 2 / half / camera.aspect), a = cam.up * Math.PI / 180;
    camera.position.set(cam.c.x, cam.c.y + Math.sin(a) * d, cam.c.z + Math.cos(a) * d); camera.lookAt(cam.c);
    camera.setViewOffset(innerWidth, innerHeight, 0, (cam.b - cam.t) / 2, innerWidth, innerHeight);
  }
  const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  addEventListener('resize', resize); resize();

  // ---------- the show
  let phase = 'idle', t = 0, drop = 0, wanted = 0, held = false, pieces, poses, slots, result, solved, fed = 0;
  const FEED = .4, GAP = REST_Y - TOP;                                               // paper speed in m/s
  const lying = Q(-Math.PI / 2, 0, 0), standing = Q(0, 0, 0);

  function newShred() {
    const cuts = makeCuts(Math.random() * 2 ** 31 | 0), rnd = Math.random, gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * .87;
    [[uniforms.uV.value, cuts.v, PAGE_H], [uniforms.uT.value, cuts.t, PAGE_W]].forEach(([tex, a, w]) => { a.forEach((l, r) => l.forEach((v, i) => tex.image.data[r * w + i] = THREE.DataUtils.toHalfFloat(v))); tex.needsUpdate = true; });
    pieces = cutPieces(cuts, grey);
    pieces.forEach((p, i) => { p.id = i; p.hang = rnd() * .16; p.sort = rnd(); });
    // where each piece comes to rest, stacked on whatever is already there
    const G = .03, heap = new Map(), order = [...pieces].sort((a, b) => b.r - a.r || a.hang - b.hang);
    for (const p of order) {
      const x0 = ((p.c + .5) * CW - PAGE_W / 2) * K, yaw = rnd() * Math.PI * 2, back = rnd() < .22;
      let x = clamp(x0 * .62 + gauss() * .42, -1, 1), z = clamp(.52 + gauss() * .42, .12, 1.15);
      if (Math.abs(Math.abs(x) - .57) < .14 && z < .42) z += .35;                    // keep clear of the feet
      const cells = []; let h = 0;
      for (let a = -.09; a <= .09; a += .03) for (let b = -.02; b <= .02; b += .02) {
        const k = Math.round((x + Math.sin(yaw) * a + Math.cos(yaw) * b) / G) + ',' + Math.round((z + Math.cos(yaw) * a - Math.sin(yaw) * b) / G); cells.push(k); h = Math.max(h, heap.get(k) || 0);
      }
      cells.forEach(k => heap.set(k, h + .0045));
      const bend = (back ? -1 : 1) * (.4 + rnd() * 2.6), lift = (1 - Math.cos(Math.abs(bend) * .1)) / Math.abs(bend);
      p.land = V(x, .003 + h + (back ? lift : 0), z); p.bend = bend; p.twist = gauss() * 1.6;
      p.rest = Q(0, yaw, 0).multiply(Q((back ? 1 : -1) * Math.PI / 2 + gauss() * .05 * Math.min(1, h * 40), 0, 0));
      p.start = V(x0, 0, 0); p.fall = .62 + rnd() * .3; p.sway = V(gauss() * .1, 0, .03 + rnd() * .1); p.spin = V(gauss(), gauss() * .5, gauss()).normalize(); p.turn = (rnd() < .5 ? -1 : 1) * (.8 + rnd() * 2.2);
      p.from = p.seen = null;
    }
  }
  const centre = p => ((p.r + .5) * CH) * K;                                         // distance of a piece's middle from the top of the page
  function feed(fedNow) {                                                            // fedNow: metres of paper past the slot
    const pageTop = TOP + SHEET_H - fedNow; let landed = 0;
    for (const p of pieces) {
      const y = pageTop - centre(p), away = EXIT - .015 - CH * K / 2 - p.hang * FEED;
      if (y > away) {                                                                // still held by the blades
        const outBy = clamp((EXIT - (y - CH * K / 2)) / .2);
        setBit(p.id, V(p.start.x + p.sway.x * .06 * outBy, y, p.sway.z * .12 * outBy * outBy), Q(-.1 * outBy * outBy, 0, 0), p.bend * .3 * outBy, p.twist * .25 * outBy); continue;
      }
      const s = (away - y) / FEED, k = s / p.fall, a = clamp(k), slide = out((k - .86) / .5), w = Math.sin(Math.PI * a);
      const go = clamp(a * .9 + .1 * slide), P = V(lerp(p.start.x, p.land.x, go), lerp(away, p.land.y, a ** 1.75), lerp(0, p.land.z, go));
      P.x += p.sway.x * w; P.z += p.sway.z * w;
      const q = standing.clone().slerp(p.rest, ease(a)).multiply(new THREE.Quaternion().setFromAxisAngle(p.spin, p.turn * w));
      if (P.y < .09 * w + p.land.y) P.y = .09 * w + p.land.y;
      const f = Math.sin(k * 9 + p.sort * 6) * 1.6 * (1 - a);
      setBit(p.id, P, q, lerp(p.bend * .3, p.bend, a) + f, lerp(p.twist * .25, p.twist, a) + f * .5); if (k > 1.4) landed++;
    }
    return landed;
  }
  function layOut() {                                                                // loose pieces in two blocks, in random order, clear of the page
    const mixed = [...pieces].sort((a, b) => a.sort - b.sort); slots = mixed;
    const g = grid();
    mixed.forEach((p, i) => {
      const half = i < N / 2 ? -1 : 1, j = i % (N / 2), x = (j % g.cols - (g.cols - 1) / 2) * g.sx, y = ((j / g.cols | 0) - (g.rows - 1) / 2) * g.sy;
      p.slot = g.long ? V(x, .004, DESK_Z + y + half * g.off) : V(half * g.off + x, .004, DESK_Z + y);
      p.lag = (1 - p.land.y * 6) * .5 + p.sort * .35;
    });
  }
  // The solver works on its own thread. If the browser will not start one, it runs here in short turns instead.
  let run = 0, worker;
  function solverRun() {
    solved = result = null; const id = ++run, done = r => { if (id === run && !result) { result = r; worker?.terminate(); worker = null; clearTimeout(limit); } };
    const failed = why => { console.error(why); done({ order: null }); }, limit = setTimeout(() => failed('The solver ran out of time'), 60000);
    const data = slots.map(({ w, h, mask, grey }) => ({ w, h, mask, grey })), show = p => { if (id === run && phase === 'think') status(`Comparing torn edges, ${p}%`); };
    const here = () => {
      let worked = 0, mark = performance.now();
      const pause = async () => { const now = performance.now(); if (now - mark > 24) { worked += now - mark; await new Promise(r => setTimeout(r)); mark = performance.now(); } };
      solve(data, pause, p => show(Math.floor(p * 20) * 5)).then(r => done({ ...r, ms: worked + performance.now() - mark }), failed);
    };
    try {
      worker = new Worker('solver.js'); let heard = false;
      worker.onmessage = e => { heard = true; if ('progress' in e.data) show(e.data.progress); else done(e.data); };
      worker.onerror = e => { e.preventDefault(); if (id !== run || result) return; worker = null; heard ? failed(e.message) : here(); };
      worker.postMessage(data);
    } catch { worker = null; here(); }
  }
  function placeResult() {                                                           // turn the solver's answer into places on the floor
    const o = result.order, X = Math.min(...o.map(a => a.x)), Y = Math.min(...o.map(a => a.y));
    solved = o.map((a, k) => { const p = slots[a.i];                                  // piece centre = solver's corner + where the quad's centre sits in the piece
      p.home = V((a.x - X + (p.c + .5) * CW - p.x - PAGE_W / 2) * K, .004, DESK_Z + (a.y - Y + (p.r + .5) * CH - p.y - PAGE_H / 2) * K); return p; });
    let at = 0; solved.forEach((p, k) => { p.at = at; at += Math.max(.024, .12 - k * .004); }); solved.end = at + .62;
  }

  const button = (label, on) => { $('go').textContent = label; $('go').disabled = !on; $('photo').disabled = !on || label === 'Rebuild'; };
  const go = (name, view, d) => { phase = name; t = 0; document.body.classList.toggle('show', !['idle', 'done'].includes(name)); if (view) move(view, d); };
  function shred() {
    if (phase === 'done') {                                                          // pick the page up again first
      bits.visible = false; sheet.visible = true; button('Shred', false); status(''); go('return', 'start', 2); return;
    }
    if (phase !== 'idle') return;
    newShred(); bits.visible = true; button('Rebuild', false); status('Shredding'); canvas.style.cursor = ''; go('lower');
  }
  function rebuild() { if (phase !== 'pile') return; layOut(); solverRun(); button('Rebuild', false); status('Laying the pieces flat'); go('lift', 'desk', 2.3); }
  $('go').onclick = () => phase === 'pile' ? rebuild() : shred();

  // ---------- the visitor's own photo, from the picker or dropped on the page
  async function usePhoto(file) {
    if (!file || !['idle', 'done'].includes(phase)) return;
    const url = URL.createObjectURL(file); let img;
    try { img = await load(url); } catch { status('That file could not be opened. Try a JPEG or PNG.'); return; } finally { URL.revokeObjectURL(url); }
    if (!['idle', 'done'].includes(phase)) return;
    readPage(img, true); makeSheet(); sheet.geometry = sheetGeo; sheet.material.map = page.value; fitPieces();
    bits.visible = false; sheet.visible = true; held = false; wanted = 0; drop = calm ? 0 : -1.5;   // the new print comes down from above
    button('Shred', true); status('Photo ready. It stays in this browser.'); go('idle', 'start', 1.4);
  }
  $('photo').onclick = () => $('file').click();
  $('file').onchange = e => { usePhoto(e.target.files[0]); e.target.value = ''; };
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); usePhoto([...e.dataTransfer.files].find(f => f.type.startsWith('image/'))); });

  // drag the page into the slot by hand
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let grabY = 0, grabDrop = 0; const hitAt = V(0, 0, 0), front = new THREE.Plane(V(0, 0, 1), 0);
  const point = e => { mouse.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); ray.setFromCamera(mouse, camera); return ray.ray.intersectPlane(front, hitAt); };
  const overPage = e => phase === 'idle' && point(e) && Math.abs(hitAt.x) < SHEET_W / 2 && hitAt.y > REST_Y - drop && hitAt.y < REST_Y - drop + SHEET_H;
  canvas.onpointerdown = e => { if (overPage(e)) { held = true; grabY = hitAt.y; grabDrop = drop; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; } };
  canvas.onpointermove = e => { if (held && point(e)) wanted = clamp(grabDrop + grabY - hitAt.y, -.12, GAP + .02); else if (!held) canvas.style.cursor = overPage(e) ? 'grab' : ''; };
  canvas.onpointerup = canvas.onpointercancel = () => { held = false; wanted = 0; canvas.style.cursor = ''; };

  function setSheet(bottom, bow, clock) {                                            // hanging page, with a slight bow away from the slot
    const p = sheetGeo.attributes.position; sheet.position.set(0, bottom + SHEET_H / 2, 0); sheet.quaternion.copy(standing); sheet.material.clippingPlanes = [blade];
    for (let i = 0; i < p.count; i++) { const up = Math.max(0, flat[i * 3 + 1] + SHEET_H / 2 + bottom - TOP); p.setZ(i, -bow * up * up * .07 + Math.sin(clock * 1.3 + up * 2) * .004 * up * bow); }
    p.needsUpdate = true; sheetGeo.computeVertexNormals();
  }

  function step(dt, clock) {
    t += calm ? dt * 6 : dt;
    if (phase === 'idle') {
      drop += ((held ? wanted : 0) - drop) * Math.min(1, dt * (held ? 22 : 7)); setSheet(REST_Y - drop, 1, clock);
      if (held && drop > GAP - .004) { held = false; wanted = 0; shred(); }
    }
    if (phase === 'lower') {
      const k = drop + (GAP - drop) * ease(t / .9); setSheet(REST_Y - k, 1, clock);
      feed(0); bits.visible = false;
      if (t > .9 || drop > GAP - .01) { drop = 0; fed = 0; go('feed', 'shred', 2.6); }
    }
    if (phase === 'feed') {
      fed = t < .4 ? FEED * t * t / .8 : FEED * (t - .2); bits.visible = true; sheet.visible = fed < SHEET_H + .14;
      setSheet(TOP - fed, 1, clock); const landed = feed(fed), run = fed < SHEET_H + TOP - EXIT;
      lamp.color.set(run ? 0xffffff : 0x555555); machine.position.x = run && !calm ? Math.sin(clock * 190) * .0005 : 0;
      if (fed > SHEET_H * .72 && to === 'shred') move('pile', 2.6);
      if (landed === N && camT === 1) { status(`${N} pieces on the floor`); button('Rebuild', true); go('pile'); }
    }
    if (phase === 'lift') {
      let all = true;
      for (const p of pieces) {
        const k = clamp((t - p.lag) / 1.35), e = ease(k); if (k < 1) all = false;
        const P = p.land.clone().lerp(p.slot, e); P.y += Math.sin(Math.PI * e) * (.22 + p.sort * .16);
        setBit(p.id, P, p.rest.clone().slerp(lying, ease(k * 1.15)), p.bend * (1 - e), p.twist * (1 - e));
      }
      if (all && t > 2.3) { status('Comparing torn edges'); go('think'); }
    }
    if (phase === 'think' && result && t > .7) {
      if (result.order) { placeResult(); go('build'); }
      else { status('The solver could not finish this one. Try shredding it again.'); button('Shred again', true); go('done'); }
    }
    if (phase === 'build') {
      let n = 0;
      for (const p of solved) {
        const k = clamp((t - p.at) / .62), e = ease(k); if (k >= 1) n++;
        const P = p.slot.clone().lerp(p.home, e); P.y += Math.sin(Math.PI * e) * .13; setBit(p.id, P, Q(-Math.PI / 2 - Math.sin(Math.PI * e) * .12, 0, 0), Math.sin(Math.PI * e) * .8);
      }
      status(`${n} of ${N} pieces placed`);
      if (t > solved.end - 1.1 && to === 'desk') move('done', 1.9);
      if (n === N && camT === 1) { status(`Rebuilt in ${(result.ms / 1000).toFixed(1)} seconds of solving, after ${result.tried} starting guesses.`); button('Shred again', true); go('done'); }
    }
    if (phase === 'return') {
      const e = ease(t / 2), p = sheetGeo.attributes.position; if (t >= 2) { drop = 0; go('idle'); button('Shred', true); status('Press Shred, or drag the page into the slot.'); }
      else { for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(Math.PI * e) * (flat[i * 3 + 1] / SHEET_H) ** 2 * .18); p.needsUpdate = true; sheetGeo.computeVertexNormals();
        sheet.material.clippingPlanes = []; sheet.position.set(0, lerp(.004, REST_Y + SHEET_H / 2, e) + Math.sin(Math.PI * e) * .08, lerp(DESK_Z, 0, e)); sheet.quaternion.copy(lying).slerp(standing, ease(e * 1.1)); }
    }
    bits.instanceMatrix.needsUpdate = true; curl.needsUpdate = true;
  }

  status('Press Shred, or drag the page into the slot.'); button('Shred', true);
  let last = 0, clock = 0; const frame = dt => { clock += dt; step(dt, clock); aim(dt); renderer.render(scene, camera); };
  if (location.hash === '#film') window.film = { frame, phase: () => phase, result: () => result && { ...result, order: result.order?.length }, check: () => solved?.filter(p => Math.hypot(p.home.x - ((p.c + .5) * CW - PAGE_W / 2) * K, p.home.z - DESK_Z - ((p.r + .5) * CH - PAGE_H / 2) * K) > 1.5 * K).length };
  else renderer.setAnimationLoop(now => { const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; frame(dt); });
}
