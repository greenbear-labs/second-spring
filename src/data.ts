// All balance data for Second Spring lives here so it can be tuned without touching game code.

export type PhaseId = 1 | 2 | 3;

/** Upgrades to GARDENER's own gear. Bought in levels at the Base. */
export interface GearDef {
  id: GearId;
  phase: PhaseId;
  name: string;
  desc: string;
  baseCost: number;
  growth: number;
  max: number;
}
export type GearId = 'suction' | 'nozzle' | 'tank' | 'speed' | 'refine' | 'pack' | 'rotor';

export const GEAR: GearDef[] = [
  { id: 'suction', phase: 1, name: 'Suction Motor', desc: 'Pull dust in faster.', baseCost: 15, growth: 1.9, max: 25 },
  { id: 'tank', phase: 1, name: 'Bigger Tank', desc: 'Carry more dust per trip.', baseCost: 20, growth: 1.8, max: 25 },
  { id: 'nozzle', phase: 1, name: 'Wide Nozzle', desc: 'Clean and water a wider strip.', baseCost: 40, growth: 2.3, max: 10 },
  { id: 'speed', phase: 1, name: 'Leg Servos', desc: 'Walk faster.', baseCost: 60, growth: 2.4, max: 8 },
  { id: 'refine', phase: 1, name: 'Fine Mesh', desc: 'More Matter from every scoop of dust.', baseCost: 300, growth: 3, max: 8 },
  { id: 'rotor', phase: 1, name: 'Drone Rotors', desc: 'The courier drone flies faster.', baseCost: 50_000, growth: 2.0, max: 10 },
  { id: 'pack', phase: 3, name: 'Water Pack', desc: 'Carry more water for spraying.', baseCost: 30_000, growth: 2.2, max: 15 },
];

export const gearEffect: Record<GearId, (l: number) => number> = {
  suction: (l) => 5 * Math.pow(1.35, l), // dust per second while vacuuming
  tank: (l) => Math.round(30 * Math.pow(1.7, l)),
  nozzle: (l) => 2.4 + 0.5 * l, // reach in metres
  speed: (l) => 7 + 1.1 * l, // metres per second
  refine: (l) => 1 + 0.5 * l, // Matter per dust
  pack: (l) => Math.round(40 * Math.pow(1.6, l)), // water units; one unit soaks one patch of ground
  rotor: (l) => 9 * Math.pow(1.25, l), // courier drone speed, metres per second
};

/**
 * Machines. Helpers and settlers work planet-wide and you can own many.
 * Everything else is built in a region, has a limit per region, and cares for that region only.
 */
export type MachineKind = 'helper' | 'settler' | 'filter' | 'station' | 'water' | 'sprinkler' | 'seeder';
export interface MachineDef {
  id: string;
  phase: PhaseId;
  kind: MachineKind;
  name: string;
  desc: string;
  baseCost: number;
  rate: number;
  /** Most of this machine one region can hold. Absent = no limit and not tied to a region. */
  limit?: number;
}

export const MACHINES: MachineDef[] = [
  { id: 'crawler', phase: 1, kind: 'helper', name: 'Crawler Vac', desc: 'A little bot that drives out, vacuums the carpet and brings the dust home.', baseCost: 50, rate: 1.2 },
  { id: 'cyclone', phase: 1, kind: 'settler', name: 'Dust Cyclone', desc: 'A tame whirlwind that pulls dust out of the sky before it can fall.', baseCost: 600, rate: 12 },
  { id: 'sweeper', phase: 1, kind: 'settler', name: 'Orbital Sweeper', desc: 'A ring in orbit that drinks the haze.', baseCost: 7_000, rate: 90 },
  { id: 'filter', phase: 2, kind: 'filter', name: 'Air Filter', desc: 'Catches falling dust over this region, so cleaned ground stays clean.', baseCost: 400, rate: 0, limit: 1 },
  { id: 'pod', phase: 2, kind: 'station', name: 'Electrolysis Pod', desc: 'Splits oxygen out of buried ice.', baseCost: 1_500, rate: 4, limit: 1 },
  { id: 'algae', phase: 2, kind: 'station', name: 'Algae Vat', desc: 'Green soup that breathes out air.', baseCost: 6_000, rate: 12, limit: 5 },
  { id: 'tower', phase: 2, kind: 'station', name: 'Atmosphere Tower', desc: 'A chimney taller than the clouds.', baseCost: 120_000, rate: 160, limit: 1 },
  { id: 'comet', phase: 2, kind: 'station', name: 'Comet Dish', desc: 'Nudges ice comets into a long, slow fall.', baseCost: 1_500_000, rate: 1_400, limit: 1 },
  { id: 'melter', phase: 3, kind: 'water', name: 'Ice Melter', desc: 'Warms buried ice until it runs into the reservoir.', baseCost: 40_000, rate: 6, limit: 1 },
  { id: 'sprinkler', phase: 3, kind: 'sprinkler', name: 'Sprinkler', desc: 'Keeps this region\'s clean ground damp, using reservoir water.', baseCost: 60_000, rate: 1.5, limit: 1 },
  { id: 'pump', phase: 3, kind: 'water', name: 'Aquifer Pump', desc: 'Drills down to old water sleeping under the rock.', baseCost: 450_000, rate: 45, limit: 1 },
  { id: 'seeder', phase: 3, kind: 'seeder', name: 'Cloud Seeder', desc: 'Grows clouds. Clouds slow drying and help oxygen stations.', baseCost: 3_000_000, rate: 60, limit: 1 },
  { id: 'mirror', phase: 3, kind: 'water', name: 'Polar Mirror', desc: 'Bends sunlight onto the ice caps.', baseCost: 30_000_000, rate: 450, limit: 1 },
];

/** What each kind of machine makes, for shop labels. */
export const KIND_UNIT: Record<MachineKind, string> = {
  helper: 'dust/s', settler: 'air dust/s', filter: '', station: 'O2/s', water: 'water/s', sprinkler: 'patches/s', seeder: 'cloud/s',
};
/** Region machines cost this much more for each one you already own. */
export const BUILD_GROWTH = 1.6;

/** Base modules: one-time buildings attached to the Base that open new parts of the game. */
export interface ModuleDef { id: string; phase: PhaseId; name: string; desc: string; cost: number }
export const MODULES: ModuleDef[] = [
  { id: 'map', phase: 1, name: 'Map Room', desc: 'A planet map with every region, plus charts of your progress.', cost: 200 },
  { id: 'lab', phase: 1, name: 'Science Lab', desc: 'Opens Research: one-time upgrades for you and your machines.', cost: 1_200 },
  { id: 'well', phase: 3, name: 'Water Tower', desc: 'Stores water from your machines and refills your Water Pack at the Base.', cost: 25_000 },
];

/** One-time upgrades bought at the Base. Need the Science Lab. */
export interface TechDef { id: string; phase: PhaseId; name: string; desc: string; cost: number }

export const TECH: TechDef[] = [
  { id: 'filters', phase: 1, name: 'Static Filters', desc: 'Crawler Vacs and Dust Cyclones work twice as fast, and Crawlers drive faster.', cost: 6_000 },
  { id: 'courier', phase: 1, name: 'Courier Drone', desc: 'When your tank is full, a drone flies out, takes the dust and carries it home. The farther you are, the longer the round trip.', cost: 40_000 },
  { id: 'lens', phase: 1, name: 'Orbital Lens', desc: 'Orbital Sweepers work twice as fast.', cost: 60_000 },
  { id: 'catalyst', phase: 2, name: 'Catalyst Plates', desc: 'Pods and Algae Vats work twice as fast.', cost: 20_000 },
  { id: 'winds', phase: 2, name: 'Calm Winds', desc: 'Thicker air settles dust: helpers get a bonus from Atmosphere.', cost: 150_000 },
  { id: 'vents', phase: 2, name: 'Thermal Vents', desc: 'All oxygen stations work twice as fast.', cost: 600_000 },
  { id: 'coils', phase: 3, name: 'Heat Coils', desc: 'Ice Melters and Aquifer Pumps work twice as fast.', cost: 300_000 },
  { id: 'mist', phase: 3, name: 'Fine Mist', desc: 'Sprinklers water twice as much ground.', cost: 800_000 },
  { id: 'cistern', phase: 3, name: 'Deep Cistern', desc: 'The Water Tower holds five times as much.', cost: 2_000_000 },
  { id: 'crystals', phase: 3, name: 'Silver Crystals', desc: 'Cloud Seeders and Polar Mirrors work twice as fast.', cost: 20_000_000 },
];

/** Which tech doubles which machine. */
export const MACHINE_TECH: Record<string, string[]> = {
  crawler: ['filters'],
  cyclone: ['filters'],
  sweeper: ['lens'],
  pod: ['catalyst', 'vents'],
  algae: ['catalyst', 'vents'],
  tower: ['vents'],
  comet: ['vents'],
  melter: ['coils'],
  pump: ['coils'],
  sprinkler: ['mist'],
  seeder: ['crystals'],
  mirror: ['crystals'],
};

export const COST_GROWTH = 1.15;
export const MILESTONE_COUNTS = [10, 25, 50, 100];

// Habitability: weighted sub-meters. Phases 4+ are not in this build.
export const WEIGHTS = { ground: 10, atmos: 20, water: 20 };
export const ATMOS_GOAL = 100_000_000;
export const PHASE_UNLOCK = { 2: 1, 3: 18, 4: 35 } as const;

// The world grid.
/** Dust on one grid point at full carpet, in the Landing Plain. Other regions multiply it by their richness. */
export const DUST_UNIT = 4;
/** Air dust starts at this multiple of a region's ground dust. */
export const AIR_RATIO = 1.5;
/** Seconds for unfiltered air dust to mostly settle (time constant). */
export const SETTLE_SECONDS = 1_500;
/** Share of settling dust that lands as a thin layer on the ground; the rest gathers into piles. */
export const SETTLE_TO_GROUND = 0.1;
/** A section counts as clean when this share of its points are clean. */
export const SECTION_CLEAN = 0.95;
/** Seconds for soaked ground to dry out with no clouds. */
export const DRY_SECONDS = 1_200;
/** Ground at or above this moisture (0-255) counts as damp. */
export const DAMP = 100;
export const RESERVOIR_CAP = 5_000;
export const LAKE_GOAL = 3_000_000;
export const CLOUD_GOAL = 1_000_000;

export const RELIC_BONUS = 0.05;

export const PLANET_RADIUS = 42;
export const PILE_COUNT = 160;
export const BASE_RADIUS = 4.5; // stand this close to the Base to unload and shop

export interface RelicDef { id: string; phase: PhaseId; name: string; text: string }

export const RELICS: RelicDef[] = [
  { id: 'casing', phase: 1, name: 'Seed Casing', text: 'A hollow seed made of glass. Something grew in it once, a long time ago.' },
  { id: 'bolt', phase: 1, name: 'Stamped Bolt', text: 'A machine bolt. The thread pitch matches my own parts exactly.' },
  { id: 'tile', phase: 1, name: 'Painted Tile', text: 'Blue paint, faded almost white. Someone here knew what a sky looked like.' },
  { id: 'tower', phase: 2, name: 'Cracked Tower Cap', text: 'The top of an oxygen tower. Same shape as mine. Older than the dust.' },
  { id: 'glass', phase: 2, name: 'Etched Glass', text: 'Words cut into glass: "Keep going. It works. It worked."' },
  { id: 'shell', phase: 3, name: 'Tiny Shell', text: 'A spiral shell, smaller than my fingertip. There was a sea here once.' },
  { id: 'gauge', phase: 3, name: 'Rain Gauge', text: 'A glass tube with marks up the side. The last reading, scratched beside it: full.' },
];

export interface MilestoneDef { id: string; title: string; line: string }

export const MILESTONES: Record<string, MilestoneDef> = {
  ground50: { id: 'ground50', title: 'Bedrock Glimpsed', line: 'Half the planet\'s face is clear. The ground underneath is red, and a little warm.' },
  phase2: { id: 'phase2', title: 'Make Air', line: 'The surface is clear enough to build on. Time to give this world a breath. Each region can hold an Air Filter and a set of oxygen stations. Build them where you stand.' },
  clearsky: { id: 'clearsky', title: 'First Clear Sky', line: 'The brown haze broke today. For one minute, the sky was blue.' },
  ground100: { id: 'ground100', title: 'Bare Ground', line: 'The last of the old dust is gone. Every hill and crater is visible now.' },
  phase3: { id: 'phase3', title: 'Bring Water', line: 'There is ice under the rock and air to hold the clouds. Time to make water. Build a Water Tower at the Base and an Ice Melter, then spray clean ground to keep it damp. Sprinklers keep a whole region damp for you.' },
  firstlake: { id: 'firstlake', title: 'First Lake', line: 'Water is pooling in the low craters. It is very still, and it shows the sky.' },
  rain: { id: 'rain', title: 'First Rain', line: 'Something tapped on my shell today. Then again. Then everywhere.' },
  proto2: { id: 'proto2', title: 'Ready for Green', line: 'Habitability 35%. The soil is dark and damp now. Grass arrives in the next build.' },
  bluesky: { id: 'bluesky', title: 'Blue World', line: 'The whole sky is blue. It looks like the painted tile.' },
};

export const LOG_LINES: Record<string, string> = {
  boot: 'GARDENER online. Instruction found: make it live.',
  firstSuck: 'Dust collected. There is a great deal more of it.',
  tankFull: 'Tank full. Time to walk it back to Base. Follow the arrow.',
  firstDeposit: 'Refined dust is useful. I will call it Matter.',
  firstHelper: 'A Crawler Vac is running. It hums. I like the hum.',
  courier: 'The courier drone hums overhead. I can stay out in the dust now.',
  phase2: 'New task: oxygen. The rock is full of it, just locked away.',
  firstStation: 'The first station is breathing. Small bubbles, steady.',
  signal: 'A faint pulse from the far side of the planet. Every 41 seconds. Logging it.',
  meteor: 'A meteor shard landed nearby. Bright, and full of useful things.',
  phase3: 'New task: water. The ice is there. It only needs a little warmth.',
  firstWater: 'The first melter is dripping. I can hear it if I stand very still.',
  split: 'Damp ground dries out if nobody tends it. A Sprinkler in each region would help.',
  regress: 'Dust is falling again on ground I already cleaned. The air here needs a filter.',
  map: 'The Map Room is online. Seven regions. Most of them still under dust.',
  lab: 'The Science Lab is warm and humming. Research is open.',
};
