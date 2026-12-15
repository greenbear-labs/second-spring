// Headless balance check: a simple bot plays the walk-around prototype and reports when goals are reached.
// Walking is modelled roughly: dust is sucked at 70% of the motor rate, and a trip home costs travel time.
import { GEAR, MACHINES, TECH } from '../src/data.ts';
import * as S from '../src/sim.ts';

const tripDistance = Number(process.argv[2] ?? 14);
const s = S.newState();
const marks: Record<string, number> = {};
const mark = (k: string, ok: boolean) => { if (ok && marks[k] === undefined) marks[k] = s.playTime; };
let walking = 0;
for (let t = 0; t < 5 * 3600; t++) {
  if (walking > 0) walking--;
  else {
    S.collect(s, S.suckRate(s) * 0.7);
    if (s.tank >= S.tankCap(s) && !S.hasTech(s, 'courier')) { walking = Math.round(2 * tripDistance / S.gear(s, 'speed')); S.deposit(s); }
  }
  S.tick(s, 1);
  // Buy the cheapest available thing.
  const options: [number, () => boolean][] = [];
  for (const g of GEAR) if (!S.gearMaxed(s, g.id)) options.push([S.gearCost(s, g.id), () => S.buyGear(s, g.id)]);
  for (const m of MACHINES) if (S.phaseUnlocked(s, m.phase)) options.push([S.machineCost(m, S.count(s, m.id)) * (m.kind !== 'helper' ? 0.5 : 1), () => S.buyMachine(s, m.id, [0, 0, 0])]);
  for (const x of TECH) if (S.phaseUnlocked(s, x.phase) && !S.hasTech(s, x.id)) options.push([x.cost * 0.7, () => S.buyTech(s, x.id)]);
  options.sort((a, b) => a[0] - b[0]);
  options[0]?.[1]();
  mark('firstHelper', S.count(s, 'crawler') > 0);
  mark('courier', S.hasTech(s, 'courier'));
  mark('phase2', !!s.flags.phase2);
  mark('clearSky', S.atmosphere(s) >= 0.25);
  mark('hab20', S.habitability(s) >= 20);
  mark('phase3', !!s.flags.phase3);
  mark('firstLake', S.waterLevel(s, 'lakes') >= 0.2);
  mark('hab30', S.habitability(s) >= 30);
  mark('hab35', S.habitability(s) >= 35);
  mark('hab40', S.habitability(s) >= 40);
}
for (const [k, v] of Object.entries(marks)) console.log(k.padEnd(12), (v / 60).toFixed(1), 'min');
console.log('final hab', S.habitability(s).toFixed(1), 'water', S.hydration(s).toFixed(2), 'matter/s', (S.helperDustRate(s) * S.refineYield(s)).toExponential(2));
console.log('gear', JSON.stringify(s.gear), 'machines', JSON.stringify(s.machines));
