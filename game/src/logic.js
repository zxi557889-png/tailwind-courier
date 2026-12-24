// TAILWIND COURIER — pure world/quest logic (no DOM), shared by the game and the Node logic test.
// Core mechanic: the wind draws your road. Your sail-cart is fast with the wind astern, fair on a
// beam reach, and nearly becalmed head-to-wind — so the fastest route across the open world is
// rarely the straight line; you tack, chase gust lanes, and time the turning wind.

export const WORLD = { w: 4800, h: 3600 };

export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export const REGIONS = [
  { id: 'meadow', name: 'Gale Meadow',    cx: 1200, cy: 1900, ground: '#7fae56', ground2: '#6f9c4a', ink: '#2e4a22' },
  { id: 'pine',   name: 'Pine Hollow',    cx: 1100, cy: 700,  ground: '#4e7d4a', ground2: '#426e40', ink: '#1d3620' },
  { id: 'desert', name: 'Sunspill Desert',cx: 3300, cy: 2900, ground: '#dcb96f', ground2: '#cda95c', ink: '#6b4d1c' },
  { id: 'snow',   name: 'Frostmere',      cx: 3600, cy: 650,  ground: '#e8eef2', ground2: '#d7e2ea', ink: '#33506b' },
  { id: 'coast',  name: 'Brine Coast',    cx: 4300, cy: 1900, ground: '#c9bd8a', ground2: '#b7a977', ink: '#4d4426' },
  { id: 'ash',    name: 'Ember Ashlands', cx: 2350, cy: 1150, ground: '#6e5a52', ground2: '#5f4c45', ink: '#2c1f1a' },
];

export function regionAt(x, y) {
  let best = REGIONS[0], bd = Infinity;
  for (const r of REGIONS) { const d = (x - r.cx) ** 2 + (y - r.cy) ** 2; if (d < bd) { bd = d; best = r; } }
  return best;
}

// Lake + sea: passable, but slow on foot; the sail-cart skims them happily.
export const WATERS = [
  { x: 2050, y: 2500, rx: 520, ry: 340, name: 'Mirror Lake' },
  { x: 4650, y: 1850, rx: 420, ry: 1500, name: 'The Brine Sea' },
  { x: 2900, y: 1750, rx: 300, ry: 200, name: 'Kettle Pond' },
];
export function inWater(x, y) {
  return WATERS.some(w => ((x - w.x) / w.rx) ** 2 + ((y - w.y) / w.ry) ** 2 < 1);
}

// 14 named landmarks. `icon` picks the drawn glyph; `npc` (if any) stands beside it.
export const LANDMARKS = [
  { id: 'tatterkite', name: 'Tatterkite Town',     x: 1150, y: 2050, icon: 'town',       region: 'meadow' },
  { id: 'windmill',   name: 'Windmill of First Gust', x: 620, y: 1500, icon: 'windmill', region: 'meadow' },
  { id: 'shrine',     name: 'Skyseed Shrine',      x: 1700, y: 1500, icon: 'shrine',     region: 'meadow' },
  { id: 'pinevill',   name: 'Pine Hollow Village', x: 1050, y: 720,  icon: 'village',    region: 'pine' },
  { id: 'arch',       name: 'Whispering Arch',     x: 1650, y: 480,  icon: 'arch',       region: 'pine' },
  { id: 'forge',      name: 'Ember Forge',         x: 2400, y: 1100, icon: 'forge',      region: 'ash' },
  { id: 'ashgate',    name: 'The Ashen Gate',      x: 2750, y: 700,  icon: 'gate',       region: 'ash' },
  { id: 'observatory',name: 'Snow Observatory',    x: 3550, y: 520,  icon: 'observatory',region: 'snow' },
  { id: 'lodge',      name: 'Frostmere Lodge',     x: 3950, y: 950,  icon: 'lodge',      region: 'snow' },
  { id: 'lighthouse', name: 'Old Lighthouse',      x: 4350, y: 1250, icon: 'lighthouse', region: 'coast' },
  { id: 'port',       name: 'Port Brine',          x: 4250, y: 2150, icon: 'port',       region: 'coast' },
  { id: 'oasis',      name: 'Sunspill Oasis',      x: 3200, y: 2850, icon: 'oasis',      region: 'desert' },
  { id: 'cactus',     name: 'Cactus Cathedral',    x: 3850, y: 3050, icon: 'cactus',     region: 'desert' },
  { id: 'mirror',     name: 'Mirror Lake Jetty',   x: 2050, y: 2220, icon: 'jetty',      region: 'meadow' },
];
export const landmark = id => LANDMARKS.find(l => l.id === id);

// Roads: pairs of landmark ids joined by a drawn road (the "route" network).
export const ROADS = [
  ['tatterkite','windmill'], ['tatterkite','shrine'], ['tatterkite','pinevill'],
  ['tatterkite','mirror'], ['pinevill','arch'], ['arch','ashgate'],
  ['shrine','forge'], ['forge','ashgate'], ['ashgate','observatory'],
  ['observatory','lodge'], ['lodge','lighthouse'], ['lighthouse','port'],
  ['port','cactus'], ['cactus','oasis'], ['oasis','mirror'], ['mirror','forge'],
  ['forge','lodge'], ['shrine','mirror'],
];

// 8 NPCs. Each gives / receives deliveries and has a line of dialogue.
export const NPCS = [
  { id: 'mira',  name: 'Mira the Postmistress', at: 'tatterkite', dx: 70, dy: 40, color: '#c94f6d',
    line: 'Twelve parcels, one sail-cart, and a wind that will not sit still. Off you go, courier.' },
  { id: 'bram',  name: 'Bram the Miller',       at: 'windmill',   dx: 60, dy: 50, color: '#7a5c3e',
    line: 'Feel that? First Gust always turns clockwise. Ride her shoulder, never her teeth.' },
  { id: 'sella', name: 'Sella Pinewise',        at: 'pinevill',   dx: 65, dy: 45, color: '#3e7a4e',
    line: 'The pines hum when a gust lane opens. Follow the hum, not the map, some days.' },
  { id: 'orun',  name: 'Orun Emberhand',        at: 'forge',      dx: 70, dy: 45, color: '#b3542e',
    line: 'Ash wind runs hot and fast. Mind your sail near my forge, courier.' },
  { id: 'ilsa',  name: 'Ilsa Frostmere',        at: 'lodge',      dx: 65, dy: 45, color: '#4e7fa8',
    line: 'Snow slows boots, not sails. That is the whole secret of Frostmere.' },
  { id: 'cap',   name: 'Captain Brine',         at: 'port',       dx: 70, dy: 40, color: '#2e5f7a',
    line: 'Your cart floats, did nobody tell you? The Brine is a road if you let it be.' },
  { id: 'zahra', name: 'Zahra of the Oasis',    at: 'oasis',      dx: 65, dy: 45, color: '#c98a2e',
    line: 'In the desert the wind is a river. Swim downstream, tack back upstream.' },
  { id: 'pio',   name: 'Pio the Stargazer',     at: 'observatory',dx: 65, dy: 45, color: '#5c4e8a',
    line: 'I charted the wind turning. It keeps my hours better than the stars do.' },
];
export const npc = id => NPCS.find(n => n.id === id);
export function npcPos(n) { const l = landmark(n.at); return { x: l.x + n.dx, y: l.y + n.dy }; }

// The 12-delivery chain: pick up from an NPC, carry to a landmark (or its NPC), repeat.
// Each leg crosses regions, so the wind — not the straight line — decides the route.
export const QUESTS = [
  { from: 'mira',  to: 'windmill',    parcel: 'a sack of kite-string',        note: 'Bram needs it before the mill sails tear.' },
  { from: 'bram',  to: 'pinevill',    parcel: 'a jar of first-gust flour',    note: 'Sella bakes only with wind-milled flour.' },
  { from: 'sella', to: 'arch',        parcel: 'a bundle of pine resin',       note: 'Leave it under the Whispering Arch.' },
  { from: 'sella', to: 'forge',       parcel: 'a crate of charcoal',          note: 'Orun’s forge is cooling. Hurry, but tack.' },
  { from: 'orun',  to: 'ashgate',     parcel: 'a newly forged gate-key',      note: 'The Ashen Gate has waited a hundred years.' },
  { from: 'orun',  to: 'observatory', parcel: 'a lens of ember glass',        note: 'Pio swears ember glass sees through snow.' },
  { from: 'pio',   to: 'lodge',       parcel: 'a chart of turning winds',     note: 'Ilsa pins it above the lodge hearth.' },
  { from: 'ilsa',  to: 'lighthouse',  parcel: 'a cask of lamp oil',           note: 'The Old Lighthouse must not go dark.' },
  { from: 'ilsa',  to: 'port',        parcel: 'a letter sealed in ice',       note: 'Captain Brine will know what it means.' },
  { from: 'cap',   to: 'cactus',      parcel: 'a barrel of brine pickles',    note: 'For the Cactus Cathedral’s long fast.' },
  { from: 'cap',   to: 'oasis',       parcel: 'a sail of oiled canvas',       note: 'Zahra’s shade-sail tore in the last blow.' },
  { from: 'zahra', to: 'tatterkite',  parcel: 'the Sunspill Post Seal',       note: 'Bring it home to Mira. The round is complete.' },
];

// 6 wind-beacons, one per region: light them (E) for a permanent gust-lane boost nearby + score.
export const BEACONS = [
  { id: 'b-meadow', name: 'Meadow Beacon', x: 1450, y: 2400 },
  { id: 'b-pine',   name: 'Pine Beacon',   x: 760,  y: 420 },
  { id: 'b-ash',    name: 'Ash Beacon',    x: 2150, y: 820 },
  { id: 'b-snow',   name: 'Frost Beacon',  x: 3300, y: 900 },
  { id: 'b-coast',  name: 'Brine Beacon',  x: 4050, y: 1650 },
  { id: 'b-desert', name: 'Sun Beacon',    x: 3550, y: 2600 },
];

export const SEED_COUNT = 40;
export function seedPositions(seed = 1) {
  const r = rng(seed * 7919 + 13), out = [];
  let guard = 0;
  while (out.length < SEED_COUNT && guard++ < 4000) {
    const x = 200 + r() * (WORLD.w - 400), y = 200 + r() * (WORLD.h - 400);
    if (inWater(x, y)) continue;
    if (out.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < 260 ** 2)) continue;
    out.push({ x: Math.round(x), y: Math.round(y) });
  }
  return out;
}

// --- Wind model -------------------------------------------------------------
// The wind turns clockwise through the day and breathes in gust lanes (bands across the world).
// angle: direction the wind blows TOWARD, radians. strength: 0..1.4
export function windAt(x, y, t) {
  const base = t * (Math.PI * 2 / 240) + Math.sin(x / 1500) * 0.35 + Math.cos(y / 1300) * 0.3;
  const lane = Math.sin((x * 0.6 + y) / 620 - t * 0.55);       // travelling gust lanes
  const strength = 0.55 + 0.45 * Math.max(0, lane) + 0.18 * Math.sin(t * 0.23 + x / 900);
  return { angle: base, strength: Math.max(0.15, Math.min(1.4, strength)), inLane: lane > 0.55 };
}

// Sail efficiency for a heading vs the wind: 1 astern, ~0.62 beam reach, 0.12 head-to-wind ("in irons").
export function sailEfficiency(heading, windAngle) {
  const c = Math.cos(heading - windAngle); // 1 = running with the wind, -1 = straight into it
  if (c >= 0) return 0.62 + 0.38 * c;
  return Math.max(0.12, 0.62 + 0.62 * c); // c=-1 -> 0.12 floor after clamp of 0.0
}
export function sailPoint(heading, windAngle) {
  const c = Math.cos(heading - windAngle);
  if (c > 0.7) return 'wind astern — flying!';
  if (c > 0.2) return 'broad reach';
  if (c > -0.35) return 'beam reach';
  if (c > -0.8) return 'close-hauled — tack!';
  return 'in irons — tack!';
}

export const SPEEDS = { foot: 175, footSprint: 255, cartBase: 105, cartMax: 395 };
export function cartSpeed(heading, wind, trimBoost = 1) {
  return (SPEEDS.cartBase + (SPEEDS.cartMax - SPEEDS.cartBase) * sailEfficiency(heading, wind.angle))
    * (0.55 + 0.45 * wind.strength) * trimBoost;
}
export function groundFactor(x, y, inCart) {
  const r = regionAt(x, y).id;
  if (inWater(x, y)) return inCart ? 1.05 : 0.42;          // cart skims water; boots wade
  if (r === 'snow') return inCart ? 1.0 : 0.72;
  if (r === 'desert') return inCart ? 0.94 : 0.8;
  if (r === 'ash') return 0.9;
  return 1;
}

// --- Quest state machine (pure) ---------------------------------------------
export function newGame(seed = 1) {
  return {
    seed, questIndex: 0, carrying: false, done: [], seeds: [], beacons: [],
    x: landmark('tatterkite').x + 30, y: landmark('tatterkite').y + 90,
    inCart: false, cartX: landmark('tatterkite').x + 130, cartY: landmark('tatterkite').y + 110,
    t: 30, won: false, startedAt: 0,
  };
}
export function objective(g) {
  if (g.won || g.questIndex >= QUESTS.length) return null;
  const q = QUESTS[g.questIndex];
  if (!g.carrying) { const n = npc(q.from); return { kind: 'pickup', quest: q, ...npcPos(n), label: `Collect ${q.parcel} from ${n.name}` }; }
  const l = landmark(q.to);
  return { kind: 'deliver', quest: q, x: l.x, y: l.y, label: `Deliver ${q.parcel} to ${l.name}` };
}
// Try to interact at (x,y); returns an event string or null. Mutates g.
export function interact(g, x, y, radius = 120) {
  const o = objective(g);
  if (o && Math.hypot(x - o.x, y - o.y) <= radius) {
    if (o.kind === 'pickup') { g.carrying = true; return 'pickup'; }
    g.carrying = false; g.done.push(g.questIndex); g.questIndex++;
    if (g.questIndex >= QUESTS.length) { g.won = true; return 'win'; }
    return 'deliver';
  }
  for (const b of BEACONS) {
    if (!g.beacons.includes(b.id) && Math.hypot(x - b.x, y - b.y) <= radius) { g.beacons.push(b.id); return 'beacon'; }
  }
  return null;
}
export function collectSeeds(g, x, y, positions, radius = 46) {
  let got = 0;
  positions.forEach((p, i) => {
    if (!g.seeds.includes(i) && Math.hypot(x - p.x, y - p.y) <= radius) { g.seeds.push(i); got++; }
  });
  return got;
}
export function rating(g) {
  const score = g.done.length * 100 + g.seeds.length * 15 + g.beacons.length * 60;
  const grade = score >= 1900 ? 'S — Master of the Turning Wind' : score >= 1500 ? 'A — Gale Rider'
    : score >= 1250 ? 'B — Trusty Courier' : 'C — Parcel Delivered (eventually)';
  return { score, grade };
}
export const COUNTS = {
  regions: REGIONS.length, landmarks: LANDMARKS.length, npcs: NPCS.length,
  quests: QUESTS.length, beacons: BEACONS.length, seeds: SEED_COUNT, roads: ROADS.length,
};
