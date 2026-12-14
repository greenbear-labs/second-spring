// Pure game rules: no DOM, no audio. Safe to run headless for balance tests.
import {
  ATMOS_GOAL, COST_GROWTH, GENERATORS, GEN_UPGRADE_MULTS, GROUND_GOAL, HOPPER_BASE,
  MILESTONE_COUNTS, PHASE_UNLOCK, RELIC_BONUS, UPGRADES, WEIGHTS,
} from './data.ts';
import type { GeneratorDef } from './data.ts';

export interface LogEntry { t: number; text: string }

export interface GameState {
  version: 1;
  planetName: string;
  matter: number;
  hopper: number;
  totalDust: number;
  totalO2: number;
  totalMatter: number;
  gens: Record<string, number>;
  upgrades: string[];
  relics: string[];
  milestones: string[];
  flags: Record<string, boolean>;
  log: LogEntry[];
  vent: number; // 1 to 2.5
  stormUntil: number; // playTime seconds
  stormLoss: number;
  frenzyUntil: number;
  nextMeteor: number;
  playTime: number;
  taps: number;
  lastSave: number; // epoch ms
  settings: { music: boolean; sfx: boolean };
  buyAmount: 1 | 10 | 0; // 0 = max
}

export function newState(): GameState {
  return {
    version: 1,
    planetName: 'Second Spring',
    matter: 0,
    hopper: 0,
    totalDust: 0,
    totalO2: 0,
    totalMatter: 0,
    gens: {},
    upgrades: [],
    relics: [],
    milestones: [],
    flags: {},
    log: [],
    vent: 1,
    stormUntil: 0,
    stormLoss: 0,
    frenzyUntil: 0,
    nextMeteor: 90,
    playTime: 0,
    taps: 0,
    lastSave: Date.now(),
    settings: { music: true, sfx: true },
    buyAmount: 1,
  };
}

export const has = (s: GameState, upgrade: string) => s.upgrades.includes(upgrade);
export const owned = (s: GameState, gen: string) => s.gens[gen] ?? 0;
export const genDef = (id: string) => GENERATORS.find((g) => g.id === id)!;

/** Cost of buying `n` more of a generator when `count` are owned. */
export function genCost(def: GeneratorDef, count: number, n = 1): number {
  const r = COST_GROWTH;
  return def.baseCost * Math.pow(r, count) * (Math.pow(r, n) - 1) / (r - 1);
}

/** How many of a generator the player can afford right now (at least 0). */
export function maxAffordable(def: GeneratorDef, count: number, matter: number): number {
  const r = COST_GROWTH;
  const n = Math.floor(Math.log(matter * (r - 1) / (def.baseCost * Math.pow(r, count)) + 1) / Math.log(r));
  return Math.max(0, n);
}

export function milestoneDoublings(count: number): number {
  return MILESTONE_COUNTS.filter((m) => count >= m).length;
}

export function nextMilestoneCount(count: number): number | undefined {
  return MILESTONE_COUNTS.find((m) => count < m);
}

export const relicMult = (s: GameState) => 1 + s.relics.length * RELIC_BONUS;
export const frenzy = (s: GameState) => (s.playTime < s.frenzyUntil ? 7 : 1);
export const storming = (s: GameState) => s.playTime < s.stormUntil;

/** Output per second of one generator type, all multipliers applied (frenzy excluded). */
export function genRate(s: GameState, id: string): number {
  const def = genDef(id);
  const n = owned(s, id);
  if (!n) return 0;
  let mult = Math.pow(2, milestoneDoublings(n)) * relicMult(s);
  for (const m of GEN_UPGRADE_MULTS[id] ?? []) if (has(s, m.upgrade)) mult *= m.mult;
  if (def.makes === 'dust') mult *= 1 + atmosBonus(s);
  if (def.makes === 'o2') {
    mult *= s.vent;
    if (storming(s)) mult *= 1 - s.stormLoss;
  }
  return def.rate * n * mult;
}

export function dustRate(s: GameState, withFrenzy = true): number {
  let r = 0;
  for (const g of GENERATORS) if (g.makes === 'dust') r += genRate(s, g.id);
  return r * (withFrenzy ? frenzy(s) : 1);
}

export function o2Rate(s: GameState, withFrenzy = true): number {
  let r = 0;
  for (const g of GENERATORS) if (g.makes === 'o2') r += genRate(s, g.id);
  return r * (withFrenzy ? frenzy(s) : 1);
}

export const refineYield = (s: GameState) => (has(s, 'mesh') ? 1.5 : 1) * (has(s, 'ionsieve') ? 2 : 1);
export const hopperCap = (s: GameState) => HOPPER_BASE * (has(s, 'hopper2') ? 5 : 1);
export const atmosBonus = (s: GameState) => atmosphere(s) * (has(s, 'winds') ? 2 : 1);

export function tapAmount(s: GameState): number {
  const base = 1 * (has(s, 'nozzle') ? 2 : 1) * (has(s, 'diamond') ? 3 : 1);
  const echo = has(s, 'echo') ? dustRate(s, false) * 0.02 : 0;
  return (base + echo) * frenzy(s);
}

export const groundCleared = (s: GameState) => Math.min(1, Math.sqrt(s.totalDust / GROUND_GOAL));
export const atmosphere = (s: GameState) => (s.flags.phase2 ? Math.min(1, Math.sqrt(s.totalO2 / ATMOS_GOAL)) : 0);
export const habitability = (s: GameState) => groundCleared(s) * WEIGHTS.ground + atmosphere(s) * WEIGHTS.atmos;
export const matterRate = (s: GameState) => (has(s, 'autorefine') ? dustRate(s) * refineYield(s) : 0);

/** Adds dust from vacuuming. Returns the dust actually collected (the hopper can be full). */
export function collectDust(s: GameState, amount: number): number {
  if (has(s, 'autorefine')) {
    s.totalDust += amount;
    const m = amount * refineYield(s);
    s.matter += m;
    s.totalMatter += m;
    return amount;
  }
  const take = Math.min(amount, Math.max(0, hopperCap(s) - s.hopper));
  s.hopper += take;
  s.totalDust += take;
  return take;
}

export function tap(s: GameState): number {
  s.taps++;
  return collectDust(s, tapAmount(s));
}

export function refine(s: GameState): number {
  const m = s.hopper * refineYield(s);
  s.matter += m;
  s.totalMatter += m;
  s.hopper = 0;
  return m;
}

export function buyGen(s: GameState, id: string, n: number): boolean {
  const def = genDef(id);
  if (n <= 0) return false;
  const cost = genCost(def, owned(s, id), n);
  if (cost > s.matter) return false;
  s.matter -= cost;
  s.gens[id] = owned(s, id) + n;
  return true;
}

export function buyUpgrade(s: GameState, id: string): boolean {
  const def = UPGRADES.find((u) => u.id === id);
  if (!def || has(s, id) || def.cost > s.matter) return false;
  s.matter -= def.cost;
  s.upgrades.push(id);
  return true;
}

export function phaseUnlocked(s: GameState, phase: number): boolean {
  return phase === 1 || (phase === 2 && !!s.flags.phase2);
}

/** Advances the simulation. `events` collects names of things that happened, for UI and sound. */
export function tick(s: GameState, dt: number, events: string[] = [], rand = Math.random): void {
  s.playTime += dt;
  collectDust(s, dustRate(s) * dt);
  if (s.flags.phase2) s.totalO2 += o2Rate(s) * dt;

  // Storms: only when venting faster than normal.
  if (s.flags.phase2 && owned(s, 'pod') + owned(s, 'algae') + owned(s, 'tower') + owned(s, 'comet') > 0
      && !storming(s) && s.vent > 1) {
    const perSecond = 0.006 * Math.pow(s.vent - 1, 2);
    if (rand() < perSecond * dt) {
      s.stormUntil = s.playTime + 30;
      s.stormLoss = has(s, 'seals') ? 0.15 : 0.3;
      events.push('storm');
    }
  }

  if (!s.flags.phase2 && habitability(s) >= PHASE_UNLOCK[2]) {
    s.flags.phase2 = true;
    events.push('phase2');
  }
}

/**
 * Offline progress: generators only, no storms or frenzies, vent counted at 1x.
 * 100% for the first 2 hours, 50% after that, capped at 12 hours.
 */
export function offlineSeconds(awaySeconds: number): number {
  const capped = Math.min(awaySeconds, 12 * 3600);
  const full = Math.min(capped, 2 * 3600);
  return full + (capped - full) * 0.5;
}

export function applyOffline(s: GameState, awaySeconds: number) {
  const eff = offlineSeconds(awaySeconds);
  const before = { matter: s.matter, o2: s.totalO2, hab: habitability(s), dust: s.totalDust };
  const vent = s.vent;
  s.vent = 1;
  s.stormUntil = 0;
  s.frenzyUntil = Math.min(s.frenzyUntil, s.playTime);
  // Rates stay constant while away (no purchases), apart from the atmosphere bonus, so step in chunks.
  const steps = 60;
  for (let i = 0; i < steps; i++) {
    collectDust(s, dustRate(s, false) * eff / steps);
    if (s.flags.phase2) s.totalO2 += o2Rate(s, false) * eff / steps;
  }
  s.vent = vent;
  return {
    seconds: awaySeconds,
    matter: s.matter - before.matter,
    o2: s.totalO2 - before.o2,
    dust: s.totalDust - before.dust,
    habBefore: before.hab,
    habAfter: habitability(s),
  };
}
