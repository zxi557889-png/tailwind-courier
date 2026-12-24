// Logic test: simulate a courier completing the whole game with the real wind/speed model.
// Run: node logic-test.mjs   (not part of game/ — a build-time proof only)
import {
  WORLD, REGIONS, LANDMARKS, NPCS, QUESTS, BEACONS, COUNTS, seedPositions, windAt,
  sailEfficiency, cartSpeed, groundFactor, newGame, objective, interact, collectSeeds, rating,
} from './game/src/logic.js';

let fails = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
  if (!cond) fails++;
};

check('content counts', COUNTS.regions === 6 && COUNTS.landmarks === 14 && COUNTS.npcs === 8
  && COUNTS.quests === 12 && COUNTS.beacons === 6 && COUNTS.seeds === 40, JSON.stringify(COUNTS));
check('all quest NPCs/landmarks exist', QUESTS.every(q =>
  NPCS.some(n => n.id === q.from) && LANDMARKS.some(l => l.id === q.to)));
check('40 seeds placed, deterministic', seedPositions(1).length === 40
  && JSON.stringify(seedPositions(1)) === JSON.stringify(seedPositions(1)));
check('sail model: astern > beam > in-irons',
  sailEfficiency(0, 0) > sailEfficiency(Math.PI / 2, 0)
  && sailEfficiency(Math.PI / 2, 0) > sailEfficiency(Math.PI, 0),
  [0, Math.PI / 2, Math.PI].map(a => sailEfficiency(a, 0).toFixed(2)).join(' > '));

// Simulate the full 12-delivery round in the sail-cart, tacking when head-to-wind.
function sailTo(g, tx, ty, maxSeconds = 900) {
  let tackSide = 1, tackTimer = 0;
  for (let t = 0; t < maxSeconds; t += 0.1) {
    const dx = tx - g.x, dy = ty - g.y, dist = Math.hypot(dx, dy);
    if (dist < 90) return t;
    const direct = Math.atan2(dy, dx), wind = windAt(g.x, g.y, g.t);
    let heading = direct;
    if (sailEfficiency(direct, wind.angle) < 0.34 && dist > 420) {
      // in irons: tack at ±55° to the wind, flipping side every 14 s
      tackTimer += 0.1;
      if (tackTimer > 14) { tackSide *= -1; tackTimer = 0; }
      heading = wind.angle + Math.PI + tackSide * 0.96;
      // pick the tack that still makes progress toward the target
      const alt = wind.angle + Math.PI - tackSide * 0.96;
      const prog = h => Math.cos(h) * dx + Math.sin(h) * dy;
      if (prog(alt) > prog(heading) + dist * 0.25) heading = alt;
    }
    const speed = cartSpeed(heading, wind) * groundFactor(g.x, g.y, true);
    g.x = Math.max(40, Math.min(WORLD.w - 40, g.x + Math.cos(heading) * speed * 0.1));
    g.y = Math.max(40, Math.min(WORLD.h - 40, g.y + Math.sin(heading) * speed * 0.1));
    g.t += 0.1;
  }
  return -1;
}

const g = newGame(1); g.inCart = true; g.x = g.cartX; g.y = g.cartY;
let totalTime = 0, legsOk = true;
while (!g.won) {
  const o = objective(g);
  if (!o) break;
  const t = sailTo(g, o.x, o.y);
  if (t < 0) { legsOk = false; console.log('  stuck on', o.label); break; }
  totalTime += t;
  const ev = interact(g, g.x, g.y, 140);
  if (!ev) { legsOk = false; console.log('  interact failed at', o.label); break; }
  console.log(`  ${ev.padEnd(7)} ${o.label}  (${t.toFixed(0)}s sailing, wind ${windAt(g.x, g.y, g.t).strength.toFixed(2)})`);
}
check('full 12-delivery round completable by sail-cart (with tacking)', legsOk && g.won && g.done.length === 12,
  `${totalTime.toFixed(0)}s of sailing, final t=${g.t.toFixed(0)}`);

// On foot: every landmark reachable (terrain only slows, never blocks) — walk the longest leg.
{
  const g2 = newGame(1);
  const target = LANDMARKS.find(l => l.id === 'cactus');
  let t = 0;
  while (Math.hypot(g2.x - target.x, g2.y - target.y) > 60 && t < 300) {
    const a = Math.atan2(target.y - g2.y, target.x - g2.x);
    const sp = 175 * groundFactor(g2.x, g2.y, false);
    g2.x += Math.cos(a) * sp * 0.1; g2.y += Math.sin(a) * sp * 0.1; t += 0.1; g2.t += 0.1;
  }
  check('world crossable on foot (Tatterkite → Cactus Cathedral)', t < 300, `${t.toFixed(0)}s walking`);
}
// Beacons + seeds collectable.
{
  const g3 = newGame(1); const pos = seedPositions(1);
  for (const b of BEACONS) { g3.x = b.x; g3.y = b.y; interact(g3, b.x, b.y, 140); }
  pos.forEach(p => collectSeeds(g3, p.x, p.y, pos));
  check('all 6 beacons lightable, all 40 seeds collectable',
    g3.beacons.length === 6 && g3.seeds.length === 40);
  g3.done = Array.from({ length: 12 }, (_, i) => i);
  check('max rating reachable', rating(g3).score === 12 * 100 + 40 * 15 + 6 * 60, rating(g3).grade);
}
// Regions all present in-world.
check('6 regions named', REGIONS.length === 6 && REGIONS.every(r => r.name && r.cx > 0 && r.cx < WORLD.w));

console.log(fails ? `\n${fails} FAILURE(S)` : '\nALL LOGIC TESTS PASSED');
process.exit(fails ? 1 : 0);
