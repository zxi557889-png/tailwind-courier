// TAILWIND COURIER — the wind draws your road.
// An original open-world courier game: 6 regions, 14 landmarks, 8 NPCs, 12 deliveries,
// 40 sky-seeds, 6 wind-beacons, one sail-cart. On foot you are steady; in the cart the
// turning wind decides your speed, so the fastest route is rarely the straight line.
import {
  WORLD, REGIONS, regionAt, WATERS, inWater, LANDMARKS, landmark, ROADS, NPCS, npc, npcPos,
  QUESTS, BEACONS, seedPositions, windAt, sailPoint, cartSpeed, groundFactor, SPEEDS,
  newGame, objective, interact, collectSeeds, rating, rng,
} from './logic.js';

const cv = document.getElementById('game'), ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = parseInt(params.get('seed') || '1', 10) || 1;
let W = 1280, H = 720;
function resize() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
addEventListener('resize', resize); resize();

// ---------- state ----------
let g = newGame(SEED);
let mode = 'title'; // title | play | help | map | journal | win
let heading = -0.6, cartHeading = 0.4, walkPhase = 0, trim = 0, toast = null, dialogue = null;
let waypoint = null, mouse = { x: 0, y: 0 }, zoom = 1, regionBanner = null, lastRegion = null;
let muted = false, audio = null, saveNote = '';
const seedsPos = seedPositions(SEED);
const keys = new Set();

function save() {
  if (SHOT) return;
  try {
    localStorage.setItem('tailwind-courier-save', JSON.stringify({
      questIndex: g.questIndex, carrying: g.carrying, done: g.done, seeds: g.seeds,
      beacons: g.beacons, x: g.x, y: g.y, cartX: g.cartX, cartY: g.cartY, inCart: g.inCart, t: g.t, won: g.won,
    }));
  } catch (e) { /* storage unavailable: play on without saving */ }
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem('tailwind-courier-save') || 'null');
    if (!s) return false;
    Object.assign(g, s); return true;
  } catch (e) { return false; }
}

// ---------- audio (synthesised, no files) ----------
function beep(freq, dur = 0.15, type = 'sine', gain = 0.08, slide = 0) {
  if (muted || SHOT) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), gn = audio.createGain(), t = audio.currentTime;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    gn.gain.setValueAtTime(gain, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn).connect(audio.destination); o.start(t); o.stop(t + dur);
  } catch (e) { /* no audio: fine */ }
}
const sfx = {
  pickup: () => { beep(660, .12); setTimeout(() => beep(990, .18), 90); },
  deliver: () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, .2), i * 95)); },
  seed: () => beep(1320, .12, 'triangle', .06, 500),
  beacon: () => beep(392, .5, 'triangle', .09, 392),
  cart: () => beep(220, .18, 'square', .04, 160),
  win: () => { [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => beep(f, .35), i * 140)); },
};

// ---------- deterministic decoration ----------
const decor = [];
{
  const r = rng(SEED * 31 + 7);
  for (let i = 0; i < 2600; i++) {
    const x = r() * WORLD.w, y = r() * WORLD.h;
    if (inWater(x, y)) continue;
    if (LANDMARKS.some(l => Math.hypot(l.x - x, l.y - y) < 150)) continue;
    const reg = regionAt(x, y).id;
    const kind = reg === 'pine' ? 'pine' : reg === 'desert' ? (r() < .5 ? 'cactus' : 'rock')
      : reg === 'snow' ? (r() < .6 ? 'snowpine' : 'rock') : reg === 'ash' ? (r() < .5 ? 'emberrock' : 'dead')
      : reg === 'coast' ? (r() < .5 ? 'palm' : 'grass') : (r() < .55 ? 'tree' : 'grass');
    decor.push({ x, y, kind, s: 0.7 + r() * 0.8, v: r() });
  }
  decor.sort((a, b) => a.y - b.y);
}
// wind ribbon particles
const ribbons = Array.from({ length: 90 }, (_, i) => ({ x: (i * 613) % WORLD.w, y: (i * 389) % WORLD.h, p: i / 90 }));

// ---------- helpers ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function panel(x, y, w, h, fill = 'rgba(18,24,32,0.82)') {
  ctx.fillStyle = fill; rr(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,235,190,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(str, x, y, size = 16, color = '#fff7e6', align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillText(str, x + 1.5, y + 1.5);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function wrap(str, x, y, maxW, size = 15, color = '#fff7e6', lh = 21) {
  ctx.font = `500 ${size}px Georgia, serif`;
  const words = str.split(' '); let line = '', yy = y;
  for (const w of words) {
    if (ctx.measureText(line + w).width > maxW && line) { text(line, x, yy, size, color, 'left', 500); yy += lh; line = ''; }
    line += w + ' ';
  }
  if (line) text(line.trim(), x, yy, size, color, 'left', 500);
  return yy + lh;
}
function showToast(title, body) { toast = { title, body, until: performance.now() + 4200 }; }
function dayPhase(t) { const p = ((t / 240) % 1 + 1) % 1; return p; } // 0 dawn … 0.5 dusk-ish
function clockLabel(t) {
  const mins = Math.floor(dayPhase(t) * 24 * 60 + 360) % 1440;
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

// ---------- input ----------
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys.add(k);
  if (mode === 'title' && (k === 'enter' || k === ' ')) startPlay(false);
  else if (mode === 'title' && k === 'c') startPlay(true);
  else if (mode === 'win' && k === 'enter') { g = newGame(SEED); mode = 'title'; }
  else if (k === 'h') mode = mode === 'help' ? 'play' : 'help';
  else if (k === 'm' || k === 'tab') { e.preventDefault(); mode = mode === 'map' ? 'play' : 'map'; }
  else if (k === 'j') mode = mode === 'journal' ? 'play' : 'journal';
  else if (k === 'escape') mode = 'play';
  else if (k === 'e' && mode === 'play') doInteract();
  else if (k === 'f' && mode === 'play') toggleCart();
  else if (k === 'n') { muted = !muted; showToast(muted ? 'Sound off' : 'Sound on', 'Press N to toggle sound.'); }
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
cv.addEventListener('mousemove', e => { mouse = { x: e.clientX, y: e.clientY }; });
cv.addEventListener('wheel', e => { zoom = clamp(zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.55, 1.8); }, { passive: true });
cv.addEventListener('click', e => {
  if (mode === 'title') { startPlay(false); return; }
  if (mode === 'map') {
    const m = mapRect();
    waypoint = { x: (e.clientX - m.x) / m.w * WORLD.w, y: (e.clientY - m.y) / m.h * WORLD.h };
    showToast('Waypoint set', 'The gold pin marks your course. Press M to return to the road.');
    return;
  }
  if (mode !== 'play') return;
  // click near an NPC / objective = interact; otherwise set a waypoint in the world
  const cam = camera();
  const wx = cam.x + (e.clientX - W / 2) / zoom, wy = cam.y + (e.clientY - H / 2) / zoom;
  const o = objective(g);
  if ((o && Math.hypot(wx - o.x, wy - o.y) < 150) || NPCS.some(n => { const p = npcPos(n); return Math.hypot(wx - p.x, wy - p.y) < 90; })) doInteract();
  else waypoint = { x: clamp(wx, 0, WORLD.w), y: clamp(wy, 0, WORLD.h) };
});
function startPlay(continueSave) {
  if (continueSave && load()) saveNote = 'Save restored.';
  else if (!continueSave) { g = newGame(SEED); }
  mode = 'play';
  const o = objective(g);
  if (o) showToast('Delivery ' + (g.questIndex + 1) + ' of 12', o.label + '. Follow the gold route — but mind the wind.');
}
function toggleCart() {
  if (g.inCart) { g.inCart = false; g.x = g.cartX + 40; g.y = g.cartY + 30; showToast('On foot', 'Boots are slow but sure. The cart waits where you left it.'); }
  else if (Math.hypot(g.x - g.cartX, g.y - g.cartY) < 130) {
    g.inCart = true; sfx.cart();
    showToast('Sail-cart!', 'Steer with WASD. Wind astern = flying; head-to-wind = becalmed. Hold SPACE to trim the sail.');
  } else showToast('The cart is elsewhere', 'Follow the little sail icon on the minimap back to your cart.');
  save();
}
function doInteract() {
  // talk to a nearby NPC first for flavour, then quest/beacon logic
  const near = NPCS.find(n => { const p = npcPos(n); return Math.hypot(g.x - p.x, g.y - p.y) < 130; });
  const ev = interact(g, g.x, g.y, 140);
  if (ev === 'pickup') {
    const q = QUESTS[g.questIndex]; sfx.pickup();
    dialogue = { name: npc(q.from).name, line: `“${q.parcel} — ${q.note}”` };
    showToast('Parcel collected', `Deliver ${q.parcel} to ${landmark(q.to).name}.`);
  } else if (ev === 'deliver') {
    sfx.deliver();
    const o = objective(g);
    showToast(`Delivered! ${g.done.length} of 12`, o ? 'Next: ' + o.label : '');
  } else if (ev === 'beacon') {
    sfx.beacon();
    showToast('Wind-beacon lit!', `${g.beacons.length} of 6 beacons now sing to the gust lanes. +60 score.`);
  } else if (ev === 'win') {
    sfx.win(); mode = 'win';
  } else if (near) {
    dialogue = { name: near.name, line: '“' + near.line + '”' };
  } else {
    const o = objective(g);
    if (o) showToast('Nothing here', o.label + ` — ${Math.round(Math.hypot(g.x - o.x, g.y - o.y))} paces ${compassTo(o.x - g.x, o.y - g.y)}.`);
  }
  if (ev) save();
}
function compassTo(dx, dy) {
  const dirs = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  return dirs[Math.round(((Math.atan2(dy, dx) / (Math.PI / 4)) % 8 + 8) % 8)];
}

// ---------- update ----------
function camera() {
  return { x: clamp(g.x, W / 2 / zoom, WORLD.w - W / 2 / zoom), y: clamp(g.y, H / 2 / zoom, WORLD.h - H / 2 / zoom) };
}
let lastTs = 0;
function update(dt) {
  if (mode !== 'play') return;
  g.t += dt;
  let dx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  let dy = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
  const moving = dx || dy;
  if (moving) {
    const len = Math.hypot(dx, dy); dx /= len; dy /= len;
    heading = Math.atan2(dy, dx);
    walkPhase += dt * (g.inCart ? 2 : 11);
    const wind = windAt(g.x, g.y, g.t);
    trim = (keys.has(' ') && g.inCart) ? Math.min(1, trim + dt * 2.2) : Math.max(0, trim - dt * 1.6);
    let speed;
    if (g.inCart) {
      cartHeading += ((heading - cartHeading + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 3.2);
      const nearBeacon = BEACONS.some(b => g.beacons.includes(b.id) && Math.hypot(g.x - b.x, g.y - b.y) < 700);
      speed = cartSpeed(cartHeading, wind, 1 + trim * 0.45) * (nearBeacon ? 1.18 : 1);
      dx = Math.cos(cartHeading); dy = Math.sin(cartHeading);
    } else {
      speed = (keys.has('shift') ? SPEEDS.footSprint : SPEEDS.foot);
    }
    speed *= groundFactor(g.x, g.y, g.inCart);
    g.x = clamp(g.x + dx * speed * dt, 40, WORLD.w - 40);
    g.y = clamp(g.y + dy * speed * dt, 40, WORLD.h - 40);
    if (g.inCart) { g.cartX = g.x; g.cartY = g.y; }
    if (waypoint && Math.hypot(g.x - waypoint.x, g.y - waypoint.y) < 50) waypoint = null;
  }
  const got = collectSeeds(g, g.x, g.y, seedsPos);
  if (got) { sfx.seed(); showToast('Sky-seed gathered', `${g.seeds.length} of 40 sky-seeds. They hum with stored wind.`); save(); }
  const reg = regionAt(g.x, g.y);
  if (lastRegion && reg.id !== lastRegion) regionBanner = { name: reg.name, until: performance.now() + 2600 };
  lastRegion = reg.id;
  // wind ribbons drift with the local wind
  for (const r of ribbons) {
    const w = windAt(r.x, r.y, g.t);
    r.x += Math.cos(w.angle) * (90 + 160 * w.strength) * dt;
    r.y += Math.sin(w.angle) * (90 + 160 * w.strength) * dt;
    if (r.x < 0 || r.x > WORLD.w || r.y < 0 || r.y > WORLD.h) {
      r.x = clamp(g.x + (Math.sin(r.p * 40 + g.t) * 1400), 0, WORLD.w);
      r.y = clamp(g.y + (Math.cos(r.p * 31 + g.t) * 1000), 0, WORLD.h);
    }
  }
  if (Math.floor(g.t * 2) !== Math.floor((g.t - dt) * 2)) save();
}

// ---------- drawing the world ----------
function drawGround(cam) {
  // biome washes: big soft discs per region, then a checker of subtle noise tiles
  ctx.fillStyle = '#87a85c'; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(zoom, zoom); ctx.translate(-cam.x, -cam.y);
  for (const r of REGIONS) {
    const grad = ctx.createRadialGradient(r.cx, r.cy, 200, r.cx, r.cy, 1900);
    grad.addColorStop(0, r.ground); grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(r.cx, r.cy, 1900, 0, 7); ctx.fill();
  }
  // mow stripes / texture patches
  ctx.globalAlpha = 0.10; ctx.fillStyle = '#ffffff';
  const r0 = rng(99);
  for (let i = 0; i < 260; i++) {
    const x = r0() * WORLD.w, y = r0() * WORLD.h;
    if (Math.abs(x - cam.x) > W / zoom || Math.abs(y - cam.y) > H / zoom) continue;
    ctx.beginPath(); ctx.ellipse(x, y, 90 + r0() * 160, 40 + r0() * 70, r0() * 3, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // water
  for (const w of WATERS) {
    const grad = ctx.createRadialGradient(w.x, w.y, 40, w.x, w.y, Math.max(w.rx, w.ry));
    grad.addColorStop(0, '#7fc4d8'); grad.addColorStop(0.8, '#4d94b8'); grad.addColorStop(1, '#3d7fa5');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.ellipse(w.x, w.y, w.rx, w.ry, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + g.t * 0.15;
      ctx.beginPath();
      ctx.ellipse(w.x + Math.cos(a) * w.rx * 0.45, w.y + Math.sin(a) * w.ry * 0.45, 46, 10, 0.2, 0, 7);
      ctx.stroke();
    }
    text(w.name, w.x, w.y - w.ry * 0.55, 26, 'rgba(240,252,255,0.9)', 'center', 700);
  }
  // roads (the route network)
  for (const [a, b] of ROADS) {
    const A = landmark(a), B = landmark(b);
    ctx.strokeStyle = 'rgba(120,90,55,0.55)'; ctx.lineWidth = 26; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(A.x, A.y);
    ctx.quadraticCurveTo((A.x + B.x) / 2 + Math.sin(A.x) * 120, (A.y + B.y) / 2 + Math.cos(B.y) * 120, B.x, B.y); ctx.stroke();
    ctx.strokeStyle = 'rgba(226,204,160,0.9)'; ctx.lineWidth = 17; ctx.stroke();
    ctx.strokeStyle = 'rgba(160,125,75,0.65)'; ctx.lineWidth = 2.5; ctx.setLineDash([16, 20]); ctx.stroke(); ctx.setLineDash([]);
  }
  // gold objective route line
  const o = objective(g);
  if (o && mode !== 'title') {
    ctx.strokeStyle = 'rgba(255,196,64,0.95)'; ctx.lineWidth = 6; ctx.setLineDash([22, 16]);
    ctx.lineDashOffset = -g.t * 60;
    ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(o.x, o.y); ctx.stroke(); ctx.setLineDash([]);
    // pulsing objective ring + parcel marker
    const pr = 52 + Math.sin(g.t * 4) * 9;
    ctx.strokeStyle = '#ffc440'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(o.x, o.y, pr, 0, 7); ctx.stroke();
    ctx.fillStyle = '#ffc440';
    ctx.beginPath(); ctx.moveTo(o.x, o.y - pr - 44); ctx.lineTo(o.x - 17, o.y - pr - 78); ctx.lineTo(o.x + 17, o.y - pr - 78); ctx.closePath(); ctx.fill();
    text(o.kind === 'pickup' ? '✉ collect' : '✉ deliver', o.x, o.y - pr - 96, 25, '#ffe9a8', 'center', 700);
  }
  if (waypoint) {
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3; ctx.setLineDash([8, 10]);
    ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(waypoint.x, waypoint.y); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(waypoint.x, waypoint.y, 10, 0, 7); ctx.fill();
    text('⚑ waypoint', waypoint.x, waypoint.y - 30, 21, '#ffffff', 'center', 700);
  }
  ctx.restore();
}

function drawDecor(cam) {
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(zoom, zoom); ctx.translate(-cam.x, -cam.y);
  const vx = W / zoom / 2 + 90, vy = H / zoom / 2 + 90;
  for (const d of decor) {
    if (Math.abs(d.x - cam.x) > vx || Math.abs(d.y - cam.y) > vy) continue;
    const s = d.s;
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath(); ctx.ellipse(d.x + 8 * s, d.y + 6 * s, 22 * s, 8 * s, 0, 0, 7); ctx.fill();
    if (d.kind === 'tree' || d.kind === 'pine' || d.kind === 'snowpine') {
      ctx.fillStyle = '#6b4a2e'; ctx.fillRect(d.x - 4 * s, d.y - 6 * s, 8 * s, 18 * s);
      const cols = d.kind === 'tree' ? ['#3f7a38', '#4c8a42', '#5b9a4e']
        : d.kind === 'pine' ? ['#26503a', '#2f6046', '#397052'] : ['#3a6355', '#47755f', '#e8f2f6'];
      cols.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y - (58 - i * 17) * s);
        ctx.lineTo(d.x - (30 - i * 7) * s, d.y - (8 + i * 13) * s);
        ctx.lineTo(d.x + (30 - i * 7) * s, d.y - (8 + i * 13) * s);
        ctx.closePath(); ctx.fill();
      });
    } else if (d.kind === 'cactus') {
      ctx.fillStyle = '#4e8a52'; rr(d.x - 8 * s, d.y - 52 * s, 16 * s, 56 * s, 8 * s); ctx.fill();
      rr(d.x - 26 * s, d.y - 38 * s, 12 * s, 26 * s, 6 * s); ctx.fill();
      rr(d.x + 14 * s, d.y - 30 * s, 12 * s, 20 * s, 6 * s); ctx.fill();
      ctx.fillStyle = '#e86a8a'; ctx.beginPath(); ctx.arc(d.x, d.y - 56 * s, 6 * s, 0, 7); ctx.fill();
    } else if (d.kind === 'palm') {
      ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = 7 * s;
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.quadraticCurveTo(d.x + 12 * s, d.y - 34 * s, d.x + 22 * s, d.y - 52 * s); ctx.stroke();
      ctx.strokeStyle = '#4c9455'; ctx.lineWidth = 6 * s;
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2 + d.v;
        ctx.beginPath(); ctx.moveTo(d.x + 22 * s, d.y - 52 * s);
        ctx.quadraticCurveTo(d.x + 22 * s + Math.cos(a) * 34 * s, d.y - 52 * s + Math.sin(a) * 16 * s - 12 * s,
          d.x + 22 * s + Math.cos(a) * 52 * s, d.y - 52 * s + Math.sin(a) * 30 * s + 10 * s); ctx.stroke();
      }
    } else if (d.kind === 'dead') {
      ctx.strokeStyle = '#4a3a34'; ctx.lineWidth = 6 * s;
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + 4 * s, d.y - 44 * s);
      ctx.moveTo(d.x + 2 * s, d.y - 28 * s); ctx.lineTo(d.x - 22 * s, d.y - 44 * s);
      ctx.moveTo(d.x + 3 * s, d.y - 36 * s); ctx.lineTo(d.x + 26 * s, d.y - 52 * s); ctx.stroke();
    } else if (d.kind === 'grass') {
      ctx.strokeStyle = d.v < .5 ? '#5d9448' : '#74a854'; ctx.lineWidth = 3.5 * s;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath(); ctx.moveTo(d.x + i * 6 * s, d.y);
        ctx.quadraticCurveTo(d.x + i * 8 * s, d.y - 14 * s, d.x + i * 11 * s + Math.sin(g.t * 2 + d.x) * 3, d.y - 24 * s); ctx.stroke();
      }
      if (d.v > .8) { ctx.fillStyle = '#f2d06b'; ctx.beginPath(); ctx.arc(d.x, d.y - 20 * s, 4.5 * s, 0, 7); ctx.fill(); }
    } else { // rock / emberrock
      ctx.fillStyle = d.kind === 'emberrock' ? '#57423c' : '#8d9299';
      ctx.beginPath();
      ctx.moveTo(d.x - 24 * s, d.y + 8 * s); ctx.lineTo(d.x - 12 * s, d.y - 20 * s);
      ctx.lineTo(d.x + 10 * s, d.y - 26 * s); ctx.lineTo(d.x + 26 * s, d.y + 6 * s); ctx.closePath(); ctx.fill();
      if (d.kind === 'emberrock') {
        ctx.fillStyle = `rgba(255,${120 + Math.floor(Math.sin(g.t * 3 + d.x) * 50)},40,0.9)`;
        ctx.beginPath(); ctx.arc(d.x + 2 * s, d.y - 8 * s, 5 * s, 0, 7); ctx.fill();
      }
    }
  }
  ctx.restore();
}

function house(x, y, s, wall, roof) {
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(x + 10, y + 8, 58 * s, 16 * s, 0, 0, 7); ctx.fill();
  ctx.fillStyle = wall; rr(x - 46 * s, y - 44 * s, 92 * s, 62 * s, 6); ctx.fill();
  ctx.strokeStyle = 'rgba(60,40,20,0.5)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = roof;
  ctx.beginPath(); ctx.moveTo(x - 58 * s, y - 42 * s); ctx.lineTo(x, y - 88 * s); ctx.lineTo(x + 58 * s, y - 42 * s); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5a4028'; rr(x - 11 * s, y - 16 * s, 22 * s, 34 * s, 4); ctx.fill();
  ctx.fillStyle = '#ffe9a8'; rr(x - 36 * s, y - 30 * s, 16 * s, 16 * s, 3); ctx.fill(); rr(x + 20 * s, y - 30 * s, 16 * s, 16 * s, 3); ctx.fill();
}
function drawLandmark(l) {
  const { x, y } = l;
  ctx.save(); ctx.translate(x, y);
  if (l.icon === 'town' || l.icon === 'village' || l.icon === 'lodge' || l.icon === 'port') {
    house(-95, 30, 0.85, '#e8dcc0', '#a8542e'); house(95, 36, 0.8, '#dccfb2', '#7a5c8a');
    house(0, -6, 1.15, '#f2e6c8', l.icon === 'lodge' ? '#5c7a8a' : '#b3542e');
    if (l.icon === 'town') { // clocktower
      ctx.fillStyle = '#cbb98f'; rr(-20, -168, 40, 92, 5); ctx.fill();
      ctx.fillStyle = '#8a4a2e'; ctx.beginPath(); ctx.moveTo(-28, -166); ctx.lineTo(0, -208); ctx.lineTo(28, -166); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff7e6'; ctx.beginPath(); ctx.arc(0, -140, 15, 0, 7); ctx.fill();
      ctx.strokeStyle = '#333'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, -140); ctx.lineTo(Math.cos(g.t * .1) * 10, -140 + Math.sin(g.t * .1) * 10); ctx.stroke();
    }
    if (l.icon === 'port') { // boats + crates
      for (const bx of [150, 205]) {
        ctx.fillStyle = '#7a4a2e'; ctx.beginPath();
        ctx.moveTo(bx - 42, 66); ctx.lineTo(bx + 42, 66); ctx.lineTo(bx + 26, 92); ctx.lineTo(bx - 26, 92); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#5a4028'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(bx, 66); ctx.lineTo(bx, 6); ctx.stroke();
        ctx.fillStyle = '#f6efdc'; ctx.beginPath(); ctx.moveTo(bx + 3, 10); ctx.lineTo(bx + 34, 58); ctx.lineTo(bx + 3, 58); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#a87c4a'; rr(-150, 48, 34, 34, 4); ctx.fill(); rr(-116, 56, 28, 28, 4); ctx.fill();
    }
  } else if (l.icon === 'windmill') {
    ctx.fillStyle = '#e2d4b4'; ctx.beginPath();
    ctx.moveTo(-34, 46); ctx.lineTo(-20, -92); ctx.lineTo(20, -92); ctx.lineTo(34, 46); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8a4a2e'; ctx.beginPath(); ctx.moveTo(-28, -90); ctx.lineTo(0, -126); ctx.lineTo(28, -90); ctx.closePath(); ctx.fill();
    ctx.save(); ctx.translate(0, -78); ctx.rotate(g.t * (0.5 + windAt(x, y, g.t).strength));
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#f6efdc'; rr(6, -11, 84, 22, 8); ctx.fill();
      ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#5a4028'; rr(-11, 12, 22, 34, 4); ctx.fill();
  } else if (l.icon === 'lighthouse') {
    for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#f2ede0' : '#c94f4f'; rr(-24 + i * 2.2, -30 - i * 34, 48 - i * 4.4, 36, 4); ctx.fill(); }
    ctx.fillStyle = '#333a44'; rr(-20, -216, 40, 24, 4); ctx.fill();
    ctx.fillStyle = '#ffe98a'; ctx.beginPath(); ctx.arc(0, -204, 11, 0, 7); ctx.fill();
    const a = g.t * 0.7;
    const grad = ctx.createLinearGradient(0, -204, Math.cos(a) * 340, -204 + Math.sin(a) * 120);
    grad.addColorStop(0, 'rgba(255,233,138,0.5)'); grad.addColorStop(1, 'rgba(255,233,138,0)');
    ctx.fillStyle = grad; ctx.beginPath(); ctx.moveTo(0, -204);
    ctx.lineTo(Math.cos(a) * 340, -204 + Math.sin(a) * 120 - 46);
    ctx.lineTo(Math.cos(a) * 340, -204 + Math.sin(a) * 120 + 46); ctx.closePath(); ctx.fill();
  } else if (l.icon === 'observatory') {
    ctx.fillStyle = '#b8c4cc'; rr(-52, -60, 104, 92, 8); ctx.fill();
    ctx.fillStyle = '#e8eef2'; ctx.beginPath(); ctx.arc(0, -60, 54, Math.PI, 0); ctx.fill();
    ctx.save(); ctx.translate(0, -84); ctx.rotate(-0.6);
    ctx.fillStyle = '#8a6a42'; rr(0, -11, 96, 22, 9); ctx.fill();
    ctx.fillStyle = '#c9a45c'; rr(84, -14, 20, 28, 6); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#ffe9a8'; rr(-13, -6, 26, 38, 5); ctx.fill();
  } else if (l.icon === 'forge') {
    house(0, 0, 1.05, '#8a6a5c', '#4a3430');
    ctx.fillStyle = '#6e5a52'; rr(38, -150, 30, 78, 5); ctx.fill();
    for (let i = 0; i < 5; i++) {
      const p = (g.t * 0.35 + i / 5) % 1;
      ctx.fillStyle = `rgba(230,225,220,${0.5 * (1 - p)})`;
      ctx.beginPath(); ctx.arc(53 + Math.sin(p * 6 + i) * 16, -156 - p * 92, 13 + p * 24, 0, 7); ctx.fill();
    }
    ctx.fillStyle = `rgba(255,${130 + Math.floor(Math.sin(g.t * 6) * 60)},40,0.95)`;
    ctx.beginPath(); ctx.arc(-52, 22, 17, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(-52, 22, 8, 0, 7); ctx.fill();
  } else if (l.icon === 'shrine') {
    ctx.fillStyle = '#d8cfb8'; rr(-64, 22, 128, 18, 5); ctx.fill(); rr(-48, 4, 96, 18, 5); ctx.fill();
    for (const px of [-44, 44]) { ctx.fillStyle = '#c9bb9c'; rr(px - 9, -76, 18, 84, 5); ctx.fill(); }
    ctx.fillStyle = '#a8542e'; ctx.beginPath(); ctx.moveTo(-72, -74); ctx.lineTo(0, -116); ctx.lineTo(72, -74); ctx.closePath(); ctx.fill();
    const bob = Math.sin(g.t * 2.4) * 7;
    ctx.fillStyle = '#ffe98a'; ctx.beginPath(); ctx.arc(0, -38 + bob, 17, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff7d8'; ctx.beginPath(); ctx.arc(0, -38 + bob, 9, 0, 7); ctx.fill();
  } else if (l.icon === 'arch' || l.icon === 'gate') {
    ctx.fillStyle = l.icon === 'gate' ? '#4a3a36' : '#9aa39c';
    rr(-78, -96, 34, 138, 10); ctx.fill(); rr(44, -96, 34, 138, 10); ctx.fill();
    rr(-86, -128, 172, 40, 14); ctx.fill();
    if (l.icon === 'gate') {
      ctx.fillStyle = `rgba(255,140,50,${0.65 + Math.sin(g.t * 3) * 0.25})`;
      ctx.beginPath(); ctx.arc(0, -108, 13, 0, 7); ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.arc(0, -60, 26 + i * 18 + Math.sin(g.t * 2 + i) * 4, 0.4, 2.4); ctx.stroke();
      }
    }
  } else if (l.icon === 'oasis') {
    ctx.fillStyle = '#5fa8c4'; ctx.beginPath(); ctx.ellipse(30, 46, 108, 40, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 4; ctx.stroke();
    for (const [px, py] of [[-70, 10], [110, -6], [-16, -28]]) {
      ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(px, py + 40); ctx.quadraticCurveTo(px + 10, py, px + 20, py - 26); ctx.stroke();
      ctx.strokeStyle = '#4c9455'; ctx.lineWidth = 6;
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(px + 20, py - 26);
        ctx.quadraticCurveTo(px + 20 + Math.cos(a) * 36, py - 38 + Math.sin(a) * 14, px + 20 + Math.cos(a) * 56, py - 10 + Math.sin(a) * 26); ctx.stroke();
      }
    }
    house(-118, 66, 0.72, '#f2e2c0', '#c98a2e');
  } else if (l.icon === 'cactus') {
    ctx.fillStyle = '#4e8a52';
    rr(-17, -158, 34, 196, 16); ctx.fill();
    rr(-72, -104, 24, 66, 12); ctx.fill(); rr(-72, -66, 58, 22, 10); ctx.fill();
    rr(48, -84, 24, 54, 12); ctx.fill(); rr(14, -52, 58, 22, 10); ctx.fill();
    ctx.fillStyle = '#e86a8a';
    for (const [px, py] of [[0, -166], [-60, -112], [60, -92]]) { ctx.beginPath(); ctx.arc(px, py, 11, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#ffe9a8'; rr(-10, -52, 20, 30, 9); ctx.fill();
  } else if (l.icon === 'jetty') {
    ctx.fillStyle = '#a87c4a';
    for (let i = 0; i < 7; i++) rr(-16, 18 + i * 26, 110, 20, 4), ctx.fill();
    for (const px of [2, 84]) { ctx.fillStyle = '#7a5c3e'; rr(px, 6, 12, 196, 5); ctx.fill(); }
    ctx.fillStyle = '#7a4a2e'; ctx.beginPath();
    ctx.moveTo(120, 150); ctx.lineTo(196, 150); ctx.lineTo(178, 178); ctx.lineTo(134, 178); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#5a4028'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(158, 150); ctx.lineTo(158, 92); ctx.stroke();
    ctx.fillStyle = '#f6efdc'; ctx.beginPath(); ctx.moveTo(161, 96); ctx.lineTo(190, 144); ctx.lineTo(161, 144); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // name plate
  ctx.font = '700 24px Georgia, serif';
  const w = ctx.measureText(l.name).width + 30;
  panel(x - w / 2, y + 58, w, 36, 'rgba(18,24,32,0.72)');
  text('◆ ' + l.name, x, y + 77, 24, '#fff2cf', 'center', 700);
}

function drawPerson(x, y, color, name, isPlayer = false, phase = 0, faceAngle = 0) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(x + 5, y + 26, 22, 8, 0, 0, 7); ctx.fill();
  const bob = Math.abs(Math.sin(phase)) * (isPlayer ? 4 : 1.5);
  const swing = Math.sin(phase) * 11;
  ctx.strokeStyle = '#3a3f4a'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y + 4); ctx.lineTo(x - 8 + swing * 0.6, y + 26); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, y + 4); ctx.lineTo(x + 8 - swing * 0.6, y + 26); ctx.stroke();
  ctx.fillStyle = color; rr(x - 15, y - 26 - bob, 30, 34, 11); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(x - 13, y - 18 - bob); ctx.lineTo(x - 21, y - 2 - bob + swing * 0.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 13, y - 18 - bob); ctx.lineTo(x + 21, y - 2 - bob - swing * 0.5); ctx.stroke();
  // head + hat/scarf
  ctx.fillStyle = '#f2c79b'; ctx.beginPath(); ctx.arc(x, y - 40 - bob, 13.5, 0, 7); ctx.fill();
  ctx.fillStyle = isPlayer ? '#e8a13a' : '#5c4a3a';
  ctx.beginPath(); ctx.ellipse(x, y - 50 - bob, 19, 7, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(x, y - 52 - bob, 11, Math.PI, 0); ctx.fill();
  if (isPlayer) { // courier scarf streaming with the wind
    const w = windAt(x, y, g.t);
    ctx.strokeStyle = '#c94f6d'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(x, y - 30 - bob);
    ctx.quadraticCurveTo(x + Math.cos(w.angle) * 30, y - 26 - bob + Math.sin(w.angle) * 18 + Math.sin(g.t * 7) * 5,
      x + Math.cos(w.angle) * 56, y - 20 - bob + Math.sin(w.angle) * 30 + Math.sin(g.t * 7 + 1) * 8);
    ctx.stroke();
    if (g.carrying) { ctx.fillStyle = '#d8b078'; rr(x + 14, y - 34 - bob, 24, 20, 4); ctx.fill();
      ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = 2; ctx.stroke();
      text('✉', x + 26, y - 23 - bob, 15, '#6b4d1c', 'center', 700); }
  }
  if (name) {
    ctx.font = '700 19px Georgia, serif';
    const w = ctx.measureText(name).width + 22;
    panel(x - w / 2, y - 104 - bob, w, 30, isPlayer ? 'rgba(120,70,10,0.85)' : 'rgba(18,24,32,0.75)');
    text(name, x, y - 88 - bob, 19, '#fff2cf', 'center', 700);
  }
}
function drawCart(x, y, angle, occupied) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(8, 30, 62, 16, 0, 0, 7); ctx.fill();
  ctx.rotate(angle);
  // hull / deck
  ctx.fillStyle = '#8a5c34'; rr(-52, -24, 104, 48, 16); ctx.fill();
  ctx.strokeStyle = '#5a3c1e'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#a87c4a'; rr(-44, -17, 88, 34, 12); ctx.fill();
  // wheels
  for (const [wx, wy] of [[-34, -28], [34, -28], [-34, 28], [34, 28]]) {
    ctx.fillStyle = '#3a3f4a'; ctx.beginPath(); ctx.arc(wx, wy, 13, 0, 7); ctx.fill();
    ctx.fillStyle = '#c9a45c'; ctx.beginPath(); ctx.arc(wx, wy, 5, 0, 7); ctx.fill();
  }
  // parcel crates
  ctx.fillStyle = '#d8b078'; rr(-46, -14, 26, 24, 4); ctx.fill(); rr(-42, 4, 20, 18, 4); ctx.fill();
  ctx.restore();
  // mast + sail drawn upright (billboard) so it reads from any heading; belly shows the wind
  const w = windAt(x, y, g.t);
  const belly = Math.cos(angle - w.angle) * 30;
  ctx.strokeStyle = '#5a4028'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 4, y - 6); ctx.lineTo(x + 4, y - 128); ctx.stroke();
  const grad = ctx.createLinearGradient(x, y - 128, x + 76, y - 14);
  grad.addColorStop(0, '#fff7e6'); grad.addColorStop(1, '#f2d8a8');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.moveTo(x + 8, y - 126);
  ctx.quadraticCurveTo(x + 72 + belly, y - 74, x + 64, y - 16);
  ctx.lineTo(x + 8, y - 16); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#c98a2e'; ctx.lineWidth = 3; ctx.stroke();
  ctx.strokeStyle = 'rgba(201,138,46,0.55)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x + 8, y - 92); ctx.quadraticCurveTo(x + 52 + belly * 0.8, y - 70, x + 62, y - 44); ctx.stroke();
  ctx.fillStyle = '#c94f6d';
  ctx.beginPath(); ctx.moveTo(x + 4, y - 128); ctx.lineTo(x + 46 + Math.sin(g.t * 9) * 6, y - 118); ctx.lineTo(x + 4, y - 108); ctx.closePath(); ctx.fill();
  text('✉', x + 34, y - 66, 27, '#b3542e', 'center', 700);
  if (!occupied) text('⚓ your sail-cart — F to board', x, y - 150, 21, '#ffffff', 'center', 700);
}
function drawActors(cam) {
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(zoom, zoom); ctx.translate(-cam.x, -cam.y);
  const vx = W / zoom / 2 + 260, vy = H / zoom / 2 + 260;
  const near = (x, y) => Math.abs(x - cam.x) < vx && Math.abs(y - cam.y) < vy;
  // sky-seeds
  seedsPos.forEach((p, i) => {
    if (g.seeds.includes(i) || !near(p.x, p.y)) return;
    const bob = Math.sin(g.t * 2.6 + i) * 6;
    ctx.fillStyle = 'rgba(255,233,138,0.35)';
    ctx.beginPath(); ctx.arc(p.x, p.y - 16 + bob, 24 + Math.sin(g.t * 3 + i) * 4, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffe98a';
    ctx.save(); ctx.translate(p.x, p.y - 16 + bob); ctx.rotate(g.t * 1.6 + i);
    ctx.beginPath();
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, rad = k % 2 ? 8 : 17; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad); }
    ctx.closePath(); ctx.fill(); ctx.restore();
  });
  // beacons
  for (const b of BEACONS) {
    if (!near(b.x, b.y)) continue;
    const lit = g.beacons.includes(b.id);
    ctx.fillStyle = '#7a7268'; rr(b.x - 13, b.y - 78, 26, 92, 7); ctx.fill();
    ctx.fillStyle = '#5c554c'; rr(b.x - 20, b.y - 92, 40, 20, 6); ctx.fill();
    if (lit) {
      const grad = ctx.createLinearGradient(b.x, b.y - 92, b.x, b.y - 420);
      grad.addColorStop(0, 'rgba(140,230,255,0.55)'); grad.addColorStop(1, 'rgba(140,230,255,0)');
      ctx.fillStyle = grad; ctx.fillRect(b.x - 11, b.y - 420, 22, 328);
      ctx.fillStyle = '#bdf0ff'; ctx.beginPath(); ctx.arc(b.x, b.y - 100, 15 + Math.sin(g.t * 4) * 3, 0, 7); ctx.fill();
    } else {
      ctx.fillStyle = '#9aa39c'; ctx.beginPath(); ctx.arc(b.x, b.y - 100, 11, 0, 7); ctx.fill();
      text('♜ beacon — E to light', b.x, b.y - 140, 20, '#e8f4ff', 'center', 700);
    }
    text(b.name, b.x, b.y + 34, 19, '#fff2cf', 'center', 600);
  }
  for (const l of LANDMARKS) if (near(l.x, l.y)) drawLandmark(l);
  // wind ribbons
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
  for (const r of ribbons) {
    if (!near(r.x, r.y)) continue;
    const w = windAt(r.x, r.y, g.t);
    const len = 34 + 60 * w.strength;
    ctx.globalAlpha = 0.25 + 0.5 * Math.min(1, w.strength);
    ctx.beginPath(); ctx.moveTo(r.x, r.y);
    ctx.quadraticCurveTo(r.x + Math.cos(w.angle) * len * .55, r.y + Math.sin(w.angle) * len * .55 + Math.sin(g.t * 5 + r.p * 20) * 6,
      r.x + Math.cos(w.angle) * len, r.y + Math.sin(w.angle) * len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const n of NPCS) {
    const p = npcPos(n);
    if (!near(p.x, p.y)) continue;
    const isTarget = objective(g) && !g.carrying && QUESTS[g.questIndex].from === n.id;
    drawPerson(p.x, p.y, n.color, (isTarget ? '✉ ' : '') + n.name, false, g.t * 1.4 + p.x);
  }
  if (!g.inCart) drawCart(g.cartX, g.cartY, cartHeading, false);
  else drawCart(g.x, g.y, cartHeading, true);
  if (g.inCart) drawPerson(g.x - 40, g.y - 14, '#2e7a8a', 'You — courier', true, walkPhase, heading);
  else drawPerson(g.x, g.y, '#2e7a8a', 'You — courier', true, walkPhase, heading);
  ctx.restore();
}
function dayTint() {
  const p = dayPhase(g.t); // 0 dawn, .25 noon, .5 dusk, .75 midnight
  const night = clamp(Math.sin((p - 0.5) * Math.PI * 2) * 0.5 + 0.5, 0, 1); // 0 day … 1 night-ish
  const dusk = Math.exp(-((p - 0.5) ** 2) / 0.004) + Math.exp(-((p - 0) ** 2) / 0.004);
  if (dusk > 0.05) { ctx.fillStyle = `rgba(255,130,60,${Math.min(0.20, dusk * 0.2)})`; ctx.fillRect(0, 0, W, H); }
  if (night > 0.55) { ctx.fillStyle = `rgba(16,24,58,${(night - 0.55) * 0.55})`; ctx.fillRect(0, 0, W, H); }
}

// ---------- HUD / minimap / map ----------
function mapRect() {
  const w = Math.min(W - 120, (H - 150) * WORLD.w / WORLD.h), h = w * WORLD.h / WORLD.w;
  return { x: (W - w) / 2, y: (H - h) / 2 + 26, w, h };
}
function drawMapInto(m, full) {
  ctx.save(); rr(m.x, m.y, m.w, m.h, 14); ctx.clip();
  ctx.fillStyle = '#87a85c'; ctx.fillRect(m.x, m.y, m.w, m.h);
  const sx = x => m.x + x / WORLD.w * m.w, sy = y => m.y + y / WORLD.h * m.h;
  for (const r of REGIONS) {
    const grad = ctx.createRadialGradient(sx(r.cx), sy(r.cy), 8, sx(r.cx), sy(r.cy), m.w * 0.42);
    grad.addColorStop(0, r.ground); grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(sx(r.cx), sy(r.cy), m.w * 0.42, 0, 7); ctx.fill();
    if (full) text(r.name.toUpperCase(), sx(r.cx), sy(r.cy) - m.h * 0.16, 17, 'rgba(30,40,26,0.75)', 'center', 700);
  }
  ctx.fillStyle = '#4d94b8';
  for (const w of WATERS) { ctx.beginPath(); ctx.ellipse(sx(w.x), sy(w.y), w.rx / WORLD.w * m.w, w.ry / WORLD.h * m.h, 0, 0, 7); ctx.fill(); }
  ctx.strokeStyle = 'rgba(226,204,160,0.95)'; ctx.lineWidth = full ? 4 : 2.5; ctx.lineCap = 'round';
  for (const [a, b] of ROADS) {
    const A = landmark(a), B = landmark(b);
    ctx.beginPath(); ctx.moveTo(sx(A.x), sy(A.y));
    ctx.quadraticCurveTo(sx((A.x + B.x) / 2), sy((A.y + B.y) / 2), sx(B.x), sy(B.y)); ctx.stroke();
  }
  // gust-lane shimmer: arrows showing the wind field
  const wind = windAt(g.x, g.y, g.t);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.5;
  for (let i = 0; i < (full ? 26 : 8); i++) {
    const px = m.x + ((i * 197 + g.t * 46) % m.w), py = m.y + ((i * 131) % m.h);
    ctx.beginPath(); ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(wind.angle) * 26, py + Math.sin(wind.angle) * 26);
    ctx.lineTo(px + Math.cos(wind.angle) * 26 - Math.cos(wind.angle - 0.5) * 9, py + Math.sin(wind.angle) * 26 - Math.sin(wind.angle - 0.5) * 9);
    ctx.stroke();
  }
  const o = objective(g);
  if (o) {
    ctx.strokeStyle = '#ffc440'; ctx.lineWidth = full ? 5 : 3.5; ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -g.t * 40;
    ctx.beginPath(); ctx.moveTo(sx(g.x), sy(g.y)); ctx.lineTo(sx(o.x), sy(o.y)); ctx.stroke(); ctx.setLineDash([]);
  }
  if (waypoint) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx(waypoint.x), sy(waypoint.y), 6, 0, 7); ctx.fill(); }
  for (const b of BEACONS) {
    ctx.fillStyle = g.beacons.includes(b.id) ? '#8ce6ff' : 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(sx(b.x), sy(b.y), full ? 6 : 4, 0, 7); ctx.fill();
  }
  for (const l of LANDMARKS) {
    const isObj = o && Math.hypot(o.x - l.x, o.y - l.y) < 160;
    ctx.fillStyle = isObj ? '#ffc440' : '#fff7e6';
    ctx.strokeStyle = 'rgba(60,40,20,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx(l.x), sy(l.y), full ? 7 : 4.5, 0, 7); ctx.fill(); ctx.stroke();
    if (full) text(l.name, sx(l.x), sy(l.y) - 17, 15.5, '#fff7e6', 'center', 700);
  }
  if (!g.inCart) text('⚓', sx(g.cartX), sy(g.cartY), full ? 22 : 15, '#fff', 'center', 700);
  // player arrow
  ctx.save(); ctx.translate(sx(g.x), sy(g.y)); ctx.rotate(heading);
  ctx.fillStyle = '#c94f6d'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-9, -8); ctx.lineTo(-5, 0); ctx.lineTo(-9, 8); ctx.closePath();
  ctx.fill(); ctx.stroke(); ctx.restore();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,235,190,0.6)'; ctx.lineWidth = 2; rr(m.x, m.y, m.w, m.h, 14); ctx.stroke();
}
function drawHUD() {
  const o = objective(g), wind = windAt(g.x, g.y, g.t);
  // quest card (top-left)
  panel(16, 14, 430, o ? 118 : 78);
  text('✉ TAILWIND COURIER', 34, 40, 21, '#ffd98a', 'left', 700);
  text(`Delivery ${Math.min(g.questIndex + 1, 12)} of 12  ·  ✓ ${g.done.length} done`, 34, 68, 16.5, '#fff7e6');
  if (o) {
    wrap((g.carrying ? 'Carrying: ' : 'Collect: ') + o.quest.parcel, 34, 92, 400, 16, '#ffe9a8');
    text(`→ ${g.carrying ? landmark(o.quest.to).name : npc(o.quest.from).name} · ${Math.round(Math.hypot(g.x - o.x, g.y - o.y))} paces ${compassTo(o.x - g.x, o.y - g.y)}`,
      34, 116, 15.5, '#bfe3ff');
  }
  // minimap (top-right)
  const mm = { x: W - 316, y: 14, w: 300, h: 225 };
  panel(mm.x - 8, mm.y - 8, mm.w + 16, mm.h + 44);
  drawMapInto(mm, false);
  text('MAP · M for full map + route', mm.x + mm.w / 2, mm.y + mm.h + 20, 14.5, '#ffd98a', 'center', 700);
  // wind compass under minimap
  const cx = W - 66, cy = 316;
  panel(W - 316, 268, 300, 96);
  ctx.save(); ctx.translate(cx - 196, cy);
  ctx.strokeStyle = 'rgba(255,235,190,0.6)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 34, 0, 7); ctx.stroke();
  text('N', 0, -25, 13, '#bfe3ff', 'center', 700);
  ctx.rotate(wind.angle);
  ctx.fillStyle = '#8ce6ff';
  ctx.beginPath(); ctx.moveTo(30, 0); ctx.lineTo(8, -9); ctx.lineTo(14, 0); ctx.lineTo(8, 9); ctx.closePath(); ctx.fill();
  ctx.restore();
  text('WIND → ' + compassTo(Math.cos(wind.angle), Math.sin(wind.angle)).toUpperCase(), W - 196, cy - 26, 15.5, '#8ce6ff', 'left', 700);
  text(g.inCart ? sailPoint(cartHeading, wind.angle) : 'on foot — F boards cart', W - 196, cy + 2, 15, '#fff7e6');
  text(wind.inLane ? '≈ gust lane! ride it' : 'wind strength ' + '▮'.repeat(Math.max(1, Math.round(wind.strength * 5))), W - 196, cy + 27, 15, '#ffd98a');
  // bottom bar
  panel(16, H - 64, 640, 50);
  text(`★ sky-seeds ${g.seeds.length}/40    ♜ beacons ${g.beacons.length}/6    ◷ ${clockLabel(g.t)}    ${regionAt(g.x, g.y).name}${inWater(g.x, g.y) ? ' · on the water' : ''}`,
    34, H - 39, 17, '#fff7e6');
  panel(W - 612, H - 64, 596, 50);
  text('WASD move · E deliver · F sail-cart · SPACE trim · M map · J journal · H help', W - 594, H - 39, 14.5, '#d8e6f2');
  if (regionBanner && performance.now() < regionBanner.until) {
    ctx.globalAlpha = clamp((regionBanner.until - performance.now()) / 700, 0, 1);
    text('— ' + regionBanner.name + ' —', W / 2, 74, 40, '#fff2cf', 'center', 700);
    ctx.globalAlpha = 1;
  }
  if (dialogue) {
    panel(W / 2 - 380, H - 196, 760, 112, 'rgba(24,20,14,0.92)');
    text(dialogue.name, W / 2 - 352, H - 168, 19, '#ffd98a', 'left', 700);
    wrap(dialogue.line, W / 2 - 352, H - 138, 700, 17.5, '#fff7e6', 24);
  }
  if (toast && performance.now() < toast.until) {
    ctx.font = '700 19px Georgia, serif';
    ctx.font = '500 15px Georgia, serif';
    const w = Math.max(ctx.measureText(toast.body).width + 56, 420);
    panel(W / 2 - w / 2, dialogue ? H - 300 : H - 168, w, 76, 'rgba(24,32,20,0.92)');
    text(toast.title, W / 2, (dialogue ? H - 300 : H - 168) + 26, 19, '#ffe98a', 'center', 700);
    text(toast.body, W / 2, (dialogue ? H - 300 : H - 168) + 54, 15, '#fff7e6', 'center', 500);
  }
}
function drawFullMap() {
  ctx.fillStyle = 'rgba(10,14,20,0.78)'; ctx.fillRect(0, 0, W, H);
  text('THE TURNING-WIND COUNTRY — click to set a waypoint · M / ESC to return', W / 2, 40, 25, '#ffd98a', 'center', 700);
  const m = mapRect(); drawMapInto(m, true);
  const o = objective(g);
  if (o) text(`Gold route: ${o.label} (${Math.round(Math.hypot(g.x - o.x, g.y - o.y))} paces) — but the wind may draw a faster road.`,
    W / 2, m.y + m.h + 34, 17, '#ffe9a8', 'center', 600);
}
function drawJournal() {
  ctx.fillStyle = 'rgba(10,14,20,0.8)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 430, 60, 860, H - 120, 'rgba(28,24,16,0.96)');
  text('✉ COURIER’S JOURNAL', W / 2, 104, 30, '#ffd98a', 'center', 700);
  let y = 152;
  QUESTS.forEach((q, i) => {
    const state = g.done.includes(i) ? '✓ delivered' : i === g.questIndex ? (g.carrying ? '● carrying' : '○ collect next') : '· waiting';
    const col = g.done.includes(i) ? '#9fd89a' : i === g.questIndex ? '#ffe98a' : '#b8b0a0';
    text(`${String(i + 1).padStart(2, '0')}. ${q.parcel} — ${npc(q.from).name.split(' ')[0]} → ${landmark(q.to).name}`,
      W / 2 - 392, y, 17.5, col);
    text(state, W / 2 + 392, y, 16, col, 'right', 700);
    y += 33;
  });
  text(`★ Sky-seeds ${g.seeds.length}/40      ♜ Wind-beacons ${g.beacons.length}/6      Score so far: ${rating(g).score}`,
    W / 2, y + 16, 18, '#bfe3ff', 'center', 700);
  text('J / ESC to close · progress saves automatically in this browser', W / 2, y + 50, 15, '#b8b0a0', 'center', 500);
}
function drawTitle() {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(14,26,44,0.25)'); grad.addColorStop(1, 'rgba(10,16,26,0.82)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  text('✉  T A I L W I N D   C O U R I E R  ⚓', W / 2, 108, 58, '#fff2cf', 'center', 700);
  text('the wind draws your road — tack, chase gust lanes, deliver twelve parcels', W / 2, 156, 23, '#ffe9a8', 'center', 600);
  panel(W / 2 - 470, 196, 940, 252, 'rgba(16,24,34,0.88)');
  const lines = [
    '6 regions · 14 named landmarks · 8 villagers · 12 deliveries · 40 sky-seeds · 6 wind-beacons',
    '',
    'On foot you are steady. In your sail-cart the turning wind decides everything:',
    'wind astern you fly, head-to-wind you crawl — so the fastest route across the',
    'open world is rarely the straight line. Read the ribbons, ride the gust lanes,',
    'skim Mirror Lake and the Brine Sea, and bring the Sunspill Post Seal home.',
    '',
    'WASD / arrows move · E talk & deliver · F board sail-cart · SPACE trim sail',
    'M full map & route (click = waypoint) · J journal · H help · mouse wheel zoom',
  ];
  lines.forEach((l, i) => text(l, W / 2, 232 + i * 26, i === 0 ? 19 : 17.5, i === 0 ? '#8ce6ff' : '#fff7e6', 'center', i === 0 ? 700 : 500));
  const pulse = 0.75 + Math.sin(performance.now() / 380) * 0.25;
  ctx.globalAlpha = pulse;
  text('▶  ENTER or CLICK — start the round      C — continue saved round', W / 2, 506, 25, '#ffe98a', 'center', 700);
  ctx.globalAlpha = 1;
  text('An original open world, crossable on foot or by sail-cart · progress auto-saves', W / 2, 548, 16, '#bfe3ff', 'center', 500);
}
function drawHelp() {
  ctx.fillStyle = 'rgba(10,14,20,0.82)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 450, 70, 900, H - 140, 'rgba(20,26,36,0.96)');
  text('HOW TO COURIER', W / 2, 122, 32, '#ffd98a', 'center', 700);
  const rows = [
    ['Goal', 'Collect each parcel from its villager (gold ✉ marker + route line), deliver it to the named landmark. Twelve deliveries complete the round.'],
    ['The wind', 'It turns clockwise all day and breathes in travelling gust lanes (white ribbons). In the sail-cart: wind astern = fastest, beam reach = fair, head-to-wind (“in irons”) = a crawl. Tack in zig-zags instead of fighting it.'],
    ['Sail-cart', 'F boards / leaves it (it waits where parked; minimap shows ⚓). Hold SPACE to trim the sail for a boost on a good point of sail. The cart skims lakes and sea; boots wade slowly.'],
    ['World', '6 regions, 14 landmarks, roads between them — but you may cross anywhere: meadow, pinewood, ash, snow, desert, coast. Snow and sand slow boots, not sails.'],
    ['Extras', 'Gather 40 sky-seeds (★) and light 6 wind-beacons (♜, press E) for score and a gust boost near lit beacons. Day turns to dusk and night as you travel.'],
    ['Keys', 'WASD/arrows move · Shift sprint · E talk/collect/deliver/light · F cart · M map (click = waypoint) · J journal · H help · N sound · wheel zoom. Click a villager to talk; click ground for a waypoint.'],
  ];
  let y = 172;
  for (const [k, v] of rows) {
    text(k, W / 2 - 408, y, 19, '#8ce6ff', 'left', 700);
    y = wrap(v, W / 2 - 268, y, 660, 16.5, '#fff7e6', 23) + 16;
  }
  text('H / ESC to return', W / 2, H - 104, 16, '#ffd98a', 'center', 700);
}
function drawWin() {
  ctx.fillStyle = 'rgba(12,20,16,0.72)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 440, 120, 880, 420, 'rgba(24,34,22,0.96)');
  text('✉ THE ROUND IS COMPLETE ⚓', W / 2, 190, 42, '#ffe98a', 'center', 700);
  text('The Sunspill Post Seal is home in Tatterkite Town, and the wind applauds.', W / 2, 238, 19, '#fff7e6', 'center', 500);
  const r = rating(g);
  const rows = [
    `Deliveries        ${g.done.length} / 12`,
    `Sky-seeds         ${g.seeds.length} / 40`,
    `Wind-beacons      ${g.beacons.length} / 6`,
    `Score             ${r.score}`,
    `Rank              ${r.grade}`,
  ];
  rows.forEach((l, i) => text(l, W / 2, 300 + i * 38, 22, i === 4 ? '#8ce6ff' : '#fff7e6', 'center', 700));
  text('ENTER — a new round (the wind turns again)', W / 2, 512, 20, '#ffd98a', 'center', 700);
}

// ---------- screenshot staging (?shot=cover|map|quest|win&seed=1) ----------
function stageShot() {
  if (!SHOT) return;
  g = newGame(SEED);
  if (SHOT === 'cover') {
    // dense mid-game: delivery 5 under way, in the cart outside Ember Forge, route + HUD + minimap
    g.questIndex = 4; g.done = [0, 1, 2, 3]; g.carrying = true;
    g.seeds = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    g.beacons = ['b-meadow', 'b-pine', 'b-ash'];
    const f = landmark('forge');
    g.x = f.x - 310; g.y = f.y + 250; g.cartX = g.x; g.cartY = g.y; g.inCart = true;
    cartHeading = Math.atan2(landmark('ashgate').y - g.y, landmark('ashgate').x - g.x);
    heading = cartHeading; g.t = 62; zoom = 0.88; mode = 'play';
    regionBanner = { name: 'Ember Ashlands', until: performance.now() + 99999 };
    showToast('Delivered! 4 of 12', 'Carrying a newly forged gate-key to The Ashen Gate.');
    toast.until = performance.now() + 99999;
  } else if (SHOT === 'map') {
    g.questIndex = 7; g.done = [0, 1, 2, 3, 4, 5, 6]; g.carrying = true;
    g.seeds = Array.from({ length: 21 }, (_, i) => i);
    g.beacons = ['b-meadow', 'b-pine', 'b-ash', 'b-snow'];
    const l = landmark('observatory'); g.x = l.x - 60; g.y = l.y + 190; g.cartX = g.x; g.cartY = g.y; g.inCart = true;
    heading = 0.5; cartHeading = 0.5; g.t = 96; mode = 'map';
    waypoint = { x: landmark('lighthouse').x, y: landmark('lighthouse').y };
  } else if (SHOT === 'quest') {
    g.questIndex = 0; g.carrying = false; g.seeds = [0, 1, 2];
    const m = npcPos(npc('mira'));
    g.x = m.x - 215; g.y = m.y + 175; g.cartX = m.x + 330; g.cartY = m.y + 215; cartHeading = 0.35; heading = -0.5; g.t = 44; zoom = 0.98; mode = 'play';
    dialogue = { name: 'Mira the Postmistress', line: '“Twelve parcels, one sail-cart, and a wind that will not sit still. Press E and off you go, courier.”' };
    showToast('Delivery 1 of 12', 'Collect a sack of kite-string from Mira the Postmistress.');
    toast.until = performance.now() + 99999;
  } else if (SHOT === 'win') {
    g.questIndex = 12; g.done = Array.from({ length: 12 }, (_, i) => i);
    g.seeds = Array.from({ length: 31 }, (_, i) => i);
    g.beacons = BEACONS.map(b => b.id); g.won = true; g.t = 128;
    const t = landmark('tatterkite');
    g.x = t.x + 60; g.y = t.y + 150; g.cartX = g.x + 190; g.cartY = g.y + 40; mode = 'win';
  } else { mode = 'title'; g.t = 52; const t = landmark('tatterkite'); g.x = t.x; g.y = t.y + 130; }
  lastRegion = regionAt(g.x, g.y).id;
}
stageShot();

// ---------- main loop ----------
function frame(ts) {
  const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
  lastTs = ts;
  if (!SHOT) update(dt);
  else { // staged scenes: gentle idle animation only, no state drift
    g.t += dt * 0.35; walkPhase += dt * 6;
    for (const r of ribbons) {
      const w = windAt(r.x, r.y, g.t);
      r.x += Math.cos(w.angle) * 120 * dt; r.y += Math.sin(w.angle) * 120 * dt;
      if (r.x < 0 || r.x > WORLD.w || r.y < 0 || r.y > WORLD.h) { r.x = clamp(g.x - 900 + (r.p * 1800), 0, WORLD.w); r.y = clamp(g.y - 600 + ((r.p * 977) % 1200), 0, WORLD.h); }
    }
  }
  const cam = camera();
  drawGround(cam); drawDecor(cam); drawActors(cam); dayTint();
  if (mode === 'play') drawHUD();
  else if (mode === 'map') { drawHUD(); drawFullMap(); }
  else if (mode === 'journal') drawJournal();
  else if (mode === 'help') drawHelp();
  else if (mode === 'title') drawTitle();
  else if (mode === 'win') { drawHUD(); drawWin(); }
  const o = objective(g);
  statusEl.textContent = mode === 'title' ? 'Tailwind Courier title screen. Press Enter to start.'
    : o ? o.label : 'Round complete.';
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
