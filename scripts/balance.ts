// Headless balance check: a simple bot plays and reports when goals are reached.
// Walking is modelled roughly: dust is vacuumed at 70% of the motor rate from the easiest dusty ground,
// and a trip home costs travel time. Region machines are placed one region at a time, easiest first.
import { GEAR, MACHINES, MODULES, TECH } from '../src/data.ts';
import * as S from '../src/sim.ts';
import { POINTS, REGIONS, REGION_POINTS } from '../src/planet.ts';

const hours = Number(process.argv[2] ?? 5);
const s = S.newState();
const marks: Record<string, number> = {};
const mark = (k: string, ok: boolean) => { if (ok && marks[k] === undefined) marks[k] = s.playTime; };
const byEase = REGIONS.map((_, r) => r).sort((a, b) => REGIONS[a].richness - REGIONS[b].richness);
let walking = 0;
let cursor = 0;
const order = POINTS.map((_, i) => i).sort((a, b) => POINTS[b][1] - POINTS[a][1]);
const near: number[] = [];
for (let t = 0; t < hours * 3600; t++) {
  if (walking > 0) walking--;
  else {
    // Vacuum the next dusty patch in easy-first order (about 8 points in reach).
    near.length = 0;
    for (let k = 0; k < order.length && near.length < 8; k++) {
      const i = order[(cursor + k) % order.length];
      if (s.dust[i] > 0) { near.push(i); if (near.length === 1) cursor = (cursor + k) % order.length; }
    }
    S.vacuumPoints(s, near, S.suckRate(s) * 0.7);
    if (s.tank >= S.tankCap(s) && !S.hasTech(s, 'courier')) {
      const d = Math.acos(Math.max(-1, Math.min(1, POINTS[near[0] ?? 0][1]))) * 42;
      walking = Math.round((2 * d) / S.gear(s, 'speed'));
      S.deposit(s);
    }
  }
  S.tick(s, 1);
  // Buy the cheapest useful thing.
  const options: [number, () => boolean][] = [];
  for (const m of MODULES) if (S.phaseUnlocked(s, m.phase) && !S.hasModule(s, m.id)) options.push([m.cost * 0.5, () => S.buyModule(s, m.id)]);
  for (const g of GEAR) if (S.phaseUnlocked(s, g.phase) && !S.gearMaxed(s, g.id) && g.id !== 'pack' && (g.id !== 'rotor' || S.hasTech(s, 'courier'))) options.push([S.gearCost(s, g.id), () => S.buyGear(s, g.id)]);
  for (const m of MACHINES) {
    if (!S.phaseUnlocked(s, m.phase)) continue;
    if (!m.limit) { options.push([S.machineCost(m, S.count(s, m.id)), () => S.buyMachine(s, m.id)]); continue; }
    const r = byEase.find((x) => S.countIn(s, m.id, x) < m.limit!);
    if (r === undefined) continue;
    const at = REGIONS[r].center;
    options.push([S.machineCost(m, S.count(s, m.id)) * 0.5, () => S.buyMachine(s, m.id, at)]);
  }
  if (S.hasModule(s, 'lab')) for (const x of TECH) if (S.phaseUnlocked(s, x.phase) && !S.hasTech(s, x.id)) options.push([x.cost * 0.7, () => S.buyTech(s, x.id)]);
  options.sort((a, b) => a[0] - b[0]);
  options[0]?.[1]();
  const st = S.stats(s);
  mark('firstHelper', S.count(s, 'crawler') > 0);
  mark('lab', S.hasModule(s, 'lab'));
  mark('plainClean', st.regions[0].clean >= st.regions[0].sections * 0.9);
  mark('phase2', !!s.flags.phase2);
  mark('courier', S.hasTech(s, 'courier'));
  mark('ground50', S.groundCleared(s) >= 0.5);
  mark('clearSky', S.atmosphere(s) >= 0.25);
  mark('hab10', S.habitability(s) >= 10);
  mark('phase3', !!s.flags.phase3);
  mark('ground90', S.groundCleared(s) >= 0.9);
  mark('hab30', S.habitability(s) >= 30);
  mark('hab35', S.habitability(s) >= 35);
  mark('hab45', S.habitability(s) >= 45);
  if (t % 1800 === 0) {
    console.log(`t=${(t / 60).toFixed(0)}m hab ${S.habitability(s).toFixed(1)} ground ${S.groundCleared(s).toFixed(2)} atmos ${S.atmosphere(s).toFixed(2)} water ${S.hydration(s).toFixed(2)} matter ${s.matter.toExponential(1)} air ${S.totalAir(s).toExponential(1)} res ${s.reservoir.toFixed(0)}`);
  }
}
for (const [k, v] of Object.entries(marks)) console.log(k.padEnd(12), (v / 60).toFixed(1), 'min');
console.log('regions clean', S.stats(s, 0).regions.map((r) => `${r.clean}/${r.sections}`).join(' '));
console.log('gear', JSON.stringify(s.gear), 'machines', JSON.stringify(s.machines), 'tech', s.tech.length);
