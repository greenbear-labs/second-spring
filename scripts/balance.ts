// Headless balance check: a simple greedy bot plays the prototype and reports when goals are reached.
import { GENERATORS, UPGRADES } from '../src/data.ts';
import * as S from '../src/sim.ts';

const tapsPerSecond = Number(process.argv[2] ?? 3);
const s = S.newState();
const marks: Record<string, number> = {};
const mark = (k: string, ok: boolean) => { if (ok && marks[k] === undefined) marks[k] = s.playTime; };
let seed = 1; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let t = 0; t < 4 * 3600; t++) {
  for (let i = 0; i < tapsPerSecond; i++) S.tap(s);
  if (s.hopper >= S.hopperCap(s) * 0.9) S.refine(s);
  S.tick(s, 1, [], rand);
  for (const u of UPGRADES) if (S.phaseUnlocked(s, u.phase) && (!u.reveal || S.owned(s, u.reveal.gen) >= u.reveal.count)) S.buyUpgrade(s, u.id);
  let best: string | undefined, bestV = 0;
  for (const g of GENERATORS) {
    if (!S.phaseUnlocked(s, g.phase)) continue;
    const before = S.genRate(s, g.id) || 0;
    s.gens[g.id] = S.owned(s, g.id) + 1; const after = S.genRate(s, g.id); s.gens[g.id]--;
    const weight = g.makes === 'o2' ? 40 : 1;
    const v = (after - before) * weight / S.genCost(g, S.owned(s, g.id));
    if (v > bestV) { bestV = v; best = g.id; }
  }
  if (best) S.buyGen(s, best, 1);
  mark('firstGen', S.owned(s, 'hand') > 0);
  mark('autorefine', S.has(s, 'autorefine'));
  mark('phase2', !!s.flags.phase2);
  mark('clearSky', S.atmosphere(s) >= 0.25);
  mark('hab20', S.habitability(s) >= 20);
  mark('hab30', S.habitability(s) >= 29.99);
}
for (const [k, v] of Object.entries(marks)) console.log(k.padEnd(12), (v / 60).toFixed(1), 'min');
console.log('gens', JSON.stringify(s.gens));
