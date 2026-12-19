// Headless balance check: a simple bot plays and reports when goals are reached.
// It works one region at a time: vacuum from the station outward, scrub clouds once it has the scrubber
// (only when the ground is mostly clean), then till, sow and water once the region is stable.
// Walking is modelled roughly: a trip home costs travel time unless the courier drone is bought.
import { BOT_CAP, BOT_JOBS, GEAR, MODULES, TECH, BOT_UPGRADE_MAX, botCost, botJobCost, botUpgradeCost } from '../src/data.ts';
import * as S from '../src/sim.ts';
import { PADS, POINTS, REGIONS, REGION_POINTS, pointsNear, regionHome } from '../src/planet.ts';

const hours = Number(process.argv[2] ?? 4);
const s = S.newState();
const marks: Record<string, number> = {};
const mark = (k: string, ok: boolean) => { if (ok && marks[k] === undefined) marks[k] = s.playTime; };
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
let walking = 0;
let focus = 0;
const order = REGIONS.map((_, r) => [...REGION_POINTS[r]].sort((a, b) => dot(POINTS[b], regionHome(r)) - dot(POINTS[a], regionHome(r))));
const near: number[] = [];
let cursor = 0;
const depositHome = () => (S.stationBuilt(s, focus) ? regionHome(focus) : [0, 1, 0]);

function nextPatch(test: (i: number) => boolean): number[] {
  const list = order[focus];
  for (let k = 0; k < list.length; k++) {
    const i = list[(cursor + k) % list.length];
    if (test(i)) { cursor = (cursor + k) % list.length; return pointsNear(POINTS[i] as S.Vec3, S.reach(s) / 42, near).filter((j) => test(j)); }
  }
  return [];
}

for (let t = 0; t < hours * 3600; t++) {
  const st = S.regionStages(s, focus);
  if (walking > 0) walking--;
  else {
    const stable = S.regionStable(s, focus);
    let did = false;
    if (st.ground < 0.999) {
      s.tool = 'vacuum';
      const pts = nextPatch((i) => s.dust[i] > 0);
      if (pts.length) { S.vacuumPoints(s, pts, S.suckRate(s) * 0.7); did = true; }
    }
    if (!did && S.hasTool(s, 'scrubber') && !stable && S.airShare(s, focus) > 0.2) {
      s.tool = 'scrubber';
      S.scrub(s, focus, 0.7);
      did = true;
    }
    if (!did && stable && S.hasTool(s, 'tiller')) {
      // Till, then sow, then water, in passes.
      S.refill(s);
      walking += 2; // walk to the rack and back now and then
      const tillable = nextPatch((i) => s.dust[i] <= 0 && (s.soil[i] === S.SOIL.BARE || s.soil[i] === S.SOIL.SICK));
      if (tillable.length) S.tillPoints(s, tillable, 1);
      else {
        const sowable = nextPatch((i) => s.soil[i] === S.SOIL.TILLED);
        if (sowable.length) S.sowPoints(s, sowable, 1);
        else {
          const waterable = nextPatch((i) => s.soil[i] === S.SOIL.SEEDED);
          if (waterable.length) S.waterPoints(s, waterable, 1);
        }
      }
      walking = Math.max(0, walking - 2);
    }
    if (s.tank >= S.tankCap(s) * 0.999 && !S.hasModule(s, 'drone')) {
      const here = POINTS[order[focus][cursor]];
      const d = Math.acos(Math.max(-1, Math.min(1, dot(here, depositHome())))) * 42;
      walking = Math.round((2 * d) / S.gear(s, 'speed'));
      S.deposit(s);
    }
  }
  S.tick(s, 1);
  // Move on when this region is green enough (or it is automated and stable).
  if (st.grass > 0.9 && focus < REGIONS.length - 1) { focus++; cursor = 0; }
  // Buy the cheapest useful thing.
  const options: [number, () => boolean][] = [];
  for (const m of MODULES) if (!S.hasModule(s, m.id)) options.push([m.cost * 0.6, () => S.buyModule(s, m.id)]);
  for (const g of GEAR) if (S.gearShown(s, g.id) && !S.gearMaxed(s, g.id)) options.push([S.gearCost(s, g.id), () => S.buyGear(s, g.id)]);
  if (S.hasModule(s, 'lab')) for (const x of TECH) if (!S.hasTech(s, x.id) && (!x.needs || S.hasTool(s, x.needs))) options.push([x.cost * 0.7, () => S.buyTech(s, x.id)]);
  for (let r = 0; r <= focus; r++) {
    const c = s.care[r];
    if (S.canHaveBots(s, r) && c.bots < BOT_CAP) options.push([botCost(r, c.bots), () => S.buyBot(s, r)]);
    if (c.bots) {
      for (const u of ['speed', 'nozzle'] as const) if (c[u] < BOT_UPGRADE_MAX) options.push([botUpgradeCost(r, u, c[u]) * 1.3, () => S.buyBotUpgrade(s, r, u)]);
      for (const j of BOT_JOBS) if (!c.jobs.includes(j.id) && S.hasTool(s, j.needs)) options.push([botJobCost(r, j.cost) * 0.8, () => S.buyJob(s, r, j.id)]);
    }
  }
  PADS.forEach((p, k) => { if (p.region <= focus && S.padCheck(s, k) !== 'built' && S.padReady(s, k)) options.push([S.padCost(s, k) * 0.5, () => S.buildPad(s, k)]); });
  options.sort((a, b) => a[0] - b[0]);
  options[0]?.[1]();
  // Empty clogged filters near the focus region.
  for (const b of S.filtersIn(s, focus)) if (b.clog > 0.8) S.emptyFilter(s, b);
  mark('firstBot', s.care[0].bots > 0);
  mark('scrubber', S.hasTool(s, 'scrubber'));
  mark('plainClean', S.regionStages(s, 0).ground >= 0.9);
  mark('stable', S.hasTool(s, 'tiller'));
  mark('firstGrass', S.stats(s).grass > 0);
  mark('plainGreen', S.regionStages(s, 0).grass >= 0.9);
  mark('station1', S.stationBuilt(s, 1));
  mark('auto0', S.automated(s, 0));
  mark('hab10', S.habitability(s) >= 10);
  mark('hab25', S.habitability(s) >= 25);
  mark('hab50', S.habitability(s) >= 50);
  if (t % 1800 === 0) {
    const rs = REGIONS.map((_, r) => { const x = S.regionStages(s, r); return `${(x.ground * 100).toFixed(0)}/${(x.sky * 100).toFixed(0)}/${(x.grass * 100).toFixed(0)}`; }).join(' ');
    console.log(`t=${(t / 60).toFixed(0)}m hab ${S.habitability(s).toFixed(1)} focus ${focus} matter ${s.matter.toExponential(1)} regions g/sky/grass ${rs}`);
  }
}
for (const [k, v] of Object.entries(marks)) console.log(k.padEnd(12), (v / 60).toFixed(1), 'min');
console.log('gear', JSON.stringify(s.gear), 'care', JSON.stringify(s.care.map((c) => [c.bots, c.speed, c.nozzle, c.jobs.length])), 'tech', s.tech.length);
