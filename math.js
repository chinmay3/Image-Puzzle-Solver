// The panel beside the scene. Every number in it comes from the C++ solver; nothing here is worked out for show.
const FACE = ['top', 'right', 'bottom', 'left'], $ = id => document.getElementById(id), INK = '#0b0b0b';
const f2 = v => v >= 1e8 ? 'none' : v >= 1000 ? Math.round(v).toLocaleString('en-US') : v >= 100 ? v.toFixed(1) : v.toFixed(2), whole = v => Math.round(v).toLocaleString('en-US'), rgb = v => v.map(x => (x < 0 ? '\u2212' : '') + Math.abs(x).toFixed(1)).join(', ');
const ms = v => v < 1 ? 'under 1 ms' : v < 1000 ? Math.round(v) + ' ms' : (v / 1000).toFixed(1) + ' s';
const eq = s => `<div class="eq"><math display="block">${s}</math></div>`, mi = s => `<mi>${s}</mi>`, mn = s => `<mn>${s}</mn>`, mo = s => `<mo>${s}</mo>`, row = s => `<mrow>${s}</mrow>`, sub = (a, b) => `<msub>${a}<mrow>${b}</mrow></msub>`;
const D = (a, b) => sub(mi('D'), mn(a) + mo('\u2192') + mn(b)), rows = list => `<dl>${list.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`, say = s => `<p>${s}</p>`;
const jumpy = sub(mi('\u0394'), mi('i')) + mo('\u2212') + sub(mi('\u03bc'), mi('a')), T = mi('T');
const FORMULA = eq(sub(mi('D'), mi('a') + mo('\u2192') + mi('b')) + mo('=') + `<msqrt><mfrac>${mn(1)}${mi('n')}</mfrac><munder>${mo('\u2211')}${mi('i')}</munder><msup>${row(mo('(') + jumpy + mo(')'))}${T}</msup><msubsup>${mi('S')}${mi('a')}${row(mo('\u2212') + mn(1))}</msubsup>${mo('(')}${jumpy}${mo(')')}</msqrt>`);

function canvas(id, h) {                        // a crisp canvas as wide as the panel
  const c = $(id), w = c.parentElement.clientWidth - 48, k = Math.min(devicePixelRatio, 2); c.hidden = !h; c.style.height = h + 'px'; c.width = w * k; c.height = h * k;
  const g = c.getContext('2d'); g.scale(k, k); return [g, w];
}
function badge(g, x, y, n) { g.font = '500 13px Geist, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; const w = g.measureText(n).width + 12; g.fillStyle = '#fff'; g.fillRect(x - w / 2, y - 10, w, 20); g.fillStyle = INK; g.fillText(n, x, y + .5); }

// piece(i) gives a function that draws piece i, upright and centred, w by h; spot(i) gives its place in the finished picture
export function showMath(r, pos, { piece, spot, tilt }) {
  const N = r.found.length, stage = pos <= N ? 0 : pos === N + 1 ? 1 : 2; document.querySelectorAll('#stages button').forEach((b, i) => b.setAttribute('aria-pressed', i === stage));
  if (stage === 0) findPiece(r, pos, piece, tilt); else if (stage === 1) compareAll(r); else joinPieces(r, pos - N - 2, piece, spot);
}

function findPiece(r, pos, piece, tilt) {
  const N = r.found.length, i = r.found.findIndex(f => f.number === Math.max(1, pos)), f = r.found[i], [g, w] = canvas('pic', 156), box = f.box.map(Number), lo = Math.min(...box), hi = Math.max(...box);
  $('title').textContent = pos ? `Finding piece ${pos} of ${N}` : `Finding ${N} pieces`;
  const a = tilt(i) * Math.PI / 180, [pw, ph] = f.flat % 180 ? [f.h, f.w] : [f.w, f.h], k = 100 / Math.hypot(pw, ph);                // the piece as it lay, in the tightest box
  g.save(); g.translate(66, 78); g.rotate(a); piece(i)(g, pw * k, ph * k); g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(-pw * k / 2 - 5, -ph * k / 2 - 5, pw * k + 10, ph * k + 10); g.restore();
  const X = 156, W = w - X - 6, y = v => 124 - (hi > lo ? (v - lo) / (hi - lo) : 0) * 96;
  g.strokeStyle = '#bbb'; g.lineWidth = 1; g.beginPath(); g.moveTo(X, 134.5); g.lineTo(X + W, 134.5); g.stroke();
  g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); box.forEach((v, t) => g[t ? 'lineTo' : 'moveTo'](X + t / 89 * W, y(v))); g.stroke();
  const at = f.angle % 90; g.fillStyle = INK; g.beginPath(); g.arc(X + at / 89 * W, y(lo), 5, 0, 7); g.fill();
  g.fillStyle = '#555'; g.font = '12px Geist, Arial, sans-serif'; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillText('0°', X, 150); g.textAlign = 'right'; g.fillText('89°', X + W, 150); g.textAlign = 'center'; g.fillText('tilt', X + W / 2, 150);
  canvas('seam', 0);
  $('sums').innerHTML = say('Turn the box around the piece and keep the tilt where it is smallest. The curve is the size of the box at every tilt.')
    + eq(mi('\u03b8') + mo('=') + `<munder>${row(mi('arg') + '<mspace width=".15em"/>' + mi('min'))}${mi('t')}</munder>` + mi('w') + mo('(') + mi('t') + mo(')') + mo('\u00d7') + mi('h') + mo('(') + mi('t') + mo(')') + mo('=') + mn(f.angle.toFixed(2) + '°'))
    + rows([['Pixels brighter than 10', whole(f.pixels)], ['Box', `${f.w} × ${f.h}`], ['All pieces cut out in', ms(r.times.cut)]]);
}

function compareAll(r) {
  const N = r.found.length, w = $('pic').parentElement.clientWidth - 48, side = Math.min(w, Math.max(150, innerHeight * .34)), [c] = canvas('pic', side), img = new ImageData(N, N);
  r.table.forEach((v, i) => { const t = Math.min(1, Math.max(0, Math.log(v / 1.5) / Math.log(60))), a = (i / N | 0) === i % N ? 255 : 25 + 230 * t; img.data.set([a, a, a, 255], i * 4); });
  const small = Object.assign(document.createElement('canvas'), { width: N, height: N }); small.getContext('2d').putImageData(img, 0, 0); c.imageSmoothingEnabled = false; c.drawImage(small, 0, 0, side, side); canvas('seam', 0);
  $('title').textContent = `Comparing all ${whole(4 * N)} edges`;
  $('sums').innerHTML = say('Each square is a pair of pieces. The darker it is, the better their best edges match.') + FORMULA
    + say('Δ is the color jump across the join. μ and S are the jumps piece <i>a</i> normally has near that edge, so D is how unusual this one is. Both directions are added up.')
    + eq(mi('score') + mo('=') + sub(mi('D'), mi('a') + mo('\u2192') + mi('b')) + mo('+') + sub(mi('D'), mi('b') + mo('\u2192') + mi('a')))
    + rows([['Edge pairs', whole(r.pairs)], ['Pixels compared', whole(r.pixels)], ['Time', ms(r.times.score)]]);
}

function joinPieces(r, k, piece, spot) {
  const s = r.steps[k], J = r.steps.length; $('title').textContent = `Join ${k + 1} of ${J}`;
  const [g, w] = canvas('pic', 150), a = s.a && spot(s.a.i), b = s.b && spot(s.b.i);
  const put = (i, p, x, y, z, n) => { g.save(); g.translate(x, y); g.rotate(p.turn * Math.PI / 2); const across = p.turn % 2; piece(i)(g, (across ? p.h : p.w) * z, (across ? p.w : p.h) * z); g.restore(); badge(g, x, y, n); };
  if (a && b) {                                 // the two pieces as they end up, pulled a little apart
    const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][s.a.face], x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), W = Math.max(a.x + a.w, b.x + b.w) - x0, H = Math.max(a.y + a.h, b.y + b.h) - y0, z = Math.min((w - 16) / W, 134 / H), ox = (w - W * z) / 2, oy = (150 - H * z) / 2;
    put(s.a.i, a, ox + (a.x + a.w / 2 - x0) * z - dx * 4, oy + (a.y + a.h / 2 - y0) * z - dy * 4, z, s.a.number); put(s.b.i, b, ox + (b.x + b.w / 2 - x0) * z + dx * 4, oy + (b.y + b.h / 2 - y0) * z + dy * 4, z, s.b.number);
  } else if (s.piece) { const p = spot(s.piece.i), z = Math.min((w - 16) / p.w, 134 / p.h); put(s.piece.i, p, w / 2, 75, z, s.piece.number); }
  const n = s.seam.length / 7;
  if (n) {                                      // both edges, pixel by pixel, and how unusual each jump is
    const [q, W] = canvas('seam', 74), one = W / n, cost = i => s.seam[i * 7 + 6]; let top = 1; for (let i = 0; i < n; i++) top = Math.max(top, cost(i));
    for (let i = 0; i < n; i++) {
      const c = o => `rgb(${s.seam[i * 7 + o] | 0},${s.seam[i * 7 + o + 1] | 0},${s.seam[i * 7 + o + 2] | 0})`;
      q.fillStyle = c(0); q.fillRect(i * one, 0, one + .6, 17); q.fillStyle = c(3); q.fillRect(i * one, 19, one + .6, 17); q.fillStyle = INK; const h = Math.max(1, cost(i) / top * 30); q.fillRect(i * one, 74 - h, Math.max(1, one - 1), h);
    }
  } else canvas('seam', 0);
  const total = s.devA + s.devB; let t = '';
  if (s.a) t += say(`<b>${FACE[s.a.face][0].toUpperCase() + FACE[s.a.face].slice(1)} of ${s.a.number}, ${FACE[s.b.face]} of ${s.b.number}.</b> ${s.kind ? 'These lead the join between two groups.' : 'Both edges side by side. The bars show how unusual the jump is at each pixel.'}`);
  if (s.kind === 0) {
    const most = Math.max(...s.rivals.map(x => x.score), 1e-6);
    t += eq(D(s.a.number, s.b.number) + mo('+') + D(s.b.number, s.a.number) + mo('=') + mn(f2(s.devA)) + mo('+') + mn(f2(s.devB)) + mo('=') + mn(f2(s.value)))
      + say(`Closest matches for the ${FACE[s.list.face]} of ${s.list.number}:`)
      + `<ol>${s.rivals.map(x => { const it = [s.a, s.b].some(y => y.number === x.number && y.face === x.face); return `<li${it ? ' class="it"' : ''}><span>${x.number} ${FACE[x.face]}</span><i style="width:${Math.max(1, x.score / most * 100)}%"></i><b>${f2(x.score)}</b></li>`; }).join('')}</ol>`
      + eq(mi('ratio') + mo('=') + `<mfrac>${mn(f2(s.value))}${mn(f2(s.rival))}</mfrac>` + mo('=') + mn(s.ratio.toFixed(3)) + mo('\u2264') + mn('0.80'))
      + rows([['Verdict', 'Sure, so join them'], ['Average jump (r, g, b)', rgb(s.jump)], [`Usual step in ${s.a.number}`, rgb(s.usual)], ['Pixels compared', n], ['Group size', `${s.sizeA} + ${s.sizeB} = ${s.sizeA + s.sizeB}`]]);
  } else if (s.kind === 1) t += say('No single match was sure enough here, so the two groups are judged by everything that touches between them.')
    + eq(mo('(') + mn(f2(s.devA)) + mo('+') + mn(f2(s.devB)) + mo(')') + mo('\u00d7') + mo('(') + mn(1) + mo('+') + `<mfrac>${mn(40)}${mn(s.n)}</mfrac>` + mo(')') + mo('=') + mn(f2(s.value)))
    + rows([['Verdict', 'Lowest of all, so join them'], ['Pixels touching', s.n], ['Group size', `${s.sizeA} + ${s.sizeB} = ${s.sizeA + s.sizeB}`]]);
  else t += say(`Piece ${s.piece.number} was left over. It goes in the gap where it fits best.`) + eq(mo('(') + mn(f2(s.devA)) + mo('+') + mn(f2(s.devB)) + mo(')') + mo('\u00d7') + mn((s.value / (total || 1)).toFixed(2)) + mo('=') + mn(f2(s.value))) + rows([['Pixels touching', s.n], ['Pieces already placed', s.sizeA]]);
  $('sums').innerHTML = t;
}
