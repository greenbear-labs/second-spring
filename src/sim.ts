// Pure game rules: no DOM, no 3D. Safe to run headless for balance tests.
//
// The planet is a grid of points (see planet.ts). Each point has ground dust and moisture.
// Care comes in layers: clean the dust, then keep the clean ground damp. Care fades on its own
// (air dust settles back, damp ground dries), and region machines keep it up for you.
import {
  AIR_RATIO, ATMOS_GOAL, BUILD_GROWTH, CLOUD_GOAL, COST_GROWTH, DAMP, DRY_SECONDS, DUST_UNIT, GEAR, LAKE_GOAL,
  MACHINES, MACHINE_TECH, MILESTONE_COUNTS, MODULES, PHASE_UNLOCK, RELIC_BONUS, RESERVOIR_CAP, SECTION_CLEAN,
  SETTLE_SECONDS, SETTLE_TO_GROUND, TECH, WEIGHTS, gearEffect,
} from './data.ts';
import type { GearId, MachineDef, MachineKind } from './data.ts';
import {
  POINTS, POINT_COUNT, POINT_REGION, POINT_SECTION, REGIONS, REGION_COUNT, REGION_POINTS, REGION_SECTIONS, SECTION_COUNT,
  SECTION_POINTS, pointsNear, regionAt, rng,
} from './planet.ts';
import { PLANET_RADIUS as R } from './data.ts';

export interface LogEntry { t: number; text: string }
export type Vec3 = [number, number, number];
/** A Crawler Vac out in the world: drives to dusty ground, fills up, drives home to unload. */
export interface Bot { p: Vec3; f: Vec3; target: number; /** bag fill (bulk) */ load: number; /** what the bag is worth in dust value */ value?: number; mode: 'go' | 'clean' | 'home' }
/** The courier drone: flies out to GARDENER when the tank is full, takes the dust, flies it home. */
export interface Drone { mode: 'idle' | 'out' | 'back'; p: Vec3; load: number }
export interface HistoryPoint { t: number; hab: number; ground: number; atmos: number; water: number }

export interface GameState {
  version: 3;
  planetName: string;
  matter: number;
  tank: number;
  /** Dust value in the tank. Rich regions pack more value into the same tank space. */
  tankValue: number;
  /** Water in GARDENER's pack. */
  water: number;
  totalDust: number;
  totalO2: number;
  totalMatter: number;
  /** Water stored in the Water Tower. */
  reservoir: number;
  /** Water that overflowed into the low ground. Raises the sea level. */
  lakes: number;
  clouds: number;
  gear: Record<GearId, number>;
  machines: Record<string, number>;
  /** Every region machine that was built: where, and which region it serves. */
  stations: { id: string; at: Vec3; region: number }[];
  modules: string[];
  /** Ground dust on each grid point, 0 (clean) to 1 (full carpet). */
  dust: Float32Array;
  /** Moisture on each grid point, 0 (dry) to 1 (soaked). */
  moist: Float32Array;
  /** Dust still in the air over each region. */
  air: number[];
  /** Settled dust in each region waiting to gather into a pile. */
  settled: number[];
  bots: Bot[];
  drone: Drone;
  tech: string[];
  relics: string[];
  milestones: string[];
  flags: Record<string, boolean>;
  log: LogEntry[];
  history: HistoryPoint[];
  frenzyUntil: number;
  playTime: number;
  lastSave: number;
  player: { p: Vec3; f: Vec3 };
  settings: { music: boolean; sfx: boolean };
}

/** Dust units on a full point in each region. */
export const regionCap = (r: number) => DUST_UNIT * REGIONS[r].richness;
/** How much value one unit of tank space holds in region r. Far regions hold more dust, but it is denser and
 *  richer, so a point there takes only a few times longer to vacuum than on the Landing Plain. */
export const density = (r: number) => Math.pow(REGIONS[r].richness / REGIONS[0].richness, 0.5);
const pointCap = (i: number) => regionCap(POINT_REGION[i]);
/** Matter value of one unit of tank space of carpet dust from region r. */
const VALUE_SHARE = 0.3;
export const valuePerBulk = (r: number) => Math.pow(density(r), VALUE_SHARE);
/** Bulk (tank space) a full point holds. */
const pointBulk = (i: number) => pointCap(i) / density(POINT_REGION[i]);
/** How many times thicker the carpet is in region r than on the Landing Plain (in tank space). */
export const thickness = (r: number) => regionCap(r) / density(r) / (regionCap(0) / density(0));
export const regionGroundTotal = (r: number) => REGION_POINTS[r].length * regionCap(r);
export const regionAirStart = (r: number) => regionGroundTotal(r) * AIR_RATIO;
/** New dust drifting in from space over each region, per second. Filters turn it into Matter. */
export const infall = (r: number) => 0.25 * REGIONS[r].richness;
export const CLEAN = 0.05;

export function newState(): GameState {
  const dust = new Float32Array(POINT_COUNT);
  // A thinner carpet right around the Base so the first minutes are quick.
  for (let i = 0; i < POINT_COUNT; i++) dust[i] = 0.75 + ((i * 7919) % 100) / 400;
  return {
    version: 3,
    planetName: 'Second Spring',
    matter: 0,
    tank: 0,
    tankValue: 0,
    water: 0,
    totalDust: 0,
    totalO2: 0,
    totalMatter: 0,
    reservoir: 0,
    lakes: 0,
    clouds: 0,
    gear: { suction: 0, nozzle: 0, tank: 0, speed: 0, refine: 0, pack: 0, rotor: 0 },
    machines: {},
    stations: [],
    modules: [],
    dust,
    moist: new Float32Array(POINT_COUNT),
    air: REGIONS.map((_, r) => regionAirStart(r)),
    settled: REGIONS.map((_, r) => regionCap(r) * 150),
    bots: [],
    drone: { mode: 'idle', p: [0, 1, 0], load: 0 },
    tech: [],
    relics: [],
    milestones: [],
    flags: {},
    log: [],
    history: [],
    frenzyUntil: 0,
    playTime: 0,
    lastSave: Date.now(),
    player: { p: [0, 1, 0.12], f: [0, 0, 1] },
    settings: { music: true, sfx: true },
  };
}

// ---------------------------------------------------------------- change tracking for the renderer

const dirtyFlag = new Uint8Array(POINT_COUNT);
const dirtyList: number[] = [];
export function markDirty(i: number) { if (!dirtyFlag[i]) { dirtyFlag[i] = 1; dirtyList.push(i); } }
/** Points whose dust or moisture changed since the last call. */
export function takeDirty(): number[] {
  const out = dirtyList.splice(0);
  for (const i of out) dirtyFlag[i] = 0;
  return out;
}

// ---------------------------------------------------------------- basics

export const hasTech = (s: GameState, id: string) => s.tech.includes(id);
export const hasModule = (s: GameState, id: string) => s.modules.includes(id);
export const count = (s: GameState, id: string) => s.machines[id] ?? 0;
export const machine = (id: string) => MACHINES.find((m) => m.id === id)!;
export const gear = (s: GameState, id: GearId) => gearEffect[id](s.gear[id]);
export const frenzy = (s: GameState) => (s.playTime < s.frenzyUntil ? 7 : 1);
export const relicMult = (s: GameState) => 1 + s.relics.length * RELIC_BONUS;
export const tankCap = (s: GameState) => gear(s, 'tank');
export const packCap = (s: GameState) => gear(s, 'pack');
export const suckRate = (s: GameState) => gear(s, 'suction') * frenzy(s);
export const refineYield = (s: GameState) => gear(s, 'refine');
export const reservoirCap = (s: GameState) => (hasModule(s, 'well') ? RESERVOIR_CAP * (hasTech(s, 'cistern') ? 5 : 1) : 0);
export const cloudLevel = (s: GameState) => Math.min(1, Math.sqrt(s.clouds / CLOUD_GOAL));
export const lakeLevel = (s: GameState) => Math.min(1, Math.sqrt(s.lakes / LAKE_GOAL));
export const phaseUnlocked = (s: GameState, phase: number) =>
  phase === 1 || (phase === 2 && !!s.flags.phase2) || (phase === 3 && !!s.flags.phase3);

export function gearCost(s: GameState, id: GearId): number {
  const d = GEAR.find((g) => g.id === id)!;
  return Math.round(d.baseCost * Math.pow(d.growth, s.gear[id]));
}
export const gearMaxed = (s: GameState, id: GearId) => s.gear[id] >= GEAR.find((g) => g.id === id)!.max;

export function buyGear(s: GameState, id: GearId): boolean {
  if (gearMaxed(s, id)) return false;
  const c = gearCost(s, id);
  if (c > s.matter) return false;
  s.matter -= c;
  s.gear[id]++;
  return true;
}

export function buyModule(s: GameState, id: string): boolean {
  const m = MODULES.find((x) => x.id === id);
  if (!m || hasModule(s, id) || m.cost > s.matter) return false;
  s.matter -= m.cost;
  s.modules.push(id);
  return true;
}

export function machineCost(def: MachineDef, owned: number): number {
  return Math.round(def.baseCost * Math.pow(def.limit ? BUILD_GROWTH : COST_GROWTH, owned));
}
export const countIn = (s: GameState, id: string, region: number) => s.stations.filter((x) => x.id === id && x.region === region).length;

/** Why a machine can or can't be built at a spot. */
export function buildCheck(s: GameState, id: string, at?: Vec3): 'ok' | 'limit' | 'cost' {
  const def = machine(id);
  if (def.limit && at && countIn(s, id, regionAt(at)) >= def.limit) return 'limit';
  if (machineCost(def, count(s, id)) > s.matter) return 'cost';
  return 'ok';
}

export function buyMachine(s: GameState, id: string, at?: Vec3): boolean {
  const def = machine(id);
  if (def.limit && !at) return false;
  if (buildCheck(s, id, at) !== 'ok') return false;
  s.matter -= machineCost(def, count(s, id));
  s.machines[id] = count(s, id) + 1;
  if (def.limit && at) s.stations.push({ id, at, region: regionAt(at) });
  return true;
}

export function buyTech(s: GameState, id: string): boolean {
  const t = TECH.find((x) => x.id === id);
  if (!t || hasTech(s, id) || t.cost > s.matter || !hasModule(s, 'lab')) return false;
  s.matter -= t.cost;
  s.tech.push(id);
  return true;
}

export const doublings = (n: number) => MILESTONE_COUNTS.filter((m) => n >= m).length;
export const nextDoubling = (n: number) => MILESTONE_COUNTS.find((m) => n < m);

/** Output per second of one machine type in total (frenzy excluded). Region machines don't double with count. */
export function machineRate(s: GameState, id: string): number {
  const def = machine(id);
  const n = count(s, id);
  if (!n) return 0;
  let mult = relicMult(s);
  if (!def.limit) mult *= Math.pow(2, doublings(n));
  for (const t of MACHINE_TECH[id] ?? []) if (hasTech(s, t)) mult *= 2;
  if (def.kind === 'helper' && hasTech(s, 'winds')) mult *= 1 + atmosphere(s);
  if (def.kind === 'station') mult *= 1 + cloudLevel(s);
  return def.rate * n * mult;
}

function kindRate(s: GameState, kind: MachineKind, withFrenzy: boolean) {
  let r = 0;
  for (const m of MACHINES) if (m.kind === kind) r += machineRate(s, m.id);
  return r * (withFrenzy ? frenzy(s) : 1);
}
export const helperDustRate = (s: GameState, withFrenzy = true) => kindRate(s, 'helper', withFrenzy);
export const settlerRate = (s: GameState, withFrenzy = true) => kindRate(s, 'settler', withFrenzy);
export const o2Rate = (s: GameState, withFrenzy = true) => (s.flags.phase2 ? kindRate(s, 'station', withFrenzy) : 0);
export const waterRate = (s: GameState, withFrenzy = true) => (s.flags.phase3 ? kindRate(s, 'water', withFrenzy) : 0);

/** Per-region rate of one machine (machines in that region only). */
function regionRate(s: GameState, id: string, r: number) {
  const n = count(s, id);
  return n ? (machineRate(s, id) / n) * countIn(s, id, r) : 0;
}
export const hasFilter = (s: GameState, r: number) => countIn(s, 'filter', r) > 0;

// ---------------------------------------------------------------- stats over the grid

export interface RegionStats { sections: number; clean: number; damp: number; dirty: number }
export interface Stats { cleanSections: number; dampPoints: number; regions: RegionStats[]; cleanPoints: number }

const statsCache = new WeakMap<GameState, { at: number; stats: Stats }>();

export function stats(s: GameState, maxAge = 0.5): Stats {
  const c = statsCache.get(s);
  if (c && s.playTime - c.at < maxAge && s.playTime >= c.at) return c.stats;
  const secClean = new Uint16Array(SECTION_COUNT);
  let dampPoints = 0, cleanPoints = 0;
  const rd = REGIONS.map(() => 0);
  for (let i = 0; i < POINT_COUNT; i++) {
    if (s.dust[i] < CLEAN) { secClean[POINT_SECTION[i]]++; cleanPoints++; if (s.moist[i] * 255 >= DAMP) { dampPoints++; rd[POINT_REGION[i]]++; } }
  }
  let cleanSections = 0;
  const regions: RegionStats[] = REGIONS.map((_, r) => ({ sections: REGION_SECTIONS[r].length, clean: 0, damp: rd[r] / REGION_POINTS[r].length, dirty: 0 }));
  for (let k = 0; k < SECTION_COUNT; k++) {
    const ok = secClean[k] >= SECTION_POINTS[k].length * SECTION_CLEAN;
    if (ok) { cleanSections++; regions[POINT_REGION[SECTION_POINTS[k][0]]].clean++; }
  }
  const st = { cleanSections, dampPoints, regions, cleanPoints };
  statsCache.set(s, { at: s.playTime, stats: st });
  return st;
}
export const isSectionClean = (s: GameState, k: number) => {
  let n = 0;
  for (const i of SECTION_POINTS[k]) if (s.dust[i] < CLEAN) n++;
  return n >= SECTION_POINTS[k].length * SECTION_CLEAN;
};

export const groundCleared = (s: GameState) => stats(s).cleanSections / SECTION_COUNT;
export const atmosphere = (s: GameState) => (s.flags.phase2 ? Math.min(1, Math.sqrt(s.totalO2 / ATMOS_GOAL)) : 0);
export const hydration = (s: GameState) => (s.flags.phase3 ? Math.min(1, stats(s).dampPoints / POINT_COUNT / 0.85) : 0);
export const habitability = (s: GameState) =>
  groundCleared(s) * WEIGHTS.ground + atmosphere(s) * WEIGHTS.atmos + hydration(s) * WEIGHTS.water;
export const totalAir = (s: GameState) => s.air.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- player actions

/** Sucks loose dust (a pile worth `value`, from region r) into the tank. Returns the value taken. */
export function collect(s: GameState, value: number, r = 0): number {
  const dens = density(r);
  const take = Math.max(0, Math.min(value / dens, tankCap(s) - s.tank));
  s.tank += take;
  s.tankValue += take * dens;
  s.totalDust += take * dens;
  return take * dens;
}

/** Vacuums the dust carpet on grid points, sharing `budget` dust units between them. Returns dust taken. */
export function vacuumPoints(s: GameState, pts: number[], budget: number): number {
  let room = Math.min(budget, tankCap(s) - s.tank);
  let taken = 0;
  let value = 0;
  for (let pass = 0; pass < 2 && room > 1e-6; pass++) {
    const dusty = pts.filter((i) => s.dust[i] > 0);
    if (!dusty.length) break;
    const share = room / dusty.length;
    for (const i of dusty) {
      const cap = pointBulk(i);
      const t = Math.min(share, s.dust[i] * cap);
      s.dust[i] = Math.max(0, s.dust[i] - t / cap);
      if (s.dust[i] < 0.002) s.dust[i] = 0;
      taken += t;
      value += t * valuePerBulk(POINT_REGION[i]);
      room -= t;
      markDirty(i);
    }
  }
  s.tank += taken;
  s.tankValue += value;
  s.totalDust += value;
  return taken;
}

/** Sprays water from the pack onto clean ground. Dusty ground can't hold it yet. Returns points soaked. */
export function sprayPoints(s: GameState, pts: number[], dt: number): number {
  let n = 0;
  const rate = Math.max(6, packCap(s) / 3) * dt; // water units per frame
  let budget = Math.min(rate, s.water);
  for (const i of pts) {
    if (budget <= 0) break;
    if (s.dust[i] >= CLEAN || s.moist[i] >= 0.98) continue;
    const need = 1 - s.moist[i];
    const use = Math.min(need, budget, 6 * dt * 4);
    s.moist[i] += use;
    budget -= use;
    s.water -= use;
    markDirty(i);
    n++;
  }
  return n;
}

/** Refills the Water Pack from the Water Tower. */
export function refill(s: GameState): number {
  const take = Math.max(0, Math.min(packCap(s) - s.water, s.reservoir));
  s.water += take;
  s.reservoir -= take;
  return take;
}

/** Empties the tank at the Base. Returns the Matter made. */
export function deposit(s: GameState): number {
  const m = s.tankValue * refineYield(s) * relicMult(s);
  s.matter += m;
  s.totalMatter += m;
  s.tank = 0;
  s.tankValue = 0;
  return m;
}

function earn(s: GameState, dust: number) {
  const m = dust * refineYield(s);
  s.matter += m;
  s.totalMatter += m;
}

// ---------------------------------------------------------------- machines and the passing of time

const run = { frontier: 0, frontierReset: 0, sprinkAt: REGIONS.map(() => 0), slowAcc: 0, histAcc: 0 };
let fallRand = rng(17);

// ---- Crawler Vacs as real little robots

const BASE: Vec3 = [0, 1, 0];
const vdot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vnorm = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
/** Moves direction `p` toward `t` along the surface by `metres`. Returns true on arrival. */
export function moveToward(p: Vec3, t: Vec3, metres: number, f?: Vec3): boolean {
  const ang = Math.acos(Math.max(-1, Math.min(1, vdot(p, t))));
  const step = metres / R;
  if (ang <= step || ang < 1e-6) { p[0] = t[0]; p[1] = t[1]; p[2] = t[2]; return true; }
  const k = step / ang;
  const n = vnorm([p[0] + (t[0] - p[0]) * k, p[1] + (t[1] - p[1]) * k, p[2] + (t[2] - p[2]) * k]);
  if (f) { const d = vnorm([n[0] - p[0], n[1] - p[1], n[2] - p[2]]); f[0] = d[0]; f[1] = d[1]; f[2] = d[2]; }
  p[0] = n[0]; p[1] = n[1]; p[2] = n[2];
  return false;
}
export const BOT_SPEED = 4; // metres per second
/** Points sorted by distance from the Base: bots work outward from home. */
const BY_DISTANCE: number[] = POINTS.map((_, i) => i).sort((a, b) => POINTS[b][1] - POINTS[a][1]);
const botRand = rng(23);
const near: number[] = [];

function pickTarget(s: GameState, from?: Vec3): number {
  if (from) {
    // Keep working the patch you're on if there's dust nearby.
    const pts = pointsNear(from, 8 / R, near);
    let best = -1, bd = -2;
    for (const i of pts) if (s.dust[i] > 0) { const d = vdot(POINTS[i], from); if (d > bd) { bd = d; best = i; } }
    if (best >= 0) return best;
  }
  while (run.frontier < BY_DISTANCE.length && s.dust[BY_DISTANCE[run.frontier]] <= 0) run.frontier++;
  for (let k = 0; k < 12; k++) {
    const i = BY_DISTANCE[run.frontier + Math.floor(botRand() * 260)];
    if (i !== undefined && s.dust[i] > 0) return i;
  }
  return BY_DISTANCE[run.frontier] ?? -1;
}

/** Each bot's cleaning speed (dust/s) and how much it can carry. */
export const botRate = (s: GameState) => (count(s, 'crawler') ? machineRate(s, 'crawler') / count(s, 'crawler') : 0);
export const botCap = (s: GameState) => botRate(s) * 25;

function syncBots(s: GameState) {
  const want = count(s, 'crawler');
  while (s.bots.length < want) s.bots.push({ p: [...BASE] as Vec3, f: [0, 0, 1], target: -1, load: 0, mode: 'go' });
}

function botsWork(s: GameState, dt: number) {
  syncBots(s);
  run.frontierReset += dt;
  if (run.frontierReset > 10) { run.frontierReset = 0; run.frontier = 0; }
  const rate = botRate(s) * frenzy(s);
  const cap = botCap(s);
  const speed = BOT_SPEED * (hasTech(s, 'filters') ? 1.5 : 1);
  for (const b of s.bots) {
    let time = dt;
    for (let guard = 0; guard < 4 && time > 1e-4; guard++) {
      if (b.mode === 'home') {
        const dist = Math.acos(Math.max(-1, Math.min(1, b.p[1]))) * R;
        const t = Math.min(time, dist / speed);
        if (moveToward(b.p, BASE, speed * t, b.f)) {
          const v = b.value ?? b.load;
          s.totalDust += v;
          earn(s, v * relicMult(s));
          b.load = 0;
          b.value = 0;
          b.mode = 'go';
          b.target = -1;
        }
        time -= t;
      } else if (b.mode === 'go') {
        if (b.target < 0 || s.dust[b.target] <= 0) b.target = pickTarget(s);
        if (b.target < 0) { time = 0; break; }
        const tp = POINTS[b.target];
        const dist = Math.acos(Math.max(-1, Math.min(1, vdot(b.p, tp)))) * R;
        const t = Math.min(time, dist / speed);
        if (moveToward(b.p, tp, speed * t, b.f)) b.mode = 'clean';
        time -= t;
      } else {
        const pts = pointsNear(b.p, 1.6 / R, near);
        const room = cap - b.load;
        const budget = Math.min(room, rate * time);
        let got = 0;
        if (budget > 0) {
          const dusty = pts.filter((i) => s.dust[i] > 0);
          for (const i of dusty) {
            // Crawlers are small: they get only part of the dense-dust advantage the player's vacuum has.
            const c = pointCap(i);
            const t2 = Math.min(budget / dusty.length, s.dust[i] * c);
            s.dust[i] = Math.max(0, s.dust[i] - t2 / c);
            if (s.dust[i] < 0.002) s.dust[i] = 0;
            got += t2;
            b.value = (b.value ?? 0) + t2;
            markDirty(i);
          }
        }
        b.load += got;
        if (b.load >= cap * 0.999) { b.mode = 'home'; continue; }
        if (got < budget * 0.5 || !budget) {
          b.target = pickTarget(s, b.p);
          b.mode = b.target >= 0 ? 'go' : 'home';
          if (got > 0) time = 0;
          continue;
        }
        time = 0;
      }
    }
  }
}

// ---- Courier drone

export const droneSpeed = (s: GameState) => gearEffect.rotor(s.gear.rotor);

function droneWork(s: GameState, dt: number, events: string[]) {
  const d = s.drone;
  const sp = droneSpeed(s);
  if (d.mode === 'idle') {
    if (hasTech(s, 'courier') && s.tank >= tankCap(s)) { d.mode = 'out'; d.p = [...BASE] as Vec3; events.push('droneOut'); }
    return;
  }
  if (d.mode === 'out') {
    if (moveToward(d.p, vnorm(s.player.p), sp * dt)) {
      d.load = s.tankValue;
      s.tank = 0;
      s.tankValue = 0;
      d.mode = 'back';
      events.push('dronePick');
    }
    return;
  }
  if (moveToward(d.p, BASE, sp * dt)) {
    const m = d.load * refineYield(s) * relicMult(s);
    s.matter += m;
    s.totalMatter += m;
    d.load = 0;
    d.mode = 'idle';
    events.push('courier');
  }
}

function settlersPull(s: GameState, amount: number) {
  let left = amount;
  for (let guard = 0; guard < REGION_COUNT && left > 0; guard++) {
    let r = 0;
    for (let k = 1; k < REGION_COUNT; k++) if (s.air[k] > s.air[r]) r = k;
    const t = Math.min(left, s.air[r]);
    if (t <= 0) break;
    s.air[r] -= t;
    left -= t;
  }
  earn(s, amount - left);
}

/** Air dust drifts down. Without a filter it lands as piles and as a thin layer on clean ground. */
function weather(s: GameState, dt: number, events: string[]) {
  for (let r = 0; r < REGION_COUNT; r++) {
    s.air[r] += infall(r) * dt;
    if (hasFilter(s, r)) {
      const caught = s.air[r] * Math.min(1, dt / 240);
      s.air[r] -= caught;
      earn(s, caught * relicMult(s));
      continue;
    }
    const fall = s.air[r] * Math.min(1, dt / SETTLE_SECONDS);
    s.air[r] -= fall;
    let toGround = fall * SETTLE_TO_GROUND;
    s.settled[r] += fall - toGround;
    const pileMax = regionCap(r) * 400;
    if (s.settled[r] > pileMax) { toGround += s.settled[r] - pileMax; s.settled[r] = pileMax; }
    // Spread the ground share over a few random points, preferring clean ones (that's what regression looks like).
    const pts = REGION_POINTS[r];
    const cap = regionCap(r);
    const n = Math.max(1, Math.min(60, Math.ceil(toGround / (cap * 0.08))));
    let regressed = false;
    for (let k = 0; k < n; k++) {
      const i = pts[Math.floor(fallRand() * pts.length)];
      const wasClean = s.dust[i] < CLEAN;
      s.dust[i] = Math.min(1, s.dust[i] + toGround / n / cap);
      if (wasClean && s.dust[i] >= CLEAN) { regressed = true; s.moist[i] = 0; }
      markDirty(i);
    }
    if (regressed && r === 0) events.push('regress');
  }
}

function sprinklers(s: GameState, dt: number) {
  for (let r = 0; r < REGION_COUNT; r++) {
    const rate = regionRate(s, 'sprinkler', r);
    if (!rate) continue;
    let budget = rate * dt * 40; // points looked at
    let soak = rate * dt; // points soaked (each costs one water unit)
    const pts = REGION_POINTS[r];
    while (budget > 0 && soak > 0 && s.reservoir >= 1) {
      const i = pts[run.sprinkAt[r]];
      run.sprinkAt[r] = (run.sprinkAt[r] + 1) % pts.length;
      budget--;
      if (s.dust[i] >= CLEAN || s.moist[i] > 0.6) continue;
      s.reservoir -= 1 - s.moist[i];
      s.moist[i] = 1;
      soak--;
      markDirty(i);
    }
  }
}

function dry(s: GameState, dt: number) {
  const k = dt / (DRY_SECONDS * (1 + 2 * cloudLevel(s)));
  // A region with a Sprinkler is cared for: its ground never dries out.
  const cared = REGIONS.map((_, r) => countIn(s, 'sprinkler', r) > 0);
  for (let i = 0; i < POINT_COUNT; i++) {
    if (s.moist[i] <= 0 || cared[POINT_REGION[i]]) continue;
    const before = s.moist[i] * 255 >= DAMP;
    s.moist[i] = Math.max(0, s.moist[i] - k);
    if (before !== s.moist[i] * 255 >= DAMP || s.moist[i] === 0) markDirty(i);
  }
}

function checkUnlocks(s: GameState, events: string[]) {
  if (!s.flags.phase2 && habitability(s) >= PHASE_UNLOCK[2]) {
    s.flags.phase2 = true;
    events.push('phase2');
  }
  if (s.flags.phase2 && !s.flags.phase3 && habitability(s) >= PHASE_UNLOCK[3]) {
    s.flags.phase3 = true;
    events.push('phase3');
  }
}

/** Advances the world. `events` collects names of things that happened, for UI and sound. */
export function tick(s: GameState, dt: number, events: string[] = []): void {
  s.playTime += dt;
  botsWork(s, dt);
  settlersPull(s, settlerRate(s) * dt);
  weather(s, dt, events);
  s.totalO2 += o2Rate(s) * dt;
  if (s.flags.phase3) {
    s.reservoir += waterRate(s) * dt;
    const cap = reservoirCap(s);
    if (s.reservoir > cap) { s.lakes += s.reservoir - cap; s.reservoir = cap; }
    s.clouds += kindRate(s, 'seeder', true) * dt;
    sprinklers(s, dt);
  }
  run.slowAcc += dt;
  if (run.slowAcc >= 0.5) { dry(s, run.slowAcc); run.slowAcc = 0; }
  droneWork(s, dt, events);
  run.histAcc += dt;
  if (run.histAcc >= 30 || !s.history.length) {
    run.histAcc = 0;
    s.history.push({ t: s.playTime, hab: habitability(s), ground: groundCleared(s), atmos: atmosphere(s), water: hydration(s) });
    if (s.history.length > 400) s.history.splice(0, s.history.length - 400);
  }
  checkUnlocks(s, events);
}

/** Offline: machines and weather only. 100% for 2 hours, then 50%, capped at 12 hours. */
export function offlineSeconds(away: number): number {
  const capped = Math.min(away, 12 * 3600);
  const full = Math.min(capped, 2 * 3600);
  return full + (capped - full) * 0.5;
}

export function applyOffline(s: GameState, away: number) {
  const eff = offlineSeconds(away);
  const before = { matter: s.matter, o2: s.totalO2, dust: s.totalDust, water: s.reservoir + s.lakes, hab: habitability(s), clean: stats(s, 0).cleanSections };
  s.frenzyUntil = Math.min(s.frenzyUntil, s.playTime);
  const steps = Math.min(240, Math.max(10, Math.ceil(eff / 30)));
  for (let i = 0; i < steps; i++) tick(s, eff / steps, []);
  const after = stats(s, 0);
  return {
    seconds: away,
    matter: s.matter - before.matter,
    o2: s.totalO2 - before.o2,
    dust: s.totalDust - before.dust,
    water: s.reservoir + s.lakes - before.water,
    sections: after.cleanSections - before.clean,
    habBefore: before.hab,
    habAfter: habitability(s),
  };
}

/** Starts a fresh random sequence for weather; used by tests. */
export function reseed(seed: number) { fallRand = rng(seed); }
