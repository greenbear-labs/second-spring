// All balance data for Second Spring lives here so it can be tuned without touching game code.

export type ResourceId = 'dust' | 'o2';
export type PhaseId = 1 | 2;

export interface GeneratorDef {
  id: string;
  phase: PhaseId;
  name: string;
  desc: string;
  baseCost: number; // in Matter
  rate: number; // units per second of `makes`
  makes: ResourceId;
}

export interface UpgradeDef {
  id: string;
  phase: PhaseId;
  name: string;
  desc: string;
  cost: number; // in Matter
  /** Generator id that must be owned (at least `revealCount`) before the upgrade shows. */
  reveal?: { gen: string; count: number };
}

export const COST_GROWTH = 1.15;
/** Owning this many of a generator doubles its output, once per threshold. */
export const MILESTONE_COUNTS = [10, 25, 50, 100, 150, 200];

export const GENERATORS: GeneratorDef[] = [
  // Phase 1: Clear the Dust
  { id: 'hand', phase: 1, name: 'Hand Vac', desc: 'A patient little vacuum on legs.', baseCost: 15, rate: 0.4, makes: 'dust' },
  { id: 'crawler', phase: 1, name: 'Crawler Vac', desc: 'Rolls the plains, swallowing dunes.', baseCost: 110, rate: 3, makes: 'dust' },
  { id: 'cyclone', phase: 1, name: 'Dust Cyclone', desc: 'A tame whirlwind that pulls dust skyward.', baseCost: 1_200, rate: 20, makes: 'dust' },
  { id: 'sweeper', phase: 1, name: 'Orbital Sweeper', desc: 'A ring in orbit that drinks the haze.', baseCost: 13_000, rate: 140, makes: 'dust' },
  // Phase 2: Make Air
  { id: 'pod', phase: 2, name: 'Electrolysis Pod', desc: 'Splits oxygen out of buried ice.', baseCost: 2_000, rate: 1, makes: 'o2' },
  { id: 'algae', phase: 2, name: 'Algae Vat', desc: 'Green soup that breathes out air.', baseCost: 22_000, rate: 7, makes: 'o2' },
  { id: 'tower', phase: 2, name: 'Atmosphere Tower', desc: 'A chimney taller than the clouds.', baseCost: 240_000, rate: 50, makes: 'o2' },
  { id: 'comet', phase: 2, name: 'Ice Comet Redirect', desc: 'Nudges comets into a long, slow fall.', baseCost: 2_600_000, rate: 360, makes: 'o2' },
];

export const UPGRADES: UpgradeDef[] = [
  // Phase 1
  { id: 'nozzle', phase: 1, name: 'Wider Nozzle', desc: 'Each tap pulls in twice as much dust.', cost: 40 },
  { id: 'hopper2', phase: 1, name: 'Twin Hoppers', desc: 'Hopper holds 5x more dust.', cost: 75, reveal: { gen: 'hand', count: 1 } },
  { id: 'autorefine', phase: 1, name: 'Auto-Refine', desc: 'Dust is refined into Matter the moment it lands. No more emptying.', cost: 450, reveal: { gen: 'crawler', count: 1 } },
  { id: 'filters', phase: 1, name: 'Static Filters', desc: 'Hand Vacs and Crawler Vacs work twice as fast.', cost: 900, reveal: { gen: 'crawler', count: 3 } },
  { id: 'mesh', phase: 1, name: 'Fine Mesh', desc: 'Refining yields 50% more Matter.', cost: 2_500, reveal: { gen: 'cyclone', count: 1 } },
  { id: 'swarm', phase: 1, name: 'Cyclone Swarm', desc: 'Dust Cyclones work twice as fast.', cost: 6_000, reveal: { gen: 'cyclone', count: 5 } },
  { id: 'echo', phase: 1, name: 'Echo Suction', desc: 'Each tap also collects 2% of your dust per second.', cost: 9_000, reveal: { gen: 'cyclone', count: 3 } },
  { id: 'diamond', phase: 1, name: 'Diamond Nozzle', desc: 'Each tap pulls in three times as much dust.', cost: 25_000, reveal: { gen: 'sweeper', count: 1 } },
  { id: 'lens', phase: 1, name: 'Orbital Lens', desc: 'Orbital Sweepers work twice as fast.', cost: 60_000, reveal: { gen: 'sweeper', count: 5 } },
  { id: 'ionsieve', phase: 1, name: 'Ion Sieve', desc: 'Refining yields twice as much Matter.', cost: 150_000, reveal: { gen: 'sweeper', count: 10 } },
  // Phase 2
  { id: 'catalyst', phase: 2, name: 'Catalyst Plates', desc: 'Electrolysis Pods work twice as fast.', cost: 8_000, reveal: { gen: 'pod', count: 1 } },
  { id: 'seals', phase: 2, name: 'Pressure Seals', desc: 'Storms knock out half as many stations.', cost: 15_000, reveal: { gen: 'pod', count: 3 } },
  { id: 'algae1', phase: 2, name: 'Algae Strains', desc: 'Algae Vats work twice as fast.', cost: 70_000, reveal: { gen: 'algae', count: 3 } },
  { id: 'winds', phase: 2, name: 'Calm Winds', desc: 'Thicker air settles dust: the Atmosphere bonus to dust is doubled.', cost: 150_000, reveal: { gen: 'algae', count: 5 } },
  { id: 'vents', phase: 2, name: 'Thermal Vents', desc: 'All oxygen stations work twice as fast.', cost: 400_000, reveal: { gen: 'tower', count: 1 } },
  { id: 'ozone', phase: 2, name: 'Ozone Weave', desc: 'Atmosphere Towers work twice as fast.', cost: 1_500_000, reveal: { gen: 'tower', count: 5 } },
  { id: 'nets', phase: 2, name: 'Comet Nets', desc: 'Ice Comet Redirects work twice as fast.', cost: 15_000_000, reveal: { gen: 'comet', count: 3 } },
];

/** Generator multipliers granted by upgrades. */
export const GEN_UPGRADE_MULTS: Record<string, { upgrade: string; mult: number }[]> = {
  hand: [{ upgrade: 'filters', mult: 2 }],
  crawler: [{ upgrade: 'filters', mult: 2 }],
  cyclone: [{ upgrade: 'swarm', mult: 2 }],
  sweeper: [{ upgrade: 'lens', mult: 2 }],
  pod: [{ upgrade: 'catalyst', mult: 2 }, { upgrade: 'vents', mult: 2 }],
  algae: [{ upgrade: 'algae1', mult: 2 }, { upgrade: 'vents', mult: 2 }],
  tower: [{ upgrade: 'ozone', mult: 2 }, { upgrade: 'vents', mult: 2 }],
  comet: [{ upgrade: 'nets', mult: 2 }, { upgrade: 'vents', mult: 2 }],
};

// Habitability: weighted sub-meters. Phases 3+ are not in this build.
export const WEIGHTS = { ground: 10, atmos: 20 };
/** Total dust that must be vacuumed for 100% Ground Cleared (square-root curve). */
export const GROUND_GOAL = 3_000_000;
/** Total oxygen for 100% Atmosphere (square-root curve). */
export const ATMOS_GOAL = 250_000_000;
export const PHASE_UNLOCK = { 2: 8, 3: 20 } as const;

export const HOPPER_BASE = 40;
export const RELIC_BONUS = 0.05;

export interface RelicDef {
  id: string;
  phase: PhaseId;
  name: string;
  text: string;
}

export const RELICS: RelicDef[] = [
  { id: 'casing', phase: 1, name: 'Seed Casing', text: 'A hollow seed made of glass. Something grew in it once, a long time ago.' },
  { id: 'bolt', phase: 1, name: 'Stamped Bolt', text: 'A machine bolt. The thread pitch matches my own parts exactly.' },
  { id: 'tile', phase: 1, name: 'Painted Tile', text: 'Blue paint, faded almost white. Someone here knew what a sky looked like.' },
  { id: 'tower', phase: 2, name: 'Cracked Tower Cap', text: 'The top of an oxygen tower. Same shape as mine. Older than the dust.' },
  { id: 'glass', phase: 2, name: 'Etched Glass', text: 'Words cut into glass: "Keep going. It works. It worked."' },
];

export interface MilestoneDef {
  id: string;
  title: string;
  line: string;
}

export const MILESTONES: Record<string, MilestoneDef> = {
  ground50: { id: 'ground50', title: 'Bedrock Glimpsed', line: 'Half the planet\'s face is clear. The ground underneath is red, and a little warm.' },
  phase2: { id: 'phase2', title: 'Make Air', line: 'The surface is clear enough to build on. Time to give this world a breath.' },
  clearsky: { id: 'clearsky', title: 'First Clear Sky', line: 'The brown haze broke today. For one minute, the sky was blue.' },
  ground100: { id: 'ground100', title: 'Bare Ground', line: 'The last of the old dust is gone. Every hill and crater is visible now.' },
  proto: { id: 'proto', title: 'Ready for Water', line: 'Habitability 20%. Ice glints at the poles. Bring Water arrives in the next build.' },
  bluesky: { id: 'bluesky', title: 'Blue World', line: 'The whole sky is blue. It looks like the painted tile.' },
};

/** Quiet ship-log lines from GARDENER, keyed by trigger. */
export const LOG_LINES: Record<string, string> = {
  boot: 'GARDENER online. Instruction found: make it live.',
  firstTap: 'Dust collected. There is a great deal more of it.',
  hopperFull: 'Hopper full. Tap the hopper to refine the dust into Matter.',
  firstRefine: 'Refined dust is useful. I will call it Matter.',
  firstGen: 'A Hand Vac is running. It hums. I like the hum.',
  autorefine: 'Auto-Refine running. I no longer need to empty anything.',
  phase2: 'New task: oxygen. The rock is full of it, just locked away.',
  firstPod: 'The first pod is breathing. Small bubbles, steady.',
  storm: 'Lightning storm. The air came too fast. Some stations are down.',
  signal: 'A faint pulse from the far side of the planet. Every 41 seconds. Logging it.',
  calmwinds: 'I named the last storm. I hope that is allowed.',
  meteor: 'A meteor shard. Bright, and full of useful things.',
};
