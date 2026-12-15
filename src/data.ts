// All balance data for Second Spring lives here so it can be tuned without touching game code.

export type PhaseId = 1 | 2 | 3;

/** Upgrades to GARDENER's own gear. Bought in levels at the Base. */
export interface GearDef {
  id: GearId;
  name: string;
  desc: string;
  baseCost: number;
  growth: number;
  max: number;
}
export type GearId = 'suction' | 'nozzle' | 'tank' | 'speed' | 'refine';

export const GEAR: GearDef[] = [
  { id: 'suction', name: 'Suction Motor', desc: 'Pull dust in faster.', baseCost: 15, growth: 1.9, max: 25 },
  { id: 'tank', name: 'Bigger Tank', desc: 'Carry more dust per trip.', baseCost: 20, growth: 1.8, max: 25 },
  { id: 'nozzle', name: 'Wide Nozzle', desc: 'Reach dust farther away.', baseCost: 40, growth: 2.3, max: 10 },
  { id: 'speed', name: 'Leg Servos', desc: 'Walk faster.', baseCost: 60, growth: 2.4, max: 8 },
  { id: 'refine', name: 'Fine Mesh', desc: 'More Matter from every scoop of dust.', baseCost: 300, growth: 3, max: 8 },
];

export const gearEffect: Record<GearId, (l: number) => number> = {
  suction: (l) => 5 * Math.pow(1.5, l), // dust per second while vacuuming
  tank: (l) => Math.round(30 * Math.pow(1.7, l)),
  nozzle: (l) => 2.4 + 0.6 * l, // reach in world units
  speed: (l) => 7 + 1.1 * l, // world units per second
  refine: (l) => 1 + 0.5 * l, // Matter per dust
};

/** Machines that work on their own: helpers clean dust, stations make oxygen, water machines make water. */
export type MachineKind = 'helper' | 'station' | 'water';
export interface MachineDef {
  id: string;
  phase: PhaseId;
  kind: MachineKind;
  name: string;
  desc: string;
  baseCost: number;
  rate: number; // dust/s for helpers, O2/s for stations, water/s for water machines
}

export const MACHINES: MachineDef[] = [
  { id: 'crawler', phase: 1, kind: 'helper', name: 'Crawler Vac', desc: 'A little bot that roams and cleans on its own.', baseCost: 50, rate: 1.5 },
  { id: 'cyclone', phase: 1, kind: 'helper', name: 'Dust Cyclone', desc: 'A tame whirlwind that pulls dust out of the sky.', baseCost: 600, rate: 12 },
  { id: 'sweeper', phase: 1, kind: 'helper', name: 'Orbital Sweeper', desc: 'A ring in orbit that drinks the haze.', baseCost: 7_000, rate: 90 },
  { id: 'pod', phase: 2, kind: 'station', name: 'Electrolysis Pod', desc: 'Splits oxygen out of buried ice.', baseCost: 1_500, rate: 1 },
  { id: 'algae', phase: 2, kind: 'station', name: 'Algae Vat', desc: 'Green soup that breathes out air.', baseCost: 16_000, rate: 7 },
  { id: 'tower', phase: 2, kind: 'station', name: 'Atmosphere Tower', desc: 'A chimney taller than the clouds.', baseCost: 180_000, rate: 50 },
  { id: 'comet', phase: 2, kind: 'station', name: 'Comet Dish', desc: 'Nudges ice comets into a long, slow fall.', baseCost: 2_000_000, rate: 360 },
  { id: 'melter', phase: 3, kind: 'water', name: 'Ice Melter', desc: 'Warms buried ice until it runs.', baseCost: 40_000, rate: 4 },
  { id: 'pump', phase: 3, kind: 'water', name: 'Aquifer Pump', desc: 'Drills down to old water sleeping under the rock.', baseCost: 450_000, rate: 30 },
  { id: 'seeder', phase: 3, kind: 'water', name: 'Cloud Seeder', desc: 'Puffs tiny crystals into the sky so rain can grow on them.', baseCost: 5_000_000, rate: 220 },
  { id: 'mirror', phase: 3, kind: 'water', name: 'Polar Mirror', desc: 'Bends sunlight onto the ice caps.', baseCost: 60_000_000, rate: 1_600 },
];

/** Labels for what each kind of machine makes. */
export const KIND_UNIT: Record<MachineKind, string> = { helper: 'dust/s', station: 'O2/s', water: 'water/s' };

/** One-time upgrades bought at the Base. */
export interface TechDef { id: string; phase: PhaseId; name: string; desc: string; cost: number }

export const TECH: TechDef[] = [
  { id: 'courier', phase: 1, name: 'Courier Drone', desc: 'When your tank is full, a drone flies the dust home. No more trips back to Base.', cost: 40_000 },
  { id: 'filters', phase: 1, name: 'Static Filters', desc: 'Crawler Vacs and Dust Cyclones work twice as fast.', cost: 6_000 },
  { id: 'lens', phase: 1, name: 'Orbital Lens', desc: 'Orbital Sweepers work twice as fast.', cost: 60_000 },
  { id: 'catalyst', phase: 2, name: 'Catalyst Plates', desc: 'Pods and Algae Vats work twice as fast.', cost: 20_000 },
  { id: 'winds', phase: 2, name: 'Calm Winds', desc: 'Thicker air settles dust: helpers get a bonus from Atmosphere.', cost: 150_000 },
  { id: 'vents', phase: 2, name: 'Thermal Vents', desc: 'All oxygen stations work twice as fast.', cost: 600_000 },
  { id: 'coils', phase: 3, name: 'Heat Coils', desc: 'Ice Melters and Aquifer Pumps work twice as fast.', cost: 300_000 },
  { id: 'crystals', phase: 3, name: 'Silver Crystals', desc: 'Cloud Seeders and Polar Mirrors work twice as fast.', cost: 20_000_000 },
  { id: 'springs', phase: 3, name: 'Deep Springs', desc: 'All water machines work twice as fast.', cost: 150_000_000 },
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
  melter: ['coils', 'springs'],
  pump: ['coils', 'springs'],
  seeder: ['crystals', 'springs'],
  mirror: ['crystals', 'springs'],
};

export const COST_GROWTH = 1.15;
export const MILESTONE_COUNTS = [10, 25, 50, 100];

// Habitability: weighted sub-meters. Phases 4+ are not in this build.
export const WEIGHTS = { ground: 10, atmos: 20, water: 20 };
export const GROUND_GOAL = 3_000_000;
export const ATMOS_GOAL = 150_000_000;
export const WATER_GOAL = 1_000_000_000;
export const PHASE_UNLOCK = { 2: 8, 3: 20, 4: 35 } as const;

/** Where new water goes. Each layer fills toward its own goal and gives its own bonus. */
export type WaterLayer = 'lakes' | 'soil' | 'clouds';
export const WATER_LAYERS: { id: WaterLayer; name: string; bonus: string }[] = [
  { id: 'lakes', name: 'Lakes', bonus: 'water machines' },
  { id: 'soil', name: 'Soil moisture', bonus: 'Matter' },
  { id: 'clouds', name: 'Clouds', bonus: 'oxygen' },
];
export const RELIC_BONUS = 0.05;

export const PLANET_RADIUS = 30;
export const PILE_COUNT = 260;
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
  phase2: { id: 'phase2', title: 'Make Air', line: 'The surface is clear enough to build on. Time to give this world a breath. You can now build oxygen stations wherever you stand.' },
  clearsky: { id: 'clearsky', title: 'First Clear Sky', line: 'The brown haze broke today. For one minute, the sky was blue.' },
  ground100: { id: 'ground100', title: 'Bare Ground', line: 'The last of the old dust is gone. Every hill and crater is visible now.' },
  phase3: { id: 'phase3', title: 'Bring Water', line: 'There is ice under the rock and air to hold the clouds. Time to make water. Build Ice Melters, then choose where the water goes: lakes, soil or sky.' },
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
  split: 'I can choose where the water goes. Lakes, soil or sky. Each one helps something different.',
};
