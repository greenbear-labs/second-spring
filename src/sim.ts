// Pure game rules: no DOM, no 3D. Safe to run headless for balance tests.
//
// The planet is a grid of points (see planet.ts). Each point goes through five stages, one tool each:
//   dust (vacuum, 1 to 7 layers) → bare → tilled → seeded → growing (watered) → grass.
// Over every region hang dust clouds. Dust settles out of them as piles. The Air Scrubber pulls clouds down
// by hand; Air Filters on fixed pads pull them down slowly and clog. A region is "stable" when its ground is
// clean and its sky mostly clear; seed sown before that comes up sick.
import {
  AIR_BULK, BASE_RADIUS, AIR_RATIO, BOT_CAP, BOT_JOBS, BOT_RATE, BOT_REACH, BOT_SPEED, BOT_UPGRADE_MAX, DUST_UNIT, FILTER_COST, FILTER_HOLD,
  FILTER_SECONDS, GEAR, GROW_SECONDS, INFALL, MODULES, REGION_VALUE, RELIC_BONUS, SCRUBBER_UNLOCK, SECTION_CLEAN, SETTLE_SECONDS,
  STABLE_AIR, STABLE_GROUND, STATION_COST, TECH, WEIGHTS, botCost, botJobCost, botUpgradeCost, gearEffect,
} from './data.ts';
import type { BotJob, BotUpgrade, GearId, ToolId } from './data.ts';
import {
  LAYERS, PADS, PAD_POINTS, POINTS, POINT_COUNT, POINT_REGION, POINT_SECTION, REGIONS, REGION_COUNT, REGION_POINTS,
  REGION_SECTIONS, SECTION_COUNT, SECTION_POINTS, pointsNear, regionHome, rng,
} from './planet.ts';
import { PLANET_RADIUS as R } from './data.ts';

export interface LogEntry { t: number; text: string }
export type Vec3 = [number, number, number];

/** Ground stages after the dust is gone. */
export const SOIL = { BARE: 0, TILLED: 1, SEEDED: 2, GROWING: 3, GRASS: 4, SICK: 5 } as const;

/** A rolling bot out in its region: drives to work, does its job, drives home to unload dust. */
export interface Bot {
  region: number; p: Vec3; f: Vec3; target: number;
  /** bag fill (tank space) and what it is worth in Matter-before-refining */
  load: number; value: number;
  mode: 'go' | 'work' | 'home';
  job: 'vac' | BotJob | null;
  acc: number;
}
/** The courier drone: flies out to GARDENER when the tank is full, takes the dust, flies it home. */
export interface Drone { mode: 'idle' | 'out' | 'back'; p: Vec3; load: number }
export interface HistoryPoint { t: number; hab: number; ground: number; sky: number; grass: number }
/** Something built on a pad. Filters slowly clog with the dust they catch. */
export interface Building { kind: 'station' | 'filter'; pad: number; region: number; clog: number; held: number }
/** A region's bots and what they have learned. */
export interface RegionCare { bots: number; speed: number; nozzle: number; jobs: BotJob[] }

export interface GameState {
  version: 4;
  planetName: string;
  matter: number;
  tank: number;
  /** Matter-before-refining in the tank. Far regions pack more value into the same tank space. */
  tankValue: number;
  totalDust: number;
  totalMatter: number;
  /** The tool in GARDENER's hands, and every tool on the racks. */
  tool: ToolId | null;
  tools: ToolId[];
  seeds: number;
  water: number;
  gear: Record<GearId, number>;
  modules: string[];
  tech: string[];
  /** Dust left on each grid point, as a share of what it started with (1 = untouched, 0 = clean). */
  dust: Float32Array;
  /** Ground stage of each grid point (see SOIL). */
  soil: Uint8Array;
  /** Growth of watered seed on each grid point, 0 to 1. */
  grow: Float32Array;
  /** Dust in the clouds over each region. */
  air: number[];
  /** Dust that settled out of the clouds in each region, waiting to land as a pile. */
  settled: number[];
  buildings: Building[];
  care: RegionCare[];
  bots: Bot[];
  drone: Drone;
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

/** Tank space of one layer of dust on a point. */
const pointBulk = (i: number) => DUST_UNIT * LAYERS[i];
export const regionPoints = (r: number) => REGION_POINTS[r].length;
export const regionAirStart = (r: number) => REGION_POINTS[r].reduce((a, i) => a + LAYERS[i], 0) * DUST_UNIT * AIR_RATIO;
const AIR_START = REGIONS.map((_, r) => regionAirStart(r));
export const airStart = (r: number) => AIR_START[r];
/** How thick the dust in a region is on average, compared to a single layer. */
export const thickness = (r: number) => REGION_POINTS[r].reduce((a, i) => a + LAYERS[i], 0) / REGION_POINTS[r].length;
/** Dust layers still on a point. */
export const layersLeft = (s: GameState, i: number) => Math.ceil(s.dust[i] * LAYERS[i] - 1e-6);

/** The Base floor covers the ground around the pole: no dust under it. */
const UNDER_BASE = POINTS.map((p) => p[1] > Math.cos((BASE_RADIUS + 0.3) / R));

export function newState(): GameState {
  const dust = new Float32Array(POINT_COUNT).fill(1);
  UNDER_BASE.forEach((u, i) => { if (u) dust[i] = 0; });
  return {
    version: 4,
    planetName: 'Second Spring',
    matter: 0,
    tank: 0,
    tankValue: 0,
    totalDust: 0,
    totalMatter: 0,
    tool: null,
    tools: ['vacuum'],
    seeds: 0,
    water: 0,
    gear: { suction: 0, nozzle: 0, tank: 0, speed: 0, refine: 0, rotor: 0, scrub: 0, tiller: 0, bag: 0 },
    modules: [],
    tech: [],
    dust,
    soil: new Uint8Array(POINT_COUNT),
    grow: new Float32Array(POINT_COUNT),
    air: [...AIR_START],
    settled: REGIONS.map((_, r) => AIR_START[r] * 0.04),
    buildings: [],
    care: REGIONS.map(() => ({ bots: 0, speed: 0, nozzle: 0, jobs: [] })),
    bots: [],
    drone: { mode: 'idle', p: [0, 1, 0], load: 0 },
    relics: [],
    milestones: [],
    flags: {},
    log: [],
    history: [],
    frenzyUntil: 0,
    playTime: 0,
    lastSave: Date.now(),
    player: { p: [0, 0.998, 0.06], f: [0, 0, 1] },
    settings: { music: true, sfx: true },
  };
}

// ---------------------------------------------------------------- change tracking for the renderer

const dirtyFlag = new Uint8Array(POINT_COUNT);
const dirtyList: number[] = [];
export function markDirty(i: number) { if (!dirtyFlag[i]) { dirtyFlag[i] = 1; dirtyList.push(i); } }
/** Points whose dust or soil changed since the last call. */
export function takeDirty(): number[] {
  const out = dirtyList.splice(0);
  for (const i of out) dirtyFlag[i] = 0;
  return out;
}
/** Points where a thick layer of dust just came off (for a puff of dust). */
export const layerPops: number[] = [];

// ---------------------------------------------------------------- basics

export const hasTech = (s: GameState, id: string) => s.tech.includes(id);
export const hasModule = (s: GameState, id: string) => s.modules.includes(id);
export const hasTool = (s: GameState, id: ToolId) => s.tools.includes(id);
export const gear = (s: GameState, id: GearId) => gearEffect[id](s.gear[id]);
export const frenzy = (s: GameState) => (s.playTime < s.frenzyUntil ? 7 : 1);
export const relicMult = (s: GameState) => 1 + s.relics.length * RELIC_BONUS;
export const tankCap = (s: GameState) => gear(s, 'tank');
export const bagCap = (s: GameState) => gear(s, 'bag');
export const suckRate = (s: GameState) => gear(s, 'suction') * frenzy(s);
export const scrubRate = (s: GameState) => gear(s, 'scrub') * frenzy(s);
export const toolRate = (s: GameState) => gear(s, 'tiller') * frenzy(s);
export const reach = (s: GameState) => gear(s, 'nozzle');
export const refineYield = (s: GameState) => gear(s, 'refine');

export function gearCost(s: GameState, id: GearId): number {
  const d = GEAR.find((g) => g.id === id)!;
  return Math.round(d.baseCost * Math.pow(d.growth, s.gear[id]));
}
export const gearMaxed = (s: GameState, id: GearId) => s.gear[id] >= GEAR.find((g) => g.id === id)!.max;
export const gearShown = (s: GameState, id: GearId) => {
  const d = GEAR.find((g) => g.id === id)!;
  if (id === 'rotor') return hasModule(s, 'drone');
  return !d.tool || hasTool(s, d.tool);
};

function pay(s: GameState, cost: number) {
  if (cost > s.matter) return false;
  s.matter -= cost;
  return true;
}

export function buyGear(s: GameState, id: GearId): boolean {
  if (gearMaxed(s, id) || !gearShown(s, id) || !pay(s, gearCost(s, id))) return false;
  s.gear[id]++;
  return true;
}

export function buyModule(s: GameState, id: string): boolean {
  const m = MODULES.find((x) => x.id === id);
  if (!m || hasModule(s, id) || !pay(s, m.cost)) return false;
  s.modules.push(id);
  return true;
}

export function buyTech(s: GameState, id: string): boolean {
  const t = TECH.find((x) => x.id === id);
  if (!t || hasTech(s, id) || !hasModule(s, 'lab') || (t.needs && !hasTool(s, t.needs)) || !pay(s, t.cost)) return false;
  s.tech.push(id);
  return true;
}

// ---------------------------------------------------------------- tools

/** Picks a tool off a rack. */
export function takeTool(s: GameState, id: ToolId): boolean {
  if (!hasTool(s, id)) return false;
  s.tool = id;
  refill(s);
  return true;
}
/** Racks top up the Seed Bag and Watering Can. */
export function refill(s: GameState) {
  const cap = bagCap(s) * (hasTech(s, 'dew') ? 2 : 1);
  if (hasTool(s, 'seeds')) s.seeds = Math.max(s.seeds, cap);
  if (hasTool(s, 'can')) s.water = Math.max(s.water, cap);
}
export const refillCap = (s: GameState) => bagCap(s) * (hasTech(s, 'dew') ? 2 : 1);

// ---------------------------------------------------------------- pads and buildings

export const padBuilt = (s: GameState, pad: number) => s.buildings.some((b) => b.pad === pad);
export const stationBuilt = (s: GameState, r: number) => r === 0 || s.buildings.some((b) => b.kind === 'station' && b.region === r);
export const filtersIn = (s: GameState, r: number) => s.buildings.filter((b) => b.kind === 'filter' && b.region === r);
/** Share of the ground under a pad that is clean. */
export function padCleanShare(s: GameState, pad: number) {
  const pts = PAD_POINTS[pad];
  let n = 0;
  for (const i of pts) if (s.dust[i] <= 0) n++;
  return pts.length ? n / pts.length : 1;
}
export const padReady = (s: GameState, pad: number) => padCleanShare(s, pad) >= 0.97;
export function padCost(s: GameState, pad: number) {
  const p = PADS[pad];
  if (p.kind === 'station') return STATION_COST[p.region];
  return FILTER_COST(p.region, filtersIn(s, p.region).length);
}
/** Why a pad can or can't be built on. */
export function padCheck(s: GameState, pad: number): 'ok' | 'built' | 'dusty' | 'tool' | 'cost' {
  const p = PADS[pad];
  if (padBuilt(s, pad)) return 'built';
  if (p.kind === 'filter' && !hasTool(s, 'scrubber')) return 'tool';
  if (!padReady(s, pad)) return 'dusty';
  if (padCost(s, pad) > s.matter) return 'cost';
  return 'ok';
}
export function buildPad(s: GameState, pad: number): boolean {
  if (padCheck(s, pad) !== 'ok') return false;
  const p = PADS[pad];
  pay(s, padCost(s, pad));
  s.buildings.push({ kind: p.kind, pad, region: p.region, clog: 0, held: 0 });
  return true;
}
/** Empties a filter's catch into Matter. Returns the Matter made. */
export function emptyFilter(s: GameState, b: Building): number {
  const m = b.held * refineYield(s) * relicMult(s);
  s.matter += m;
  s.totalMatter += m;
  b.held = 0;
  b.clog = 0;
  return m;
}

// ---------------------------------------------------------------- bots

export const canHaveBots = (s: GameState, r: number) => stationBuilt(s, r);
export function buyBot(s: GameState, r: number): boolean {
  const c = s.care[r];
  if (!canHaveBots(s, r) || c.bots >= BOT_CAP || !pay(s, botCost(r, c.bots))) return false;
  c.bots++;
  return true;
}
export function buyBotUpgrade(s: GameState, r: number, which: BotUpgrade): boolean {
  const c = s.care[r];
  if (!c.bots || c[which] >= BOT_UPGRADE_MAX || !pay(s, botUpgradeCost(r, which, c[which]))) return false;
  c[which]++;
  return true;
}
export function buyJob(s: GameState, r: number, job: BotJob): boolean {
  const c = s.care[r];
  const def = BOT_JOBS.find((j) => j.id === job)!;
  if (!c.bots || c.jobs.includes(job) || !hasTool(s, def.needs) || !pay(s, botJobCost(r, def.cost))) return false;
  c.jobs.push(job);
  return true;
}
/** A region is fully automated when it has a station, both filters, bots, and every bot job. It never backslides. */
export const automated = (s: GameState, r: number) =>
  stationBuilt(s, r) && filtersIn(s, r).length >= 2 && s.care[r].bots > 0 && BOT_JOBS.every((j) => s.care[r].jobs.includes(j.id));

// ---------------------------------------------------------------- stats over the grid

export interface RegionStats {
  points: number; clean: number; tilled: number; seeded: number; grass: number; sick: number;
  sections: number; cleanSections: number;
}
export interface Stats { cleanSections: number; regions: RegionStats[]; clean: number; grass: number }

const statsCache = new WeakMap<GameState, { at: number; stats: Stats }>();

export function stats(s: GameState, maxAge = 0.5): Stats {
  const c = statsCache.get(s);
  if (c && s.playTime - c.at < maxAge && s.playTime >= c.at) return c.stats;
  const regions: RegionStats[] = REGIONS.map((_, r) => ({
    points: REGION_POINTS[r].length, clean: 0, tilled: 0, seeded: 0, grass: 0, sick: 0, sections: REGION_SECTIONS[r].length, cleanSections: 0,
  }));
  const secClean = new Uint16Array(SECTION_COUNT);
  let clean = 0, grass = 0;
  for (let i = 0; i < POINT_COUNT; i++) {
    if (s.dust[i] > 0) continue;
    const rs = regions[POINT_REGION[i]];
    rs.clean++; clean++;
    secClean[POINT_SECTION[i]]++;
    const so = s.soil[i];
    if (so === SOIL.SICK) rs.sick++;
    else {
      if (so >= SOIL.TILLED) rs.tilled++;
      if (so >= SOIL.SEEDED) rs.seeded++;
      if (so === SOIL.GRASS) { rs.grass++; grass++; }
    }
  }
  let cleanSections = 0;
  for (let k = 0; k < SECTION_COUNT; k++) {
    if (secClean[k] >= SECTION_POINTS[k].length * SECTION_CLEAN) { cleanSections++; regions[POINT_REGION[SECTION_POINTS[k][0]]].cleanSections++; }
  }
  const st = { cleanSections, regions, clean, grass };
  statsCache.set(s, { at: s.playTime, stats: st });
  return st;
}
export const isSectionClean = (s: GameState, k: number) => {
  let n = 0;
  for (const i of SECTION_POINTS[k]) if (s.dust[i] <= 0) n++;
  return n >= SECTION_POINTS[k].length * SECTION_CLEAN;
};

/** The five stages of a region, each 0 to 1: dust cleared, sky cleared, tilled, sown, grass. */
export function regionStages(s: GameState, r: number) {
  const rs = stats(s).regions[r];
  return {
    ground: rs.clean / rs.points,
    sky: skyClear(s, r),
    tilled: rs.tilled / rs.points,
    seeded: rs.seeded / rs.points,
    grass: rs.grass / rs.points,
    sick: rs.sick / rs.points,
  };
}
export const airShare = (s: GameState, r: number) => Math.min(1, s.air[r] / AIR_START[r]);
/** How clear a region's sky is: 0 under full clouds, 1 when they have been pulled down to the stable line or below. */
export const skyClear = (s: GameState, r: number) => Math.max(0, Math.min(1, (1 - airShare(s, r)) / (1 - STABLE_AIR * 0.4)));
export const regionStable = (s: GameState, r: number) =>
  stats(s).regions[r].clean / REGION_POINTS[r].length >= STABLE_GROUND && airShare(s, r) <= STABLE_AIR;

export function habitability(s: GameState) {
  let h = 0;
  for (let r = 0; r < REGION_COUNT; r++) {
    const st = regionStages(s, r);
    h += (st.ground * WEIGHTS.ground + st.sky * WEIGHTS.sky + st.grass * WEIGHTS.grass) * (REGION_POINTS[r].length / POINT_COUNT);
  }
  return h;
}
export const groundCleared = (s: GameState) => stats(s).clean / POINT_COUNT;
export const grassShare = (s: GameState) => stats(s).grass / POINT_COUNT;
export const skyShare = (s: GameState) => {
  let a = 0;
  for (let r = 0; r < REGION_COUNT; r++) a += skyClear(s, r) * REGION_POINTS[r].length;
  return a / POINT_COUNT;
};
export const totalAir = (s: GameState) => s.air.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- player actions

/** Sucks a dust pile (`bulk` of tank space, from region r) into the tank. Returns the bulk taken. */
export function collect(s: GameState, bulk: number, r = 0): number {
  const take = Math.max(0, Math.min(bulk, tankCap(s) - s.tank));
  s.tank += take;
  s.tankValue += take * REGION_VALUE[r];
  s.totalDust += take;
  return take;
}

/** Vacuums the dust carpet on grid points, sharing `budget` of tank space between them. Returns dust taken. */
export function vacuumPoints(s: GameState, pts: number[], budget: number): number {
  let room = Math.min(budget, tankCap(s) - s.tank);
  let taken = 0;
  let value = 0;
  for (let pass = 0; pass < 2 && room > 1e-6; pass++) {
    const dusty = pts.filter((i) => s.dust[i] > 0);
    if (!dusty.length) break;
    const share = room / dusty.length;
    for (const i of dusty) {
      const t = takeDust(s, i, share);
      taken += t;
      value += t * REGION_VALUE[POINT_REGION[i]];
      room -= t;
    }
  }
  s.tank += taken;
  s.tankValue += value;
  s.totalDust += taken;
  return taken;
}

/** Takes up to `amount` of tank space from one point. Thick dust only comes up one layer at a time. */
function takeDust(s: GameState, i: number, amount: number): number {
  const L = LAYERS[i];
  const cap = pointBulk(i);
  const before = s.dust[i] * L;
  const t = Math.min(amount, s.dust[i] * cap);
  s.dust[i] = Math.max(0, s.dust[i] - t / cap);
  if (s.dust[i] < 0.004 / L) s.dust[i] = 0;
  const after = s.dust[i] * L;
  if (L > 1 && Math.ceil(before - 1e-6) > Math.ceil(after - 1e-6) && after > 0 && layerPops.length < 40) layerPops.push(i);
  markDirty(i);
  return t;
}

/** Pulls dust out of the clouds over region r into the tank. Returns cloud dust taken. */
export function scrub(s: GameState, r: number, dt: number): number {
  const want = scrubRate(s) * dt;
  const room = (tankCap(s) - s.tank) / AIR_BULK;
  const take = Math.max(0, Math.min(want, room, s.air[r]));
  s.air[r] -= take;
  s.tank += take * AIR_BULK;
  s.tankValue += take * REGION_VALUE[r];
  s.totalDust += take;
  return take;
}

const toolAcc = { n: 0 };
/** How many points a tool may work this frame, from a fractional rate. */
function quota(rate: number, dt: number) {
  toolAcc.n += rate * dt;
  const n = Math.floor(toolAcc.n);
  toolAcc.n -= n;
  return n;
}

/** Tills clean bare (or sick) ground. Returns points tilled. */
export function tillPoints(s: GameState, pts: number[], dt: number): number {
  let n = quota(toolRate(s), dt), done = 0;
  for (const i of pts) {
    if (n <= 0) break;
    if (s.dust[i] > 0 || (s.soil[i] !== SOIL.BARE && s.soil[i] !== SOIL.SICK)) continue;
    s.soil[i] = SOIL.TILLED;
    s.grow[i] = 0;
    markDirty(i);
    n--; done++;
  }
  return done;
}

/** Sows seed on tilled rows. In a region that isn't stable yet, the seed comes up sick. */
export function sowPoints(s: GameState, pts: number[], dt: number): { sown: number; sick: number } {
  let n = Math.min(quota(toolRate(s), dt), Math.floor(s.seeds));
  let sown = 0, sick = 0;
  const stable = REGIONS.map(() => -1);
  for (const i of pts) {
    if (n <= 0) break;
    if (s.soil[i] !== SOIL.TILLED) continue;
    const r = POINT_REGION[i];
    if (stable[r] < 0) stable[r] = regionStable(s, r) ? 1 : 0;
    s.soil[i] = stable[r] ? SOIL.SEEDED : SOIL.SICK;
    if (!stable[r]) sick++;
    markDirty(i);
    s.seeds--;
    n--; sown++;
  }
  return { sown, sick };
}

/** Waters seeded ground so it starts growing. Returns points watered. */
export function waterPoints(s: GameState, pts: number[], dt: number): number {
  let n = Math.min(quota(toolRate(s) * 1.2, dt), Math.floor(s.water));
  let done = 0;
  for (const i of pts) {
    if (n <= 0) break;
    if (s.soil[i] !== SOIL.SEEDED) continue;
    s.soil[i] = SOIL.GROWING;
    s.grow[i] = 0;
    markDirty(i);
    s.water--;
    n--; done++;
  }
  return done;
}

/** Empties the tank at the Base or a station. Returns the Matter made. */
export function deposit(s: GameState): number {
  const m = s.tankValue * refineYield(s) * relicMult(s);
  s.matter += m;
  s.totalMatter += m;
  s.tank = 0;
  s.tankValue = 0;
  return m;
}

function earn(s: GameState, value: number) {
  const m = value * refineYield(s) * relicMult(s);
  s.matter += m;
  s.totalMatter += m;
}

// ---------------------------------------------------------------- machines and the passing of time

const run = { frontier: REGIONS.map(() => 0), frontierReset: 0, slowAcc: 0, histAcc: 0 };
let fallRand = rng(17);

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

/** Each region's points, nearest to its station first: bots work outward from home. */
const BY_DISTANCE: number[][] = REGIONS.map((_, r) => {
  const h = regionHome(r);
  return [...REGION_POINTS[r]].sort((a, b) => vdot(POINTS[b], h) - vdot(POINTS[a], h));
});
const botRand = rng(23);
const near: number[] = [];

export const botSpeed = (s: GameState, r: number) => BOT_SPEED * (1 + 0.2 * s.care[r].speed);
export const botRate = (s: GameState, r: number) => BOT_RATE * Math.pow(1.4, s.care[r].speed) * relicMult(s);
export const botReach = (s: GameState, r: number) => BOT_REACH + 0.35 * s.care[r].nozzle;
export const botCap = (s: GameState, r: number) => botRate(s, r) * 25 * (hasTech(s, 'batteries') ? 2 : 1);

/** What a bot could do at point i, or null. */
function jobAt(s: GameState, i: number, jobs: BotJob[], stable: boolean): Bot['job'] {
  if (s.dust[i] > 0) return 'vac';
  if (!stable) return null;
  const so = s.soil[i];
  if ((so === SOIL.BARE || so === SOIL.SICK) && jobs.includes('till')) return 'till';
  if (so === SOIL.TILLED && jobs.includes('seed')) return 'seed';
  if (so === SOIL.SEEDED && jobs.includes('water')) return 'water';
  return null;
}

function pickTarget(s: GameState, b: Bot, stable: boolean, local: boolean): number {
  const jobs = s.care[b.region].jobs;
  if (local) {
    // Keep working the patch you're on if there's work nearby.
    const pts = pointsNear(b.p, 8 / R, near);
    let best = -1, bd = -2;
    for (const i of pts) if (POINT_REGION[i] === b.region && jobAt(s, i, jobs, stable)) { const d = vdot(POINTS[i], b.p); if (d > bd) { bd = d; best = i; } }
    if (best >= 0) return best;
  }
  const list = BY_DISTANCE[b.region];
  while (run.frontier[b.region] < list.length && !jobAt(s, list[run.frontier[b.region]], jobs, stable)) run.frontier[b.region]++;
  const f = run.frontier[b.region];
  for (let k = 0; k < 12; k++) {
    const i = list[f + Math.floor(botRand() * 200)];
    if (i !== undefined && jobAt(s, i, jobs, stable)) return i;
  }
  return list[f] ?? -1;
}

function syncBots(s: GameState) {
  for (let r = 0; r < REGION_COUNT; r++) {
    const have = s.bots.filter((b) => b.region === r).length;
    for (let k = have; k < s.care[r].bots; k++) {
      s.bots.push({ region: r, p: [...regionHome(r)] as Vec3, f: [0, 0, 1], target: -1, load: 0, value: 0, mode: 'go', job: null, acc: 0 });
    }
  }
}

function botsWork(s: GameState, dt: number, events: string[]) {
  syncBots(s);
  run.frontierReset += dt;
  if (run.frontierReset > 10) { run.frontierReset = 0; run.frontier.fill(0); }
  const stable = REGIONS.map((_, r) => regionStable(s, r));
  for (const b of s.bots) {
    const r = b.region;
    const home = regionHome(r) as Vec3;
    const rate = botRate(s, r) * frenzy(s);
    const cap = botCap(s, r);
    const speed = botSpeed(s, r);
    const jobs = s.care[r].jobs;
    let time = dt;
    for (let guard = 0; guard < 4 && time > 1e-4; guard++) {
      if (b.mode === 'home') {
        const dist = Math.acos(Math.max(-1, Math.min(1, vdot(b.p, home)))) * R;
        const t = Math.min(time, dist / speed);
        if (moveToward(b.p, home, speed * t, b.f)) {
          s.totalDust += b.load;
          earn(s, b.value);
          b.load = 0;
          b.value = 0;
          b.mode = 'go';
          b.target = -1;
        }
        time -= t;
      } else if (b.mode === 'go') {
        if (b.target < 0 || !jobAt(s, b.target, jobs, stable[r])) b.target = pickTarget(s, b, stable[r], false);
        if (b.target < 0 || !jobAt(s, b.target, jobs, stable[r])) {
          // Nothing to do: wait at home.
          if (b.load > 0) b.mode = 'home';
          else moveToward(b.p, home, speed * time, b.f);
          time = 0;
          break;
        }
        const tp = POINTS[b.target] as Vec3;
        const dist = Math.acos(Math.max(-1, Math.min(1, vdot(b.p, tp)))) * R;
        const t = Math.min(time, dist / speed);
        if (moveToward(b.p, tp, speed * t, b.f)) { b.mode = 'work'; b.job = jobAt(s, b.target, jobs, stable[r]); }
        time -= t;
      } else {
        const pts = pointsNear(b.p, botReach(s, r) / R, near).filter((i) => POINT_REGION[i] === r);
        let did = 0;
        if (b.job === 'vac') {
          const budget = Math.min(cap - b.load, rate * time);
          const dusty = pts.filter((i) => s.dust[i] > 0);
          for (const i of dusty) {
            const t2 = takeDust(s, i, budget / dusty.length);
            b.load += t2;
            b.value += t2 * REGION_VALUE[r];
            did += t2;
          }
          if (b.load >= cap * 0.999) { b.mode = 'home'; continue; }
          if (did < budget * 0.5 || !budget) { b.mode = 'go'; b.target = pickTarget(s, b, stable[r], true); if (did > 0) time = 0; continue; }
        } else {
          b.acc += rate * 1.5 * time;
          for (const i of pts) {
            if (b.acc < 1) break;
            if (jobAt(s, i, jobs, stable[r]) !== b.job) continue;
            if (b.job === 'till') { s.soil[i] = SOIL.TILLED; s.grow[i] = 0; }
            else if (b.job === 'seed') s.soil[i] = SOIL.SEEDED;
            else if (b.job === 'water') { s.soil[i] = SOIL.GROWING; s.grow[i] = 0; }
            markDirty(i);
            b.acc -= 1;
            did++;
          }
          if (!did) { b.acc = Math.min(b.acc, 1); b.mode = 'go'; b.target = pickTarget(s, b, stable[r], true); continue; }
        }
        time = 0;
      }
    }
  }
  void events;
}

// ---- Courier drone

export const droneSpeed = (s: GameState) => gearEffect.rotor(s.gear.rotor);
const BASE: Vec3 = [0, 1, 0];

function droneWork(s: GameState, dt: number, events: string[]) {
  const d = s.drone;
  const sp = droneSpeed(s);
  if (d.mode === 'idle') {
    if (hasModule(s, 'drone') && s.tank >= tankCap(s) * 0.999) { d.mode = 'out'; d.p = [...BASE] as Vec3; events.push('droneOut'); }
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
    earn(s, d.load);
    d.load = 0;
    d.mode = 'idle';
    events.push('courier');
  }
}

/** Clouds: new dust drifts in, filters pull it down, and the rest slowly settles out as piles. */
function weather(s: GameState, dt: number, events: string[]) {
  for (let r = 0; r < REGION_COUNT; r++) {
    if (automated(s, r)) {
      // Accomplished: the filters and bots keep this sky clear for good.
      s.air[r] *= Math.max(0, 1 - dt / 60);
      s.settled[r] = 0;
      for (const b of filtersIn(s, r)) b.clog = 0;
      continue;
    }
    const filters = filtersIn(s, r);
    if (!filters.length) s.air[r] += INFALL * AIR_START[r] * dt;
    for (const b of filters) {
      const eff = 1 - 0.8 * b.clog;
      // Each filter pulls down part of the clouds, and catches its share of the new dust before it ever gets there.
      const pulled = s.air[r] * Math.min(1, (dt / FILTER_SECONDS) * eff);
      s.air[r] = Math.max(0, s.air[r] - pulled);
      const caught = pulled + (INFALL * AIR_START[r] * dt) / filters.length;
      b.held += caught * REGION_VALUE[r];
      const before = b.clog;
      b.clog = Math.min(1, b.clog + caught / (FILTER_HOLD * AIR_START[r] * (hasTech(s, 'static') ? 2 : 1)));
      if (s.care[r].jobs.includes('filters') && b.clog > 0.6) emptyFilter(s, b);
      else if (before < 0.95 && b.clog >= 0.95) events.push('clog');
    }
    // Filters keep the air around them still: one halves settling, two stop it.
    const settle = filters.length >= 2 ? 0 : filters.length ? 0.5 : 1;
    const fall = s.air[r] * Math.min(1, (dt / SETTLE_SECONDS) * settle);
    s.air[r] -= fall;
    s.settled[r] = Math.min(AIR_START[r] * 0.3, s.settled[r] + fall);
  }
}

/** Watered seed grows into grass. */
function growth(s: GameState, dt: number, events: string[]) {
  const k = (dt / GROW_SECONDS) * (hasTech(s, 'loam') ? 2 : 1) * frenzy(s);
  let grew = false;
  for (let i = 0; i < POINT_COUNT; i++) {
    if (s.soil[i] !== SOIL.GROWING) continue;
    const before = s.grow[i];
    s.grow[i] = Math.min(1, s.grow[i] + k * (0.85 + ((i * 7919) % 100) / 330));
    if (s.grow[i] >= 1) { s.soil[i] = SOIL.GRASS; grew = true; markDirty(i); }
    else if (Math.floor(before * 4) !== Math.floor(s.grow[i] * 4)) markDirty(i);
  }
  if (grew) events.push('grass');
}

function checkUnlocks(s: GameState, events: string[]) {
  const st = stats(s);
  if (!hasTool(s, 'scrubber') && st.regions[0].clean / st.regions[0].points >= SCRUBBER_UNLOCK) {
    s.tools.push('scrubber');
    events.push('scrubber');
  }
  if (!hasTool(s, 'tiller') && REGIONS.some((_, r) => regionStable(s, r))) {
    s.tools.push('tiller', 'seeds', 'can');
    events.push('stable');
  }
}

/** Advances the world. `events` collects names of things that happened, for UI and sound. */
export function tick(s: GameState, dt: number, events: string[] = []): void {
  s.playTime += dt;
  botsWork(s, dt, events);
  weather(s, dt, events);
  run.slowAcc += dt;
  if (run.slowAcc >= 0.5) { growth(s, run.slowAcc, events); run.slowAcc = 0; }
  droneWork(s, dt, events);
  run.histAcc += dt;
  if (run.histAcc >= 30 || !s.history.length) {
    run.histAcc = 0;
    s.history.push({ t: s.playTime, hab: habitability(s), ground: groundCleared(s), sky: skyShare(s), grass: grassShare(s) });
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
  const before = { matter: s.matter, dust: s.totalDust, hab: habitability(s), grass: stats(s, 0).grass };
  s.frenzyUntil = Math.min(s.frenzyUntil, s.playTime);
  const steps = Math.min(240, Math.max(10, Math.ceil(eff / 30)));
  for (let i = 0; i < steps; i++) tick(s, eff / steps, []);
  return {
    seconds: away,
    matter: s.matter - before.matter,
    dust: s.totalDust - before.dust,
    grass: stats(s, 0).grass - before.grass,
    habBefore: before.hab,
    habAfter: habitability(s),
  };
}

/** Starts a fresh random sequence for weather; used by tests. */
export function reseed(seed: number) { fallRand = rng(seed); }
export const random = () => fallRand();
