// Screenshot renderer (fallback: no usable headless Chrome on this machine —
// /opt/meta-chromium/chrome refuses to start: "Hatch WebGL domain policy is required").
// It runs the game's OWN code (game/src/main.js) in Node with a recording Canvas2D stub,
// capturing every draw call of the staged ?shot= scenes; render-shots.py rasterises the
// recorded ops to JPEG. Same scene code, same layout — only the rasteriser differs.
// Usage: node render-shots.mjs <cover|map|quest|win> > ops.json
import { writeFileSync } from 'node:fs';

const shot = process.argv[2] || 'cover';
const ops = [];
let m = [1, 0, 0, 1, 0, 0]; // a c e / b d f
const stack = [];
let state = { fill: '#000', stroke: '#000', lw: 1, alpha: 1, font: '16px serif', align: 'left', dash: [], dashOff: 0 };
let path = []; // list of subpaths, each list of [x,y] device points
let cur = null;
const pt = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleF = () => Math.hypot(m[0], m[1]);
function styleOf(s) {
  if (typeof s === 'string') return { color: s };
  return s; // gradient record
}
const ctx = {
  get fillStyle() { return state.fill; }, set fillStyle(v) { state.fill = v; },
  get strokeStyle() { return state.stroke; }, set strokeStyle(v) { state.stroke = v; },
  get lineWidth() { return state.lw; }, set lineWidth(v) { state.lw = v; },
  get globalAlpha() { return state.alpha; }, set globalAlpha(v) { state.alpha = v; },
  get font() { return state.font; }, set font(v) { state.font = v; },
  get textAlign() { return state.align; }, set textAlign(v) { state.align = v; },
  set textBaseline(v) {}, set lineCap(v) {}, set lineJoin(v) {},
  get lineDashOffset() { return state.dashOff; }, set lineDashOffset(v) { state.dashOff = v; },
  save() { stack.push({ m: [...m], state: { ...state, dash: [...state.dash] } }); ops.push({ op: 'save' }); },
  restore() { const s = stack.pop(); if (s) { m = s.m; state = s.state; } ops.push({ op: 'restore' }); },
  translate(x, y) { m = [m[0], m[1], m[2], m[3], m[4] + m[0] * x + m[2] * y, m[5] + m[1] * x + m[3] * y]; },
  scale(x, y) { m = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]]; },
  rotate(a) {
    const c = Math.cos(a), s = Math.sin(a);
    m = [m[0] * c + m[2] * s, m[1] * c + m[3] * s, -m[0] * s + m[2] * c, -m[1] * s + m[3] * c, m[4], m[5]];
  },
  beginPath() { path = []; cur = null; },
  moveTo(x, y) { cur = [pt(x, y)]; path.push(cur); },
  lineTo(x, y) { if (!cur) this.moveTo(x, y); else cur.push(pt(x, y)); },
  closePath() { if (cur && cur.length) cur.push([...cur[0]]); },
  quadraticCurveTo(cx, cy, x, y) {
    if (!cur) this.moveTo(cx, cy);
    const [x0, y0] = cur[cur.length - 1], [ccx, ccy] = pt(cx, cy), [x1, y1] = pt(x, y);
    for (let i = 1; i <= 18; i++) {
      const t = i / 18, u = 1 - t;
      cur.push([u * u * x0 + 2 * u * t * ccx + t * t * x1, u * u * y0 + 2 * u * t * ccy + t * t * y1]);
    }
  },
  arc(x, y, r, a0, a1) { this.ellipse(x, y, r, r, 0, a0, a1); },
  ellipse(x, y, rx, ry, rot, a0, a1) {
    const n = 42, pts = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n;
      const ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
      pts.push(pt(x + ex * Math.cos(rot) - ey * Math.sin(rot), y + ex * Math.sin(rot) + ey * Math.cos(rot)));
    }
    if (cur && cur.length && Math.hypot(cur[cur.length - 1][0] - pts[0][0], cur[cur.length - 1][1] - pts[0][1]) > 0.01) cur.push(pts[0]);
    if (!cur) { cur = []; path.push(cur); }
    cur.push(...pts.slice(1));
  },
  roundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    const corners = [[x + w - r, y + r, -Math.PI / 2], [x + w - r, y + h - r, 0], [x + r, y + h - r, Math.PI / 2], [x + r, y + r, Math.PI]];
    let first = true;
    for (const [cx, cy, a0] of corners) {
      for (let i = 0; i <= 8; i++) {
        const a = a0 + (Math.PI / 2) * i / 8;
        const p = pt(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        if (first) { cur = [p]; path.push(cur); first = false; } else cur.push(p);
      }
    }
    this.closePath();
  },
  rect(x, y, w, h) { cur = [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h), pt(x, y)]; path.push(cur); },
  clip() { ops.push({ op: 'clip', path }); },
  fill() { ops.push({ op: 'fill', path, style: styleOf(state.fill), alpha: state.alpha }); },
  stroke() {
    ops.push({ op: 'stroke', path, style: styleOf(state.stroke), alpha: state.alpha,
      lw: state.lw * scaleF(), dash: state.dash.map(d => d * scaleF()), dashOff: state.dashOff * scaleF() });
  },
  fillRect(x, y, w, h) {
    const p = [[pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h), pt(x, y)]];
    ops.push({ op: 'fill', path: p, style: styleOf(state.fill), alpha: state.alpha });
  },
  strokeRect(x, y, w, h) { this.beginPath(); this.rect(x, y, w, h); this.stroke(); },
  clearRect() {},
  setLineDash(d) { state.dash = [...d]; },
  createLinearGradient(x0, y0, x1, y1) {
    const g = { grad: 'linear', from: pt(x0, y0), to: pt(x1, y1), stops: [] };
    g.addColorStop = (o, c) => g.stops.push([o, c]);
    return g;
  },
  createRadialGradient(x0, y0, r0, x1, y1, r1) {
    const g = { grad: 'radial', from: pt(x0, y0), to: pt(x1, y1), r0: r0 * scaleF(), r1: r1 * scaleF(), stops: [] };
    g.addColorStop = (o, c) => g.stops.push([o, c]);
    return g;
  },
  measureText(t) {
    const size = parseFloat((state.font.match(/([\d.]+)px/) || [0, 16])[1]);
    return { width: t.length * size * (state.font.includes('700') ? 0.54 : 0.5) };
  },
  fillText(t, x, y) {
    const size = parseFloat((state.font.match(/([\d.]+)px/) || [0, 16])[1]) * scaleF();
    ops.push({ op: 'text', text: t, at: pt(x, y), size, bold: /700|bold/.test(state.font),
      align: state.align, style: styleOf(state.fill), alpha: state.alpha });
  },
};
const canvas = { width: 1280, height: 720, getContext: () => ctx, addEventListener() {}, style: {} };
globalThis.document = { getElementById: id => id === 'game' ? canvas : { textContent: '' } };
globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
globalThis.location = { search: `?shot=${shot}&seed=1` };
globalThis.addEventListener = () => {};
let frames = 0;
globalThis.requestAnimationFrame = cb => { if (frames++ < 3) cb(1000 + frames * 16.7); };

await import('./game/src/main.js');
writeFileSync(process.argv[3] || `/tmp/ow-${shot}.json`, JSON.stringify(ops));
console.log(shot, ops.length, 'draw ops recorded');
