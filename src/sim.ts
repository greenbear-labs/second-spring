// Pure game rules: no DOM, no 3D. Safe to run headless for balance tests.
import {
  ATMOS_GOAL, COST_GROWTH, GEAR, GROUND_GOAL, MACHINES, MACHINE_TECH, MILESTONE_COUNTS, PHASE_UNLOCK,
  RELIC_BONUS, TECH, WATER_GOAL, WATER_LAYERS, WEIGHTS, gearEffect,
} from './data.ts';
import type { GearId, MachineDef, MachineKind, WaterLayer } from './data.ts';

export interface LogEntry { t: number; text: string }
export type Vec3 = [number, number, number];

export interface GameState {
  version: 2;
  planetName: string;
  matter: number;
  tank: number;
  totalDust: number;
  totalO2: number;
  totalMatter: number;
  gear: Record<GearId, number>;
  machines: Record<string, number>;
  /** Where each oxygen station was built, so the world can redraw them. */
  stations: { id: string; at: Vec3 }[];
  /** Water made so far, by where it went. */
  water: Record<WaterLayer, number>;
  /** How new water is shared out: relative weights, 0 to 100 each. */
  split: Record<WaterLayer, number>;
  tech: string[];
  relics: string[];
  milestones: string[];
  flags: Record<string, boolean>;
  log: LogEntry[];
  frenzyUntil: number;
  playTime: number;
  lastSave: number;
  player: { p: Vec3; f: Vec3 };
  settings: { music: boolean; sfx: boolean };
}

export function newState(): GameState {
  return {
    version: 2,
    planetName: 'Second Spring',
    matter: 0,
    tank: 0,
    totalDust: 0,
    totalO2: 0,
    totalMatter: 0,
    gear: { suction: 0, nozzle: 0, tank: 0, speed: 0, refine: 0 },
    machines: {},
    stations: [],
    water: { lakes: 0, soil: 0, clouds: 0 },
    split: { lakes: 50, soil: 50, clouds: 50 },
    tech: [],
    relics: [],
    milestones: [],
    flags: {},
    log: [],
    frenzyUntil: 0,
    playTime: 0,
    lastSave: Date.now(),
    player: { p: [0, 1, 0.12], f: [0, 0, 1] },
    settings: { music: true, sfx: true },
  };
}

export const hasTech = (s: GameState, id: string) => s.tech.includes(id);
export const count = (s: GameState, id: string) => s.machines[id] ?? 0;
export const machine = (id: string) => MACHINES.find((m) => m.id === id)!;
export const gear = (s: GameState, id: GearId) => gearEffect[id](s.gear[id]);
export const frenzy = (s: GameState) => (s.playTime < s.frenzyUntil ? 7 : 1);
export const relicMult = (s: GameState) => 1 + s.relics.length * RELIC_BONUS;
export const tankCap = (s: GameState) => gear(s, 'tank');
export const suckRate = (s: GameState) => gear(s, 'suction') * frenzy(s);
export const refineYield = (s: GameState) => gear(s, 'refine') * (1 + waterLevel(s, 'soil'));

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

export function machineCost(def: MachineDef, owned: number): number {
  return Math.round(def.baseCost * Math.pow(COST_GROWTH, owned));
}

export function buyMachine(s: GameState, id: string, at?: Vec3): boolean {
  const def = machine(id);
  const c = machineCost(def, count(s, id));
  if (c > s.matter) return false;
  s.matter -= c;
  s.machines[id] = count(s, id) + 1;
  if (def.kind !== 'helper' && at) s.stations.push({ id, at });
  return true;
}

export function buyTech(s: GameState, id: string): boolean {
  const t = TECH.find((x) => x.id === id);
  if (!t || hasTech(s, id) || t.cost > s.matter) return false;
  s.matter -= t.cost;
  s.tech.push(id);
  return true;
}

export const doublings = (n: number) => MILESTONE_COUNTS.filter((m) => n >= m).length;
export const nextDoubling = (n: number) => MILESTONE_COUNTS.find((m) => n < m);

/** Output per second of all machines of one type (frenzy excluded). */
export function machineRate(s: GameState, id: string): number {
  const def = machine(id);
  const n = count(s, id);
  if (!n) return 0;
  let mult = Math.pow(2, doublings(n)) * relicMult(s);
  for (const t of MACHINE_TECH[id] ?? []) if (hasTech(s, t)) mult *= 2;
  if (def.kind === 'helper' && hasTech(s, 'winds')) mult *= 1 + atmosphere(s);
  if (def.kind === 'station') mult *= 1 + waterLevel(s, 'clouds');
  if (def.kind === 'water') mult *= 1 + waterLevel(s, 'lakes');
  return def.rate * n * mult;
}

function kindRate(s: GameState, kind: MachineKind, withFrenzy: boolean) {
  let r = 0;
  for (const m of MACHINES) if (m.kind === kind) r += machineRate(s, m.id);
  return r * (withFrenzy ? frenzy(s) : 1);
}
export const helperDustRate = (s: GameState, withFrenzy = true) => kindRate(s, 'helper', withFrenzy);
export const o2Rate = (s: GameState, withFrenzy = true) => kindRate(s, 'station', withFrenzy);
export const waterRate = (s: GameState, withFrenzy = true) => kindRate(s, 'water', withFrenzy);

/** Share of new water going to each layer, summing to 1. */
export function splitShares(s: GameState): Record<WaterLayer, number> {
  const sum = s.split.lakes + s.split.soil + s.split.clouds;
  if (sum <= 0) return { lakes: 1 / 3, soil: 1 / 3, clouds: 1 / 3 };
  return { lakes: s.split.lakes / sum, soil: s.split.soil / sum, clouds: s.split.clouds / sum };
}

/** 0..1 fill of one water layer. Each layer needs a third of the water goal to fill. */
export const waterLevel = (s: GameState, layer: WaterLayer) => Math.min(1, Math.sqrt((s.water?.[layer] ?? 0) / (WATER_GOAL / 3)));
export const totalWater = (s: GameState) => s.water.lakes + s.water.soil + s.water.clouds;

function addWater(s: GameState, amount: number) {
  if (amount <= 0) return;
  const sh = splitShares(s);
  for (const l of WATER_LAYERS) s.water[l.id] += amount * sh[l.id];
}

export const groundCleared = (s: GameState) => Math.min(1, Math.sqrt(s.totalDust / GROUND_GOAL));
export const atmosphere = (s: GameState) => (s.flags.phase2 ? Math.min(1, Math.sqrt(s.totalO2 / ATMOS_GOAL)) : 0);
export const hydration = (s: GameState) => (s.flags.phase3 ? Math.min(1, Math.sqrt(totalWater(s) / WATER_GOAL)) : 0);
export const habitability = (s: GameState) =>
  groundCleared(s) * WEIGHTS.ground + atmosphere(s) * WEIGHTS.atmos + hydration(s) * WEIGHTS.water;
export const phaseUnlocked = (s: GameState, phase: number) =>
  phase === 1 || (phase === 2 && !!s.flags.phase2) || (phase === 3 && !!s.flags.phase3);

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

/** GARDENER sucks up dust into the tank. Returns how much fit. */
export function collect(s: GameState, amount: number): number {
  const take = Math.max(0, Math.min(amount, tankCap(s) - s.tank));
  s.tank += take;
  s.totalDust += take;
  return take;
}

/** Empties the tank at the Base. Returns the Matter made. */
export function deposit(s: GameState): number {
  const m = s.tank * refineYield(s) * relicMult(s);
  s.matter += m;
  s.totalMatter += m;
  s.tank = 0;
  return m;
}

/** Advances the machines. `events` collects names of things that happened, for UI and sound. */
export function tick(s: GameState, dt: number, events: string[] = []): void {
  s.playTime += dt;
  const d = helperDustRate(s) * dt;
  s.totalDust += d;
  const m = d * refineYield(s);
  s.matter += m;
  s.totalMatter += m;
  if (s.flags.phase2) s.totalO2 += o2Rate(s) * dt;
  if (s.flags.phase3) addWater(s, waterRate(s) * dt);
  if (hasTech(s, 'courier') && s.tank >= tankCap(s)) {
    deposit(s);
    events.push('courier');
  }
  checkUnlocks(s, events);
}

/** Offline: machines only. 100% for 2 hours, then 50%, capped at 12 hours. */
export function offlineSeconds(away: number): number {
  const capped = Math.min(away, 12 * 3600);
  const full = Math.min(capped, 2 * 3600);
  return full + (capped - full) * 0.5;
}

export function applyOffline(s: GameState, away: number) {
  const eff = offlineSeconds(away);
  const before = { matter: s.matter, o2: s.totalO2, dust: s.totalDust, water: totalWater(s), hab: habitability(s) };
  s.frenzyUntil = Math.min(s.frenzyUntil, s.playTime);
  const steps = 60;
  for (let i = 0; i < steps; i++) {
    const d = helperDustRate(s, false) * eff / steps;
    s.totalDust += d;
    s.matter += d * refineYield(s);
    s.totalMatter += d * refineYield(s);
    if (s.flags.phase2) s.totalO2 += o2Rate(s, false) * eff / steps;
    if (s.flags.phase3) addWater(s, waterRate(s, false) * eff / steps);
  }
  checkUnlocks(s, []);
  return {
    seconds: away,
    matter: s.matter - before.matter,
    o2: s.totalO2 - before.o2,
    dust: s.totalDust - before.dust,
    water: totalWater(s) - before.water,
    habBefore: before.hab,
    habAfter: habitability(s),
  };
}
