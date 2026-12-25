import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { showMath } from './math.js?v=7';
/* global makeCuts, cutPieces, sheetOf, tiltedSheet, readSheet, solve, setPageSize, COLS, ROWS, CW, CH, PAGE_W, PAGE_H, PAGE_IMAGE */

const $ = id => document.getElementById(id), status = t => { if ($('status').textContent !== t) $('status').textContent = t; };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOST = 220, M = 12, K = .9 / 864;                            // K: metres per page pixel, so a full page is 0.9 x 1.2 m
let N = 108;                                                    // pieces on show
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
  let grey, print, straight = false; const page = { value: null };
  const load = async src => { const i = new Image(); i.src = src; await i.decode(); return i; };
  function readPage(img, isPhoto, colour) {                                            // colour pages are cut straight, black and white ones are torn
    straight = !!colour;
    const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height, ratio = clamp(w0 / h0, .5, 2);
    const w1 = Math.min(864, 1152 * ratio); setPageSize(w1, w1 / ratio, straight); const w = PAGE_W, h = PAGE_H; SHEET_W = w * K; SHEET_H = h * K;
    const draw = scale => {
      const c = Object.assign(document.createElement('canvas'), { width: w * scale, height: h * scale }), g = c.getContext('2d', { willReadFrequently: scale === 1 }), m = isPhoto && !colour ? 26 * scale : 0;
      const f = Math[colour ? 'max' : 'min']((c.width - 2 * m) / w0, (c.height - 2 * m) / h0), dw = w0 * f, dh = h0 * f;
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
      if (colour && scale > 1) return [c];
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data;                 // print it in black and white
      for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = p[i] * .299 + p[i + 1] * .587 + p[i + 2] * .114;
      g.putImageData(d, 0, 0); return [c, p];
    };
    const small = draw(1)[1]; grey = new Uint8Array(w * h).map((_, i) => small[i * 4]);
    print = draw(2)[0];                                                                // twice the size, for the scene and for saved pieces
    page.value?.dispose(); page.value = new THREE.CanvasTexture(print);
    Object.assign(page.value, { colorSpace: THREE.SRGBColorSpace, anisotropy: renderer.capabilities.getMaxAnisotropy(), flipY: false });
  }
  const first = await load(PAGE_IMAGE); readPage(first, false);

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
  const uniforms = { uPage: { value: page.value }, uV: { value: null }, uT: { value: null }, uSize: { value: new THREE.Vector2() }, uGrid: { value: new THREE.Vector2() }, uLoose: { value: 0 }, uUnit: { value: K }, uMask: { value: null } };
  const geo = new THREE.PlaneGeometry(1, 1, 2, 16), cell = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4), curl = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2), 2);
  curl.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aCell', cell); geo.setAttribute('aCurl', curl);
  function fitPieces() {                                                             // match the shader to the size of the page
    uniforms.uV.value?.dispose(); uniforms.uT.value?.dispose(); uniforms.uV.value = lines(PAGE_H, COLS + 1); uniforms.uT.value = lines(PAGE_W, ROWS + 1);
    uniforms.uSize.value.set(PAGE_W, PAGE_H); uniforms.uGrid.value.set(COLS, ROWS);
    if (uniforms.uLoose.value) uniforms.uPage.value.dispose(); uniforms.uPage.value = page.value; uniforms.uLoose.value = 0; uniforms.uUnit.value = K; N = COLS * ROWS;
    for (let i = 0; i < N; i++) cell.setXYZW(i, i % COLS, i / COLS | 0, 0, 0); cell.needsUpdate = true;
  }
  fitPieces();
  const patch = shadow => s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform vec2 uSize, uGrid; uniform float uLoose, uUnit; attribute vec4 aCell; attribute vec2 aCurl; varying vec2 vPx; flat varying vec2 vCell;
      void bendPaper(out vec3 p, out vec3 n) {
        vec2 cellPx = uLoose > .5 ? aCell.zw : uSize / uGrid, px = position.xy * (cellPx + (uLoose > .5 ? 2. : ${(2 * M).toFixed(1)}));
        vCell = aCell.xy; vPx = (uLoose > .5 ? aCell.xy : (aCell.xy + .5) * cellPx) + vec2(px.x, -px.y);
        vec2 q = px * uUnit; float k = aCurl.x, a = k * q.y, f = aCurl.y * q.y;
        p = vec3(q.x, abs(k) < .01 ? q.y : sin(a) / k, abs(k) < .01 ? 0. : (1. - cos(a)) / k); n = vec3(0., -sin(a), cos(a));
        mat2 r = mat2(cos(f), -sin(f), sin(f), cos(f)); p.xz = r * p.xz; n.xz = r * n.xz;
      }`).replace('#include <beginnormal_vertex>', 'vec3 bp, bn; bendPaper(bp, bn); vec3 objectNormal = bn;')
      .replace('#include <begin_vertex>', shadow ? 'vec3 bp, bn; bendPaper(bp, bn); vec3 transformed = bp;' : 'vec3 transformed = bp;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uPage, uV, uT, uMask; uniform vec2 uSize, uGrid; uniform float uLoose; varying vec2 vPx; flat varying vec2 vCell;
      float lineV(float c) { return c * uSize.x / uGrid.x + texture2D(uV, vec2(vPx.y / uSize.y, (c + .5) / (uGrid.x + 1.))).r; }
      float lineT(float r) { return r * uSize.y / uGrid.y + texture2D(uT, vec2(vPx.x / uSize.x, (r + .5) / (uGrid.y + 1.))).r; }`)
      .replace('#include <map_fragment>', `
        float edge = uLoose > .5 ? texture2D(uMask, vPx / uSize).r - .5 : min(min(vPx.x - lineV(vCell.x), lineV(vCell.x + 1.) - vPx.x), min(vPx.y - lineT(vCell.y), lineT(vCell.y + 1.) - vPx.y));
        ${shadow ? 'if (edge < 0.) discard;' : `
        diffuseColor.a = clamp(edge / max(length(vec2(dFdx(edge), dFdy(edge))), 1e-4) + .5, 0., 1.);
        if (diffuseColor.a < .02) discard;
        if (gl_FrontFacing) diffuseColor.rgb = texture2D(uPage, vPx / uSize).rgb;`}`);
  };
  const below = new THREE.Plane(V(0, -1, 0), CUT);                                    // a cut only shows once it is past the blades
  const bits = new THREE.InstancedMesh(geo, paper({ alphaToCoverage: true, clippingPlanes: [below], clipShadows: true }), MOST); bits.material.onBeforeCompile = patch(false);
  bits.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }); bits.customDepthMaterial.onBeforeCompile = patch(true);
  bits.castShadow = bits.receiveShadow = true; bits.frustumCulled = false; bits.visible = false; scene.add(bits);
  const mat = new THREE.Matrix4(), one = V(1, 1, 1);
  const setBit = (i, p, q, bend = 0, twist = 0, size = 1) => { bits.setMatrixAt(i, mat.compose(p, q, one.setScalar(size))); curl.setXY(i, bend, twist); };

  // black borders shown around the pieces the math is talking about
  const frames = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x0b0b0b }), MOST); frames.frustumCulled = false; frames.visible = false; scene.add(frames);

  // ---------- bucket: scoop the pieces up, shake them, throw them back down
  const bucket = new THREE.Group(), HOLD = V(0, .46, .95), DEEP = .5; bucket.visible = false; scene.add(bucket);
  {
    const wall = [[0, -.25], [.235, -.25], [.25, -.235], [.325, .25], [.313, .25], [.24, -.225], [0, -.225]].map(p => new THREE.Vector2(...p));
    const body = new THREE.Mesh(new THREE.LatheGeometry(wall, 72), new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: .12, metalness: .1, side: THREE.DoubleSide, transparent: true, opacity: .2, depthWrite: false }));   // clear, so the pieces show
    const foot = new THREE.Mesh(new THREE.TorusGeometry(.236, .008, 12, 90), steel); foot.rotation.x = Math.PI / 2; foot.position.y = -DEEP / 2; foot.castShadow = true; bucket.add(foot);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.322, .011, 12, 90), steel); rim.rotation.x = Math.PI / 2; rim.position.y = DEEP / 2; rim.castShadow = true;
    const grip = new THREE.Mesh(new THREE.TorusGeometry(.328, .007, 10, 60, Math.PI), steel); grip.position.y = DEEP / 2 - .03; grip.rotation.x = -1.25; grip.castShadow = true; bucket.add(body, rim, grip);
  }
  let bucketIn = 0, bucketGoal = 0, stir = 0, stirred = 0, grab = null, speed = 0; const hand = HOLD.clone(), pull = HOLD.clone(), tumbler = new THREE.Quaternion(), upAxis = V(0, 0, 0);

  // ---------- camera: each view is a centre, an angle, and the width and height that must fit
  // t and b keep that many pixels clear at the top and bottom for the words and the button
  const tall = () => innerWidth / innerHeight < .9, narrow = () => innerWidth < 1000 || tall(), foot = () => innerWidth <= 600 ? 150 : 96;
  const crowded = (w, h) => narrow() || (innerWidth - w * (innerHeight - 100) / h) / 2 < 345;   // no room beside the subject for words and buttons
  const small = () => innerWidth < 900, beside = () => play && !small() ? 380 : 0, under = () => play && small() ? innerHeight * .42 : 0;   // room taken by the math panel
  let play = null;                                                                  // the replay of a finished solve: how far it is, and whether it is running
  let loose = null;                                                                 // set while the pieces came from an uploaded sheet
  function grid() {                                                                 // two blocks of loose pieces, either side of the page
    const long = tall(), half = Math.ceil(N / 2), any = cutStraight() && !loose?.tidy, d = any && (loose ? loose.diag * loose.unit : Math.hypot(CW, CH) * K) + .008;   // tilted pieces need room for their corners
    const sx = any ? d : loose ? loose.w * loose.unit + .028 : CW * K + .028, sy = any ? d : loose ? loose.h * loose.unit + .036 : CH * K + .036;
    const cols = loose ? Math.max(1, long ? Math.floor(1.38 / sx) : Math.ceil(half * sy / 1.56)) : long ? COLS : Math.ceil(COLS / 2), rows = Math.ceil(half / cols);
    const off = long ? SHEET_H / 2 + .05 + rows * sy / 2 : SHEET_W / 2 + .06 + cols * sx / 2;
    return { long, half, cols, rows, sx, sy, off, w: long ? Math.max(cols * sx, SHEET_W) + .1 : 2 * off + cols * sx + .1, h: long ? 2 * off + rows * sy : Math.max(rows * sy, SHEET_H) + .06 };
  }
  const views = {
    start: () => ({ c: V(0, (REST_Y + SHEET_H + .05) / 2, 0), up: 7, w: 1.6, h: REST_Y + SHEET_H + .19, ...(crowded(1.3, REST_Y + SHEET_H + .19) ? { t: 118, b: foot() } : { t: 30, b: 30 }) }),
    shred: () => ({ c: V(0, .78, .15), up: 10, w: 1.7, h: 1.95, t: 20, b: narrow() ? foot() : 50 }),
    pile: () => ({ c: V(0, .06, .6), up: 40, w: 1.8, h: 1.35, t: 20, b: foot() }),
    bucket: () => ({ c: V(0, .42, .8), up: 24, w: 1.9, h: 1.3, t: 90, b: foot() }),
    desk: () => ({ c: V(0, 0, DESK_Z), up: 89.4, w: grid().w, h: grid().h, t: phase === 'done' ? 24 : innerWidth <= 600 ? 170 : 112, b: foot() + under(), r: beside() }),
    done: () => ({ c: V(0, 0, DESK_Z), up: 89.4, w: SHEET_W + .1, h: SHEET_H + .04, ...(play ? { t: 40, b: foot() + under(), r: beside() } : crowded(SHEET_W, SHEET_H + .04) ? { t: 122, b: foot() + 14 } : { t: 54, b: 54 }) }),
  };
  let cam = views.start(), from = cam, to = 'start', camT = 1, camD = 1;
  const move = (name, d) => { from = cam; to = name; camT = 0; camD = calm ? .01 : d; };
  function aim(dt) {
    camT = Math.min(1, camT + dt / camD); const e = ease(camT), b = views[to]();
    cam = { c: from.c.clone().lerp(b.c, e), up: lerp(from.up, b.up, e), w: lerp(from.w, b.w, e), h: lerp(from.h, b.h, e), t: lerp(from.t, b.t, e), b: lerp(from.b, b.b, e), r: lerp(from.r || 0, b.r || 0, e) };
    const half = Math.tan(camera.fov * Math.PI / 360), d = Math.max(cam.h / 2 / half * innerHeight / (innerHeight - cam.t - cam.b), cam.w / 2 / half / camera.aspect * innerWidth / (innerWidth - cam.r)), a = cam.up * Math.PI / 180;
    camera.position.set(cam.c.x, cam.c.y + Math.sin(a) * d, cam.c.z + Math.cos(a) * d); camera.lookAt(cam.c);
    camera.setViewOffset(innerWidth, innerHeight, cam.r / 2, (cam.b - cam.t) / 2, innerWidth, innerHeight);
  }
  const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  addEventListener('resize', resize); resize();

  // ---------- the show
  let phase = 'idle', t = 0, drop = 0, wanted = 0, held = false, pieces, poses, slots, result, solved, fed = 0, canSave = true;
  const FEED = .4, GAP = REST_Y - TOP;                                               // paper speed in m/s
  const lying = Q(-Math.PI / 2, 0, 0), flatAt = (deg, tip = 0) => Q(-Math.PI / 2 - tip, -deg * Math.PI / 180, 0), standing = Q(0, 0, 0);

  function newShred() {
    const cuts = makeCuts(Math.random() * 2 ** 31 | 0, straight), rnd = Math.random;
    [[uniforms.uV.value, cuts.v, PAGE_H], [uniforms.uT.value, cuts.t, PAGE_W]].forEach(([tex, a, w]) => { a.forEach((l, r) => l.forEach((v, i) => tex.image.data[r * w + i] = THREE.DataUtils.toHalfFloat(v))); tex.needsUpdate = true; });
    loose = play = null; thrown = 0; pieces = cutPieces(cuts, grey);
    pieces.forEach((p, i) => { p.id = i; p.hang = rnd() * .16; p.ox = (p.c + .5) * CW - p.x; p.oy = (p.r + .5) * CH - p.y; p.from0 = ((p.c + .5) * CW - PAGE_W / 2) * K; p.half = CH * K / 2; });
    settle([...pieces].sort((a, b) => b.r - a.r || a.hang - b.hang));
  }
  function settle(order, wide = 1) {                                                // a straight-cut piece is solved at exactly the angle it lands at
    const rnd = Math.random, gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * .87;
    // where each piece comes to rest, stacked on whatever is already there
    const G = .03, heap = new Map();
    for (const p of order) {
      const x0 = p.from0, yaw = p.given === undefined ? rnd() * Math.PI * 2 : -p.given * Math.PI / 180, back = rnd() < .22;
      p.tilt = ((-yaw * 180 / Math.PI) % 360 + 360) % 360; if (cutStraight()) p.slotTurn = loose?.tidy ? p.w > p.h ? 90 : 0 : p.tilt;
      let x = clamp(x0 * .62 + gauss() * .42 * wide, -1.1, 1.1), z = clamp(.52 + gauss() * .42 * wide, .12, 1.2);
      if (Math.abs(Math.abs(x) - .57) < .14 && z < .42) z += .35;                    // keep clear of the feet
      const cells = []; let h = 0;
      for (let a = -.09; a <= .09; a += .03) for (let b = -.02; b <= .02; b += .02) {
        const k = Math.round((x + Math.sin(yaw) * a + Math.cos(yaw) * b) / G) + ',' + Math.round((z + Math.cos(yaw) * a - Math.sin(yaw) * b) / G); cells.push(k); h = Math.max(h, heap.get(k) || 0);
      }
      cells.forEach(k => heap.set(k, h + .0045));
      const bend = (back ? -1 : 1) * (.4 + rnd() * 2.6), lift = (1 - Math.cos(Math.abs(bend) * .1)) / Math.abs(bend);
      p.sort = rnd(); p.land = V(x, .003 + h + (back ? lift : 0), z); p.bend = bend; p.twist = gauss() * 1.6;
      p.rest = Q(0, yaw, 0).multiply(Q((back ? 1 : -1) * Math.PI / 2 + gauss() * .05 * Math.min(1, h * 40), 0, 0));
      p.start = V(x0, 0, p.fromZ || 0); p.fall = .62 + rnd() * .3; p.sway = V(gauss() * .1, 0, .03 + rnd() * .1); p.spin = V(gauss(), gauss() * .5, gauss()).normalize(); p.turn = (rnd() < .5 ? -1 : 1) * (.8 + rnd() * 2.2);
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
      if (tumble(p, (away - y) / FEED / p.fall, away)) landed++;
    }
    return landed;
  }
  function tumble(p, k, top) {                                                       // k: 0 when let go, 1 on touching down
    const a = clamp(k), slide = out((k - .86) / .5), w = Math.sin(Math.PI * a);
    const go = clamp(a * .9 + .1 * slide), P = V(lerp(p.start.x, p.land.x, go), lerp(top, p.land.y, a ** 1.75), lerp(p.start.z, p.land.z, go));
    P.x += p.sway.x * w; P.z += p.sway.z * w;
    const q = standing.clone().slerp(p.rest, ease(a)).multiply(new THREE.Quaternion().setFromAxisAngle(p.spin, p.turn * w));
    if (P.y < .09 * w + p.land.y) P.y = .09 * w + p.land.y;
    const f = Math.sin(k * 9 + p.sort * 6) * 1.6 * (1 - a);
    setBit(p.id, P, q, lerp(p.bend * .3, p.bend, a) + f, lerp(p.twist * .25, p.twist, a) + f * .5); return k > 1.4;
  }
  function layOut() {                                                                // loose pieces in two blocks, in random order, clear of the page
    const mixed = [...pieces].sort((a, b) => a.sort - b.sort); slots = mixed;
    const g = grid();
    mixed.forEach((p, i) => {
      const half = i < g.half ? -1 : 1, j = i % g.half, x = (j % g.cols - (g.cols - 1) / 2) * g.sx, y = ((j / g.cols | 0) - (g.rows - 1) / 2) * g.sy;
      p.slot = g.long ? V(x, .004, DESK_Z + y + half * g.off) : V(half * g.off + x, .004, DESK_Z + y);
      p.lie = flatAt(p.slotTurn || 0); p.lag = (1 - p.land.y * 6) * .5 + p.sort * .35;
    });
  }
  // The solver works on its own thread. If the browser will not start one, it runs here in short turns instead.
  let run = 0, worker; const cutStraight = () => loose ? loose.straight : straight;
  function solverRun() {
    solved = result = null; const id = ++run, done = r => { if (id === run && !result) { result = r; worker?.terminate(); worker = null; clearTimeout(limit); } };
    const failed = why => { console.error(why); done({ order: null }); }, limit = setTimeout(() => failed('The solver ran out of time'), 60000);
    if (loose?.straight) {                                                           // the C++ solver already holds these pieces
      const w = worker = loose.worker; w.onmessage = e => done(e.data); w.onerror = e => { e.preventDefault(); failed(e.message); }; w.postMessage(loose.mixed ? { tilts: pieces.map(p => p.tilt) } : { solve: true }); return;
    }
    if (cutStraight()) {                                                             // lay the pieces out in shuffled order, so nothing gives their places away
      try {
        const w = worker = new Worker('straight.js?v=7'), d = print.getContext('2d').getImageData(0, 0, print.width, print.height).data;
        w.onmessage = e => done(e.data); w.onerror = e => { e.preventDefault(); failed(e.message); }; w.postMessage({ shred: { pieces: slots.map(({ x, y, w, h, tilt }) => ({ x, y, w, h, tilt })), print: d, printW: print.width } });
      } catch (e) { failed(e); }
      return;
    }
    const slide = loose && !loose.exact ? 34 : 20, data = slots.map(({ w, h, mask, grey }) => ({ w, h, mask, grey })), show = p => { if (id === run && phase === 'think') status(`Comparing torn edges, ${p}%`); };
    const here = () => {
      let worked = 0, mark = performance.now();
      const pause = async () => { const now = performance.now(); if (now - mark > 24) { worked += now - mark; await new Promise(r => setTimeout(r)); mark = performance.now(); } };
      solve(data, pause, p => show(Math.floor(p * 20) * 5), slide).then(r => done({ ...r, ms: worked + performance.now() - mark }), failed);
    };
    try {
      worker = new Worker('solver.js?v=7'); let heard = false;
      worker.onmessage = e => { heard = true; if ('progress' in e.data) show(e.data.progress); else done(e.data); };
      worker.onerror = e => { e.preventDefault(); if (id !== run || result) return; worker = null; heard ? failed(e.message) : here(); };
      worker.postMessage({ pieces: data, slide });
    } catch { worker = null; here(); }
  }
  function placeResult() {                                                           // turn the solver's answer into places on the floor
    if (cutStraight()) {
      const o = result.order, { width: wide, height: high } = result, U = loose ? loose.unit : K; if (loose) SHEET_W = wide * U, SHEET_H = high * U;
      const c = Object.assign(document.createElement('canvas'), { width: wide, height: high }), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, wide, high); if (loose) loose.joined = c;
      solved = o.map(a => {
        const p = (loose ? pieces : slots)[a.i], x = a.x + a.w / 2, y = a.y + a.h / 2; if (loose) { g.setTransform(1, 0, 0, 1, x, y); g.rotate(a.turn * Math.PI / 2); g.drawImage(p.from.cut, -p.w / 2, -p.h / 2); }
        p.home = V((x - wide / 2) * U, .004, DESK_Z + (y - high / 2) * U); p.spot = a; p.turnBy = (a.turn * 90 - (loose?.tidy ? p.slotTurn : result.found[a.i].flat) + 540) % 360 - 180; return p;
      });
      startReplay(); return;
    }
    const o = result.order, X = Math.min(...o.map(a => a.x)), Y = Math.min(...o.map(a => a.y));
    const U = loose ? loose.unit : K, wide = loose ? Math.max(...o.map(a => a.x + slots[a.i].w)) - X : PAGE_W, high = loose ? Math.max(...o.map(a => a.y + slots[a.i].h)) - Y : PAGE_H;
    if (loose) { SHEET_W = wide * U; SHEET_H = high * U; joinUp(o, X, Y, wide, high); }
    solved = o.map(a => { const p = slots[a.i];                                       // piece centre = solver's corner + where the quad's centre sits in the piece
      p.home = V((a.x - X + p.ox - wide / 2) * U, .004, DESK_Z + (a.y - Y + p.oy - high / 2) * U); return p; });
    timeline();
  }
  // ---------- replaying the solve, by itself or with the progress bar. Position 0 to N finds the pieces, N + 1 compares them, and then every join is one step.
  function startReplay() {
    const list = loose ? pieces : slots, steps = result.steps; pieces.forEach(p => { p.sk = p.bk = 0; p.joinAt = Infinity; });
    list.forEach((p, i) => { const f = result.found[i]; p.scanAt = f.number; p.flat = loose?.tidy ? p.slotTurn : f.flat; });
    steps.forEach((s, k) => [s.a, s.b, s.piece].forEach(q => { if (q) list[q.i].joinAt = Math.min(list[q.i].joinAt, N + 2 + k); }));
    solved.forEach(p => { if (p.joinAt === Infinity) p.joinAt = N + 1 + steps.length; });
    play = { list, end: N + 1 + steps.length, pos: 0, auto: true, wait: .4, shown: -1 }; $('bar').max = play.end;
  }
  const stay = pos => pos < N ? 2.6 / N : pos === N ? .5 : pos === N + 1 ? 2.2 : Math.max(.06, .95 * .77 ** (pos - N - 2));   // seconds on each step: the surest joins get the longest look
  const art = i => { const p = play.list[i]; return (g, w, h) => loose ? g.drawImage(p.from.cut, -w / 2, -h / 2, w, h) : g.drawImage(print, p.x * 2, p.y * 2, p.w * 2, p.h * 2, -w / 2, -h / 2, w, h); };
  function runReplay(dt) {
    if (play.auto) { play.wait -= dt; while (play.wait <= 0 && play.auto) if (play.pos >= play.end) play.auto = false; else play.wait += stay(++play.pos); }
    const { pos, list } = play, s = result.steps[pos - N - 2], lit = new Set(s ? [s.a, s.b, s.piece].filter(Boolean).map(q => list[q.i]) : []); let moving = 0;
    const toward = (v, on) => { const n = clamp(v + (on ? dt : -dt) / .5); if (n !== v) moving++; return n; };
    for (const p of pieces) {
      p.sk = toward(p.sk, pos >= p.scanAt); p.bk = toward(p.bk, pos >= p.joinAt);
      const e = ease(p.bk), u = ease(p.sk), up = Math.sin(Math.PI * e), P = p.home && p.joinAt < Infinity ? p.slot.clone().lerp(p.home, e) : p.slot.clone(), on = lit.has(p) || p.sk > 0 && p.sk < 1; P.y += up * .13 + (on ? .012 : 0);
      const q = flatAt(p.slotTurn + (p.flat - p.slotTurn) * u + (p.turnBy || 0) * e, up * .12); setBit(p.id, P, q, up * .8);
      const U = loose ? loose.unit : K, b = on ? .016 : 0; P.y -= .003; frames.setMatrixAt(p.id, mat.compose(P, q, on ? V(p.w * U + b, p.h * U + b, 1) : one.setScalar(0)));
    }
    frames.count = N; frames.visible = true; frames.instanceMatrix.needsUpdate = true;
    if (pos !== play.shown) {
      play.shown = pos; $('bar').value = pos; $('bar').setAttribute('aria-valuetext', pos <= N ? `Finding piece ${pos}` : pos === N + 1 ? 'Comparing edges' : `Join ${pos - N - 1} of ${result.steps.length}`);
      showMath(result, pos, { piece: art, spot: i => list[i].spot || { x: 0, y: 0, w: list[i].w, h: list[i].h, turn: 0 }, tilt: i => list[i].tilt });
      if (phase === 'replay') status(pos <= N ? `Found ${pos} of ${N} pieces` : pos === N + 1 ? 'Comparing every edge with every other' : `${pos - N - 1} of ${result.steps.length} joins, surest first`);
    }
    const word = play.auto ? 'Pause' : pos >= play.end ? 'Replay' : 'Play'; if ($('play').textContent !== word) $('play').textContent = word;
    if (phase === 'replay' && !play.auto && !moving) finishReplay();
    if (phase === 'done' && pos >= play.end && !moving && to !== 'done') move('done', 1.4);
  }
  function finishReplay() {
    const n = solved.length; status(result.complete ? `Solved in ${result.ms < 1000 ? Math.max(1, Math.round(result.ms)) + ' milliseconds' : (result.ms / 1000).toFixed(1) + ' seconds'}. Drag the bar to go through it.`
      : n < N ? `Placed ${n} of ${N} pieces. The rest did not fit.` : 'Every piece is placed, but they do not make a full rectangle.');
    button('Shred again', true); go('done', play.pos >= play.end ? 'done' : 'desk', 1.6);
  }
  function seek(pos) { if (!play) return; play.auto = false; play.pos = clamp(Math.round(pos), 0, play.end); if (phase === 'replay') finishReplay(); if (play.pos < play.end && to !== 'desk') move('desk', .8); }
  $('bar').oninput = e => seek(+e.target.value); $('prev').onclick = () => play && seek(play.pos - 1); $('next').onclick = () => play && seek(play.pos + 1);
  $('play').onclick = () => { if (!play) return; if (play.auto) { play.auto = false; if (phase === 'replay') finishReplay(); return; } if (play.pos >= play.end) play.pos = 0; play.auto = true; play.wait = .3; if (to !== 'desk') move('desk', .8); };
  document.querySelectorAll('#stages button').forEach((b, i) => b.onclick = () => seek([1, N + 1, N + 2][i]));
  addEventListener('resize', () => { if (play) play.shown = -1; });

  // ---------- the bucket
  function scoop() {
    if (phase !== 'pile') return; const U = loose ? loose.unit : K; ball = clamp(Math.cbrt(.0095 / N), .03, .085);
    for (const p of pieces) { const a = Math.random() * 6.3, d = Math.sqrt(Math.random()) * .17; p.inside = V(Math.cos(a) * d, DEEP / 2 + .06, Math.sin(a) * d); p.loose = false; p.insideQ = new THREE.Quaternion().random(); p.small = Math.min(1, 2.7 * ball / (Math.hypot(p.w || CW, p.h || CH) * U)); p.jig = Math.random() * 6; }
    bucketGoal = 1; stir = stirred = speed = 0; grab = null; hand.copy(HOLD); pull.copy(HOLD); button('Throw', false); status(''); go('scoop', 'bucket', 1.1);
  }
  // Inside the bucket every piece is a small ball: it falls, bumps into the others, and is pushed along by the walls when the bucket moves.
  const spot3 = V(0, 0, 0);
  function pour(p, x, y, z, down = 0) { p.at = V(x, y, z); p.was = V(x, y + down, z); p.loose = true; }
  function slosh(dt) {
    const all = pieces.filter(p => p.loose), R = ball, n = Math.min(5, Math.max(1, Math.ceil(dt * 120))), h = dt / n;
    for (let s = 0; s < n; s++) {
      for (const p of all) { const { at, was } = p, x = at.x, y = at.y, z = at.z; at.x += (x - was.x) * .985; at.y += clamp((y - was.y) * .985, -.05, .05) - 9.8 * h * h; at.z += (z - was.z) * .985; was.set(x, y, z); }
      for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
        const p = all[a].at, q = all[b].at, x = q.x - p.x; if (x > 2 * R || x < -2 * R) continue; const y = q.y - p.y, z = q.z - p.z, d = x * x + y * y + z * z; if (d >= 4 * R * R || d < 1e-9) continue;
        const l = Math.sqrt(d), k = (2 * R - l) / l * .45; p.x -= x * k; p.y -= y * k; p.z -= z * k; q.x += x * k; q.y += y * k; q.z += z * k;
      }
      for (const p of all) {                                                         // keep it between the bottom, the wall and the rim
        const l = bucket.worldToLocal(spot3.copy(p.at)); l.y = clamp(l.y, -DEEP / 2 + R * .7, DEEP / 2 - R * .9);
        const most = .235 + (l.y + DEEP / 2) * .156 - R * .9, d = Math.hypot(l.x, l.z); if (d > most) { l.x *= most / d; l.z *= most / d; } p.at.copy(bucket.localToWorld(l));
      }
    }
    for (const p of all) p.jig += Math.min(.5, p.at.distanceTo(p.was) / h * dt * 7 * (stir > .03 ? 1 : .15));   // tumble as it moves, settle when it is still
  }
  const heldQ = p => p.insideQ.clone().multiply(tumbler.setFromAxisAngle(p.spin, p.jig));
  let ball = .045, thrown = 0;                                                       // size of the balls, and how often this pile has been thrown
  function throwOut() {
    if (phase !== 'bucket') return; const drift = clamp(speed * .12, -.5, .5); grab = null; pull.copy(HOLD); canvas.style.cursor = ''; thrown++;
    [...pieces].sort((a, b) => b.at.y - a.at.y).forEach((p, i) => { p.wait = i / N * .6; p.from0 = drift / .62; p.given = undefined; }); if (loose) loose.mixed = true;   // the top ones leave first
    settle([...pieces].sort((a, b) => a.wait - b.wait), 1.2); button('Throw', false); go('throw');
  }
  $('bucket').onclick = scoop;

  function timeline() {                                                              // when each piece sets off
    let at = 0; solved.forEach((p, k) => { p.at = at; at += Math.max(.024, .12 - k * .004); }); solved.end = at + .62;
  }

  function joinUp(o, X, Y, wide, high) {                                             // draw the solved sheet as one page, so it can be shredded again
    const k = loose.scale, c = Object.assign(document.createElement('canvas'), { width: Math.round(wide * k), height: Math.round(high * k) }), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    o.forEach(a => { const f = slots[a.i].from; g.drawImage(f.cut, Math.round((a.x - X) * k), Math.round((a.y - Y) * k)); }); loose.joined = c;
  }
  const button = (label, on) => { $('go').textContent = label; $('go').disabled = !on; $('photo').disabled = !on || ['Rebuild', 'Throw'].includes(label); $('bucket').disabled = !on || label !== 'Rebuild'; $('bucket').textContent = thrown ? 'Shake again' : 'Shake'; $('save').disabled = !on || label !== 'Rebuild' || !!loose || !canSave; };
  const STEPS = { lower: 0, feed: 0, fall: 0, scoop: 1, bucket: 1, throw: 2, pile: 3, lift: 3, think: 3, build: 3, replay: 3 };
  let told = '';
  function guide() {                                                                 // which of the four steps this is, and what to do now
    const ready = phase === 'bucket' && stirred > .8, now = ready ? 2 : STEPS[phase], say = { lower: 'Shredding', feed: 'Shredding', fall: 'Here come the pieces', scoop: 'Into the bucket', bucket: ready ? 'Now throw them, or keep shaking' : 'Drag the bucket to shake it',
      throw: 'Thrown', pile: thrown ? 'Rebuild it, or shake and throw again' : 'Rebuild it, or shake the pieces first', lift: 'Laying the pieces out', think: 'Solving', build: 'Rebuilding', replay: 'Watch it solve, surest match first' }[phase] || '', key = now + say;
    if (key === told) return; told = key; $('go').classList.toggle('ready', ready); $('say').textContent = say; [...$('steps').children].forEach((li, i) => { li.className = i < now ? 'past' : ''; i === now ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current'); });
  }
  const go = (name, view, d) => { phase = name; t = 0; document.body.classList.toggle('show', !['idle', 'done'].includes(name)); document.body.classList.toggle('math', !!play && ['replay', 'done'].includes(name)); if (!play) frames.visible = false; $('back').hidden = ['idle', 'return'].includes(name); if (view) move(view, d); };
  let grow = 1;                                                                      // eases a rebuilt upload to the size of a normal page
  const freshSheet = () => { makeSheet(); sheet.geometry = sheetGeo; sheet.material.map = page.value; fitPieces(); };
  function shred() {
    if (phase === 'done') {                                                          // pick the page up again first
      play = null;
      if (loose) { const w = SHEET_W; if (loose.joined) { readPage(loose.joined, false, loose.straight); grow = w / SHEET_W; } else readPage(first, false); loose = null; freshSheet(); }
      bits.visible = false; sheet.visible = true; button('Shred', false); status(''); go('return', 'start', 2); return;
    }
    if (phase !== 'idle') return;
    newShred(); bits.visible = true; button('Rebuild', false); status('Shredding'); canvas.style.cursor = ''; go('lower');
  }
  function rebuild() { if (phase !== 'pile') return; layOut(); solverRun(); button('Rebuild', false); status('Laying the pieces flat'); go('lift', 'desk', 2.3); }
  function back() {                                                                 // from anywhere, to the page above the shredder
    if (phase === 'idle' || phase === 'return') return;
    run++; worker?.terminate(); worker = null; loose?.worker?.terminate(); loose = play = null; bucketIn = bucketGoal = 0; grab = null; SHEET_W = PAGE_W * K; SHEET_H = PAGE_H * K; grow = 1; freshSheet();
    sheet.scale.setScalar(1); sheet.visible = true; bits.visible = false; lamp.color.set(0x555555); machine.position.x = 0; held = false; wanted = 0; drop = calm ? 0 : -1.5;
    button('Shred', true); status('Press Shred, or upload a photo or a sheet of pieces.'); go('idle', 'start', 1.4); $('go').focus({ preventScroll: true });
  }
  $('back').onclick = back;
  $('go').onclick = () => phase === 'pile' ? rebuild() : phase === 'bucket' ? throwOut() : shred();

  // ---------- the visitor's own photo, from the picker or dropped on the page
  async function usePhoto(file) {
    if (!file || !['idle', 'done', 'pile'].includes(phase)) return;
    status('Opening the picture'); const url = URL.createObjectURL(file); let img;
    try { img = await load(url); } catch { status('That file could not be opened. Try a JPEG or PNG.'); return; } finally { URL.revokeObjectURL(url); }
    if (!['idle', 'done', 'pile'].includes(phase)) return;
    const sheetData = pixelsOf(img); if (await useStraight(sheetData) || useSheet(sheetData)) return;
    loose?.worker?.terminate(); loose = play = null; const text = isDocument(img); readPage(img, true, !text); freshSheet();
    bits.visible = false; sheet.visible = true; held = false; wanted = 0; drop = calm ? 0 : -1.5;   // the new print comes down from above
    button('Shred', true); status(text ? 'This looks like a document, so it will be torn. It stays in this browser.' : 'Photo ready. It stays in this browser.'); go('idle', 'start', 1.4);
  }
  // An uploaded sheet of loose pieces: read them out, and drop them on the floor. Nothing about their places is known.
  function isDocument(img) {                                                         // mostly blank paper: straight cuts through white leave nothing to match, but tears do
    const c = Object.assign(document.createElement('canvas'), { width: 100, height: 100 }), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 100, 100); g.drawImage(img, 0, 0, 100, 100);
    const d = g.getImageData(0, 0, 100, 100).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.min(d[i], d[i + 1], d[i + 2]) > 222) n++; return n > 5000;
  }
  function pixelsOf(img) {
    const f = Math.min(1, 4000 / Math.max(img.naturalWidth, img.naturalHeight)), W = Math.round(img.naturalWidth * f), H = Math.round(img.naturalHeight * f);
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H); return { data: g.getImageData(0, 0, W, H).data, W, H };
  }
  // Straight-cut pieces, in any sizes and tilts, go to the C++ solver. Answers false when the picture is something else.
  async function useStraight({ data, W, H }) {
    let lit = 0; const look = i => { if (Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) > 14) lit++; };
    for (let x = 0; x < W; x++) { look(x); look((H - 1) * W + x); } for (let y = 0; y < H; y++) { look(y * W); look(y * W + W - 1); }
    if (lit > (W + H) * .06) return false;                                           // a sheet is black all the way round
    let w; const before = phase, got = await new Promise(ok => {
      setTimeout(ok, 20000); try { w = new Worker('straight.js?v=7'); w.onmessage = e => ok(e.data); w.onerror = e => { e.preventDefault(); console.error(e.message); ok(); }; w.postMessage({ data, W, H }); } catch (e) { console.error(e); ok(); }
    });
    if (!got?.straight) { w?.terminate(); return false; }
    if (phase !== before) { w.terminate(); return true; }                            // the visitor has moved on
    showLoose({ straight: true, worker: w, scale: 1, twice: false, pieces: got.pieces.map(({ w, h, angle, rgba }) => ({ w, h, given: angle, slotTurn: w > h ? 90 : 0, from: { W: w, H: h, paint: new ImageData(rgba, w, h) } })) }, W);
    return true;
  }
  function useSheet({ data, W, H }) { const got = readSheet(data, W, H); if (got) showLoose(got, W); return !!got; }
  function showLoose(got, W) {
    if (got.pieces.length > MOST) { status(`That sheet has ${got.pieces.length} pieces. The most this page can take is ${MOST}.`); got.worker?.terminate(); return; }
    // lay every piece in a cell of its own, with its mask beside it, for the shader
    const list = got.pieces.map(p => p.from), cw = Math.max(...list.map(p => p.W)) + 20, ch = Math.max(...list.map(p => p.H)) + 20, cols = Math.ceil(Math.sqrt(list.length * ch / cw)), aw = cols * cw, ah = Math.ceil(list.length / cols) * ch;
    const art = Object.assign(document.createElement('canvas'), { width: aw, height: ah }), ag = art.getContext('2d'), mask = new Uint8Array(aw * ah); ag.fillStyle = '#fff'; ag.fillRect(0, 0, aw, ah);
    list.forEach((p, i) => {
      const X = (i % cols) * cw + 10, Y = (i / cols | 0) * ch + 10, d = p.paint || new ImageData(p.W, p.H);
      if (p.paint) for (let y = 0; y < p.H; y++) mask.fill(255, (Y + y) * aw + X, (Y + y) * aw + X + p.W);
      else for (let y = 0; y < p.H; y++) for (let x = 0; x < p.W; x++) if (p.full[y * p.W + x]) { const o = (y * p.W + x) * 4; d.data[o] = d.data[o + 1] = d.data[o + 2] = got.lum[(p.y0 + y) * W + p.x0 + x]; d.data[o + 3] = 255; mask[(Y + y) * aw + X + x] = 255; }
      p.cut = Object.assign(document.createElement('canvas'), { width: p.W, height: p.H }); p.cut.getContext('2d').putImageData(d, 0, 0);
      for (const o of [9, 6, 4, 2, 1]) for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) ag.drawImage(p.cut, X + a * o, Y + b * o);   // spread the edge colour outwards, so seams stay clean when seen small
      ag.drawImage(p.cut, X, Y);
      cell.setXYZW(i, X + p.W / 2, Y + p.H / 2, p.W, p.H);
    });
    if (loose) uniforms.uPage.value?.dispose(); loose?.worker?.terminate(); uniforms.uMask.value?.dispose();
    const area = got.pieces.reduce((n, p) => n + p.w * p.h, 0), unit = got.twice ? K : .98 / Math.sqrt(area);
    play = null; thrown = 0; loose = { unit, tidy: got.straight && got.pieces.some(p => Math.max(p.w, p.h) > 3 * Math.min(p.w, p.h)), diag: Math.max(...got.pieces.map(p => Math.hypot(p.w, p.h))), scale: got.scale, exact: got.twice, straight: got.straight, worker: got.worker, w: Math.max(...got.pieces.map(p => p.slotTurn ? p.h : p.w)), h: Math.max(...got.pieces.map(p => p.slotTurn ? p.w : p.h)) }; N = got.pieces.length;
    SHEET_W = got.twice ? .9 : 1.15; SHEET_H = got.twice ? 1.2 : 1.15;                 // room to build in, until the solver knows the real size
    const at = new THREE.CanvasTexture(art); Object.assign(at, { colorSpace: THREE.SRGBColorSpace, anisotropy: renderer.capabilities.getMaxAnisotropy(), flipY: false });
    const mt = new THREE.DataTexture(mask, aw, ah, THREE.RedFormat); mt.minFilter = mt.magFilter = THREE.LinearFilter; mt.needsUpdate = true;
    uniforms.uPage.value = at; uniforms.uMask.value = mt; uniforms.uLoose.value = 1; uniforms.uUnit.value = unit / got.scale; uniforms.uSize.value.set(aw, ah); cell.needsUpdate = true;
    pieces = got.pieces; pieces.forEach((p, i) => { p.id = i; p.ox = p.w / 2; p.oy = p.h / 2; p.half = p.h * unit / 2; p.from0 = (Math.random() - .5) * 1.1; p.fromZ = .5; p.wait = Math.random() * .9; });
    settle([...pieces].sort((a, b) => a.wait - b.wait));
    for (const p of pieces) setBit(p.id, V(p.start.x, 3, .5), standing);
    sheet.visible = false; bits.visible = true; held = false; wanted = drop = 0; button('Rebuild', false); status(`Found ${N} pieces`); go('fall', 'pile', 1.2);
  }

  // ---------- saving the pieces as a picture
  let claude = null;                                                                 // on an ordinary website a link does it; inside Claude the page has to ask
  if (window.claude?.use) { canSave = false; window.claude.use('downloads').then(d => { claude = d; canSave = !!d; if (phase === 'pile') button('Rebuild', true); }, () => {}); }
  async function savePieces() {
    if (phase !== 'pile' || loose) return;
    const g = print.getContext('2d'), d = g.getImageData(0, 0, print.width, print.height).data, mixed = [...pieces].sort((a, b) => a.sort - b.sort), big = new Uint8Array(print.width * print.height).map((_, i) => d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114 + .5);
    const s = straight ? tiltedSheet(mixed, d, print.width, 2) : sheetOf(mixed, big, print.width), c = Object.assign(document.createElement('canvas'), { width: s.W, height: s.H });
    c.getContext('2d').putImageData(new ImageData(s.data, s.W, s.H), 0, 0);
    const blob = await new Promise(r => c.toBlob(r, 'image/png')), filename = 'shredded-pieces.png';
    try {
      if (claude) await claude.save({ filename, data: blob });
      else { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      if (phase === 'pile') status('Saved. To rebuild from that picture, press Back, then Upload.');
    } catch (e) { if (e?.code !== 'declined' && phase === 'pile') status('The pieces could not be saved here.'); }
  }
  $('save').onclick = savePieces;
  $('photo').onclick = () => $('file').click();
  $('file').onchange = e => { usePhoto(e.target.files[0]); e.target.value = ''; };
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); usePhoto([...e.dataTransfer.files].find(f => f.type.startsWith('image/'))); });

  // drag the page into the slot by hand
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let grabY = 0, grabDrop = 0; const hitAt = V(0, 0, 0), front = new THREE.Plane(V(0, 0, 1), 0);
  const point = e => { mouse.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); ray.setFromCamera(mouse, camera); return ray.ray.intersectPlane(front, hitAt); };
  const overPage = e => phase === 'idle' && point(e) && Math.abs(hitAt.x) < SHEET_W / 2 && hitAt.y > REST_Y - drop && hitAt.y < REST_Y - drop + SHEET_H;
  const reach = new THREE.Plane(V(0, 0, 1), -HOLD.z), reached = e => { mouse.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); ray.setFromCamera(mouse, camera); return ray.ray.intersectPlane(reach, hitAt); };
  canvas.onpointerdown = e => { if (phase === 'bucket' && reached(e)) { grab = { x: hand.x - hitAt.x, y: hand.y - hitAt.y }; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; } else if (overPage(e)) { held = true; grabY = hitAt.y; grabDrop = drop; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; } };
  canvas.onpointermove = e => { if (phase === 'bucket') { if (grab && reached(e)) pull.set(clamp(hitAt.x + grab.x, -.85, .85), clamp(hitAt.y + grab.y, .3, 1.05), HOLD.z); else canvas.style.cursor = 'grab'; } else if (held && point(e)) wanted = clamp(grabDrop + grabY - hitAt.y, -.12, GAP + .02); else if (!held) canvas.style.cursor = overPage(e) ? 'grab' : ''; };
  canvas.onpointerup = canvas.onpointercancel = () => { grab = null; held = false; wanted = 0; canvas.style.cursor = ''; };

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
      if (landed === N && camT === 1) { status(`${N} pieces on the floor`); go('pile'); scoop(); }
    }
    if (phase === 'fall') {
      let down = 0; for (const p of pieces) if (t > p.wait) { if (tumble(p, (t - p.wait) / (p.fall * 1.25), 1.75)) down++; }
      if (down === N && camT === 1) { status(`${N} pieces found in that picture`); button('Rebuild', true); go('pile'); }
    }
    guide();
    bucketIn = clamp(bucketIn + Math.sign(bucketGoal - bucketIn) * dt / .7); bucket.visible = bucketIn > 0;
    if (bucket.visible) {
      const x = hand.x; hand.lerp(pull, Math.min(1, dt * 14)); const v = (hand.x - x) / Math.max(dt, .001), far = Math.hypot(pull.x - hand.x, pull.y - hand.y);
      speed = lerp(speed, v, .3); stir = Math.min(1.2, lerp(stir, far * 5, Math.min(1, dt * 8))); if (phase === 'bucket' && grab) stirred += stir * dt * 4;
      const tip = phase === 'throw' ? ease(t / .4) * (1 - ease((t - 1) / .5)) : 0;
      bucket.position.copy(hand); bucket.position.x += 2.6 * (1 - ease(bucketIn)); bucket.position.y += tip * .25; bucket.rotation.set(tip * 1.9, 0, clamp(-speed * .16, -.6, .6)); bucket.updateMatrixWorld();
    }
    if (phase === 'scoop') {
      slosh(dt);
      for (const p of pieces) {
        const k = clamp((t - .55 - p.sort * .7) / .65), e = ease(k), over = bucket.localToWorld(upAxis.copy(p.inside)); if (k === 1 && !p.loose) pour(p, over.x, over.y, over.z, .012);
        const P = p.loose ? p.at : p.land.clone().lerp(over, e); if (!p.loose) P.y += Math.sin(Math.PI * e) * .4; setBit(p.id, P, p.rest.clone().slerp(heldQ(p), e), p.bend, p.twist, lerp(1, p.small, e));
      }
      if (t > 2.4) { button('Throw', true); status(''); go('bucket'); }
    }
    if (phase === 'bucket') {
      if (!grab) pull.set(HOLD.x + (stirred < .8 && !calm ? Math.sin(t * 11) * .09 * Math.max(0, Math.sin(t * 2.2)) : 0), HOLD.y, HOLD.z);   // a small wiggle, to show what to do
      slosh(dt); for (const p of pieces) setBit(p.id, p.at, heldQ(p), p.bend, p.twist, p.small);
    }
    if (phase === 'throw') {
      let down = 0; slosh(dt);
      for (const p of pieces) {
        const k = clamp((t - .3 - p.wait) / .85); if (k === 1) down++;
        if (!k) { p.mouth = p.at.clone(); p.mouthQ = heldQ(p); } else p.loose = false;
        const P = p.mouth.clone().lerp(p.land, k); P.y += Math.sin(Math.PI * k) * (.35 + p.sort * .35) * (1 - k * .5);
        setBit(p.id, P, p.mouthQ.clone().slerp(p.rest, ease(k)).multiply(tumbler.setFromAxisAngle(p.spin, p.turn * 2 * Math.sin(Math.PI * k) * (1 - k))), p.bend, p.twist, lerp(p.small, 1, ease(k * 1.6)));
      }
      if (t > 1.6) bucketGoal = 0;
      if (down === N && t > 1.8) { button('Rebuild', true); status(`${N} pieces, thrown ${thrown === 1 ? 'once' : thrown === 2 ? 'twice' : thrown + ' times'}`); go('pile', 'pile', 1.1); }
    }
    if (phase === 'replay' || phase === 'done' && play) runReplay(calm ? dt * 6 : dt);
    if (phase === 'lift') {
      let all = true;
      for (const p of pieces) {
        const k = clamp((t - p.lag) / 1.35), e = ease(k); if (k < 1) all = false;
        const P = p.land.clone().lerp(p.slot, e); P.y += Math.sin(Math.PI * e) * (.22 + p.sort * .16);
        setBit(p.id, P, p.rest.clone().slerp(p.lie, ease(k * 1.15)), p.bend * (1 - e), p.twist * (1 - e));
      }
      if (all && t > 2.3) { status(cutStraight() ? 'Matching colors along the edges' : 'Comparing torn edges'); go('think'); }
    }
    if (phase === 'think' && result && t > .7) {
      if (result.order) { placeResult(); if (play) { status('Replaying the solve'); button('Rebuild', false); go('replay', 'desk', .9); } else go('build', loose ? 'desk' : null, .8); }
      else if (loose) { status('These pieces would not fit together. They should be straight-cut rectangles, or upright strips with torn edges.'); button('Start over', true); go('done'); }
      else { status('The solver could not finish this one. Try shredding it again.'); button('Shred again', true); go('done'); }
    }
    if (phase === 'build') {
      let n = 0;
      for (const p of solved) {
        const k = clamp((t - p.at) / .62), e = ease(k); if (k >= 1) n++;
        const P = p.slot.clone().lerp(p.home, e); P.y += Math.sin(Math.PI * e) * .13; setBit(p.id, P, flatAt(0, Math.sin(Math.PI * e) * .12), Math.sin(Math.PI * e) * .8);
      }
      status(`${n} of ${N} pieces placed`);
      if (t > solved.end - 1.1 && to === 'desk') move('done', 1.9);
      if (n === N && camT === 1) {
        status(`Rebuilt in ${(result.ms / 1000).toFixed(1)} seconds of solving, after ${result.tried} starting guesses.`); button('Shred again', true); go('done'); }
    }
    if (phase === 'return') {
      const e = ease(t / 2), p = sheetGeo.attributes.position; if (t >= 2) { drop = 0; grow = 1; sheet.scale.setScalar(1); go('idle'); button('Shred', true); status('Press Shred, or upload a photo or a sheet of pieces.'); }
      else { for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(Math.PI * e) * (flat[i * 3 + 1] / SHEET_H) ** 2 * .18); p.needsUpdate = true; sheetGeo.computeVertexNormals();
        sheet.material.clippingPlanes = []; sheet.position.set(0, lerp(.004, REST_Y + SHEET_H / 2, e) + Math.sin(Math.PI * e) * .08, lerp(DESK_Z, 0, e)); sheet.quaternion.copy(lying).slerp(standing, ease(e * 1.1)); sheet.scale.setScalar(lerp(grow, 1, e)); }
    }
    bits.count = N; below.constant = ['lower', 'feed'].includes(phase) ? CUT : 9; bits.instanceMatrix.needsUpdate = true; curl.needsUpdate = true;
  }

  status('Press Shred, or upload a photo or a sheet of pieces.'); button('Shred', true);
  let last = 0, clock = 0; const frame = dt => { clock += dt; step(dt, clock); aim(dt); renderer.render(scene, camera); };
  if (location.hash === '#film') window.film = { frame, phase: () => phase, result: () => result && { ...result, order: result.order?.length }, n: () => N, check: () => solved?.filter(p => Math.hypot(p.home.x - ((p.c + .5) * CW - PAGE_W / 2) * K, p.home.z - DESK_Z - ((p.r + .5) * CH - PAGE_H / 2) * K) > 1.5 * K).length };
  else renderer.setAnimationLoop(now => { const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; frame(dt); });
}
